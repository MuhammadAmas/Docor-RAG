import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { StoredChunk, ScoredChunk } from './chunk.types';

/**
 * Free, zero-dependency vector store: an in-memory array + cosine similarity,
 * persisted to a JSON file so data survives restarts.
 *
 * Search is hybrid: dense cosine similarity fused with sparse keyword overlap.
 * Pure embeddings often rank "thematically similar" chunks (e.g. general
 * email-policy text) above the short factual line that actually answers the
 * question (e.g. the hotline address). Keyword ranking pulls those exact-match
 * chunks back into the top-k. Adjacent chunks are also expanded so answers
 * that sit on a chunk boundary still make it into context.
 */
@Injectable()
export class VectorStoreService implements OnModuleInit {
  private readonly logger = new Logger(VectorStoreService.name);
  private chunks: StoredChunk[] = [];
  private readonly dataFile = path.join(process.cwd(), 'data', 'store.json');

  onModuleInit() {
    this.load();
  }

  private load() {
    try {
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf-8');
        this.chunks = JSON.parse(raw);
        this.logger.log(`Loaded ${this.chunks.length} chunks from disk.`);
      }
    } catch (err) {
      this.logger.warn(`Could not load existing store, starting empty: ${err}`);
      this.chunks = [];
    }
  }

  private persist() {
    const dir = path.dirname(this.dataFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.dataFile, JSON.stringify(this.chunks));
  }

  addChunks(chunks: StoredChunk[]) {
    this.chunks.push(...chunks);
    this.persist();
  }

  /** Drop every chunk that came from a given source filename. */
  removeBySource(source: string) {
    const before = this.chunks.length;
    this.chunks = this.chunks.filter((c) => c.metadata.source !== source);
    const removed = before - this.chunks.length;
    if (removed > 0) {
      this.persist();
      this.logger.log(`Removed ${removed} chunks from source "${source}".`);
    }
    return removed;
  }

  clear() {
    this.chunks = [];
    this.persist();
  }

  count() {
    return this.chunks.length;
  }

  /** Lightweight metadata for status UI (no embeddings). */
  listMeta(): Array<{ source: string; chunkIndex: number }> {
    return this.chunks.map((c) => ({
      source: c.metadata.source,
      chunkIndex: c.metadata.chunkIndex,
    }));
  }

  private cosineSimilarity(a: number[], b: number[]): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  private keywordScore(query: string, text: string): number {
    const q = query.toLowerCase();
    const t = text.toLowerCase();
    const terms = q
      .split(/[^a-z0-9@._+-]+/)
      .map((w) => w.trim())
      .filter((w) => w.length > 2);

    if (terms.length === 0) return 0;

    let hits = 0;
    for (const term of terms) {
      if (t.includes(term)) hits += 1;
    }
    let score = hits / terms.length;

    const phrases = ['reporting hotline', 'code of conduct', 'casual leave', 'probation period'];
    for (const phrase of phrases) {
      if (q.includes(phrase) && t.includes(phrase)) score += 0.35;
    }

    const wantsContact = /\b(email|e-mail|address|contact|hotline)\b/.test(q);
    const hasEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text);

    // Prefer the chunk that actually holds the address over a neighbor that
    // only mentions "hotline" / "reporting".
    if (wantsContact && hasEmail) score += 0.75;
    if (wantsContact && t.includes('hotline') && hasEmail) score += 0.5;

    return score;
  }

  /** Include ±1 neighbors so boundary-split facts still reach the prompt. */
  private withNeighbors(selected: ScoredChunk[], limit: number): ScoredChunk[] {
    const byKey = new Map<string, StoredChunk>();
    for (const c of this.chunks) {
      byKey.set(`${c.metadata.source}::${c.metadata.chunkIndex}`, c);
    }

    const out: ScoredChunk[] = [];
    const seen = new Set<string>();

    const push = (chunk: StoredChunk, score: number) => {
      if (seen.has(chunk.id)) return;
      seen.add(chunk.id);
      out.push({ chunk, score });
    };

    for (const hit of selected) {
      push(hit.chunk, hit.score);
      const src = hit.chunk.metadata.source;
      const idx = hit.chunk.metadata.chunkIndex;
      for (const n of [idx - 1, idx + 1]) {
        const neighbor = byKey.get(`${src}::${n}`);
        if (neighbor) push(neighbor, hit.score * 0.99);
      }
      if (out.length >= limit) break;
    }

    return out.slice(0, limit);
  }

  /**
   * Hybrid search: take the best vector hits and the best keyword hits,
   * fuse via RRF, then expand to adjacent chunks.
   */
  search(queryEmbedding: number[], k = 4, queryText?: string): ScoredChunk[] {
    const vectorRanked = this.chunks
      .map((chunk) => ({
        chunk,
        score: this.cosineSimilarity(queryEmbedding, chunk.embedding),
      }))
      .sort((a, b) => b.score - a.score);

    if (!queryText || !queryText.trim()) {
      return this.withNeighbors(vectorRanked.slice(0, k), k);
    }

    const keywordRanked = this.chunks
      .map((chunk) => ({
        chunk,
        score: this.keywordScore(queryText, chunk.text),
      }))
      .sort((a, b) => b.score - a.score);

    // Only fuse the head of each list so a mediocre vector rank can't drown
    // a strong keyword hit (and vice versa).
    const poolSize = Math.max(k * 5, 25);
    const RRF_K = 60;
    const fused = new Map<string, ScoredChunk>();

    const addRank = (ranked: ScoredChunk[]) => {
      ranked.slice(0, poolSize).forEach((item, rank) => {
        const id = item.chunk.id;
        const contribution = 1 / (RRF_K + rank + 1);
        const existing = fused.get(id);
        if (existing) {
          existing.score += contribution;
        } else {
          fused.set(id, { chunk: item.chunk, score: contribution });
        }
      });
    };

    addRank(vectorRanked);
    addRank(keywordRanked);

    // Always force-include the top keyword hits — these are the ones that
    // carry exact facts (emails, numbers) embeddings often under-rank.
    for (const hit of keywordRanked.slice(0, Math.max(3, Math.ceil(k / 2)))) {
      if (hit.score <= 0) break;
      if (!fused.has(hit.chunk.id)) {
        fused.set(hit.chunk.id, { chunk: hit.chunk, score: hit.score });
      } else {
        fused.get(hit.chunk.id)!.score += 0.05;
      }
    }

    const fusedRanked = [...fused.values()].sort((a, b) => b.score - a.score);
    // Fetch a few extras before neighbor expansion so ±1 still fits in k.
    return this.withNeighbors(fusedRanked.slice(0, k), k);
  }
}
