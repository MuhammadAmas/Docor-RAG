import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { VectorStoreService } from '../vector-store/vector-store.service';
import { OllamaService } from '../llm/ollama.service';

// Raised from 4 -> 7. With smaller chunks (see ingestion.service.ts), more
// chunks are needed to cover the same amount of surrounding context, and a
// wider net catches short factual lines that would otherwise get crowded
// out by longer, more "thematically similar" chunks.
const DEFAULT_TOP_K = 7;

@Injectable()
export class QueryService {
  private readonly logger = new Logger(QueryService.name);

  constructor(
    private readonly embeddings: EmbeddingsService,
    private readonly vectorStore: VectorStoreService,
    private readonly ollama: OllamaService,
  ) {}

  async ask(question: string, topK = DEFAULT_TOP_K) {
    if (!question || question.trim().length === 0) {
      throw new BadRequestException('question is required');
    }
    if (this.vectorStore.count() === 0) {
      throw new BadRequestException(
        'No documents ingested yet. POST a PDF to /ingestion/upload first.',
      );
    }

    const queryEmbedding = await this.embeddings.embed(question);
    // Pass the raw question so search can fuse keyword matches with vectors
    // (critical for short facts like emails that embeddings often under-rank).
    const results = this.vectorStore.search(queryEmbedding, topK, question);

    const context = results
      .map((r, i) => `[${i + 1}] (source: ${r.chunk.metadata.source})\n${r.chunk.text}`)
      .join('\n\n');

    const prompt = this.buildPrompt(question, context);
    const answer = await this.ollama.generate(prompt);

    return {
      question,
      answer: answer.trim(),
      // Useful for debugging retrieval: log/inspect this array when an
      // answer is wrong or says "don't know" to see whether the right
      // chunk was even in the candidate set.
      sources: results.map((r, i) => ({
        ref: i + 1,
        source: r.chunk.metadata.source,
        chunkIndex: r.chunk.metadata.chunkIndex,
        similarity: Number(r.score.toFixed(4)),
        excerpt: r.chunk.text.slice(0, 200) + (r.chunk.text.length > 200 ? '...' : ''),
      })),
    };
  }

  private buildPrompt(question: string, context: string): string {
    return `You are a helpful assistant that answers questions using ONLY the context provided below.

Rules:
- Write your answer as complete, natural-language sentences. Never answer with just a bare fact, \
a single word, or a truncated fragment (e.g. do not answer "2 [1]" or "hrd@e" — spell out the full \
value and put it in a full sentence).
- If the context contains a list (e.g. a list of holidays, leave types, or steps), reproduce the \
full list, not just the first few items.
- If the answer isn't in the context, say so in a full sentence rather than making something up.
- When you use information from the context, refer to it by its bracketed number, e.g. [1]. Only \
use bracket numbers that actually appear in the Context section below. If a claim is supported by \
more than one context item, list them together, e.g. [1][3]. Do not invent or reuse a bracket \
number for a different claim than the one it actually supports.
- Do not stop your answer early. Make sure every part of the question has been fully addressed \
before you finish.

Context:
${context}

Question: ${question}

Answer:`;
  }
}