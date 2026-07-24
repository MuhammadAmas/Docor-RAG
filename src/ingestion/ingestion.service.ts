import { Injectable, Logger } from '@nestjs/common';
import { EmbeddingsService } from '../embeddings/embeddings.service';
import { VectorStoreService } from '../vector-store/vector-store.service';
import { chunkText } from './chunk-text.util';
import { StoredChunk } from '../vector-store/chunk.types';

const pdfParse = require('pdf-parse');

// Smaller chunks (was 1000/150) so a single short factual line — a policy
// clause, an email address, a one-off numeric limit — doesn't get diluted
// inside a long, thematically-broad chunk. Smaller chunks mean each
// embedding represents a narrower idea, which helps it surface for the
// specific question that targets it.
const CHUNK_SIZE = 600;
// Slightly larger overlap so short facts near a boundary (emails, limits)
// appear in both neighboring chunks more often.
const CHUNK_OVERLAP = 150;

@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly embeddings: EmbeddingsService,
    private readonly vectorStore: VectorStoreService,
  ) {}

  async ingestPdfBuffer(buffer: Buffer, sourceName: string) {
    const parsed = await pdfParse(buffer);
    const text: string = parsed.text;

    if (!text || text.trim().length === 0) {
      throw new Error('No extractable text found in PDF (it may be scanned/image-only).');
    }

    return this.ingestText(text, sourceName);
  }

  async ingestText(text: string, sourceName: string) {
    // Replacing the same filename avoids stacking duplicate copies of a PDF
    // across re-uploads (which dilutes retrieval with near-identical chunks).
    const removed = this.vectorStore.removeBySource(sourceName);

    const rawChunks = chunkText(text, CHUNK_SIZE, CHUNK_OVERLAP);
    this.logger.log(
      `Split "${sourceName}" into ${rawChunks.length} chunks` +
        (removed ? ` (replaced ${removed} old chunks)` : '') +
        `. Embedding...`,
    );

    const embeddings = await this.embeddings.embedBatch(rawChunks);

    const storedChunks: StoredChunk[] = rawChunks.map((chunkContent, i) => ({
      id: `${sourceName}-${Date.now()}-${i}`,
      text: chunkContent,
      embedding: embeddings[i],
      metadata: { source: sourceName, chunkIndex: i },
    }));

    this.vectorStore.addChunks(storedChunks);
    this.logger.log(`Stored ${storedChunks.length} chunks from "${sourceName}". Total in store: ${this.vectorStore.count()}`);

    return {
      source: sourceName,
      chunksRemoved: removed,
      chunksAdded: storedChunks.length,
      totalChunksInStore: this.vectorStore.count(),
    };
  }
}