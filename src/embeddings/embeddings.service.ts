import { Injectable, Logger } from '@nestjs/common';

/**
 * Wraps a local, free, no-API-key embedding model (all-MiniLM-L6-v2) via
 * @xenova/transformers. Runs entirely inside Node using ONNX + WASM, so
 * there's no Python, no server, and no cost.
 *
 * @xenova/transformers is ESM-only, so we lazy-load it with a dynamic
 * import() even though the rest of this project is CommonJS.
 */
@Injectable()
export class EmbeddingsService {
  private readonly logger = new Logger(EmbeddingsService.name);
  private extractor: any = null;
  private loadingPromise: Promise<any> | null = null;

  private async getExtractor() {
    if (this.extractor) return this.extractor;
    if (!this.loadingPromise) {
      this.loadingPromise = (async () => {
        this.logger.log('Loading embedding model (all-MiniLM-L6-v2)... first run downloads ~80MB, then it is cached locally.');
        const { pipeline } = await Function('return import("@xenova/transformers")')();
        const extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
        this.logger.log('Embedding model ready.');
        return extractor;
      })();
    }
    this.extractor = await this.loadingPromise;
    return this.extractor;
  }

  /** Embeds a single string, returns a plain number[] (384 dims for MiniLM-L6-v2). */
  async embed(text: string): Promise<number[]> {
    const extractor = await this.getExtractor();
    const output = await extractor(text, { pooling: 'mean', normalize: true });
    return Array.from(output.data as Float32Array);
  }

  /** Embeds many strings sequentially. Fine for chunk counts in the hundreds/low thousands on an M1. */
  async embedBatch(texts: string[]): Promise<number[][]> {
    const results: number[][] = [];
    for (const text of texts) {
      results.push(await this.embed(text));
    }
    return results;
  }
}
