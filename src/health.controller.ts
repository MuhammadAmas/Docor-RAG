import { Controller, Get } from '@nestjs/common';
import { VectorStoreService } from './vector-store/vector-store.service';

@Controller()
export class HealthController {
  constructor(private readonly vectorStore: VectorStoreService) {}

  @Get('health')
  async health() {
    const ollamaUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
    const model = process.env.OLLAMA_MODEL || 'llama3.1:8b';
    let ollama = false;
    try {
      const res = await fetch(`${ollamaUrl}/api/tags`);
      ollama = res.ok;
    } catch {
      ollama = false;
    }
    return {
      ok: true,
      ollama,
      model,
      chunks: this.vectorStore.count(),
    };
  }
}
