import { Injectable, Logger } from '@nestjs/common';

/**
 * Talks to a local Ollama server (https://ollama.com) over plain HTTP.
 * Ollama is free, runs entirely on-device, and uses Metal acceleration
 * automatically on Apple Silicon. No API key, no cost, no rate limit.
 *
 * Requires Ollama running locally and a model pulled, e.g.:
 *   ollama pull llama3.1:8b
 */
@Injectable()
export class OllamaService {
  private readonly logger = new Logger(OllamaService.name);
  private readonly baseUrl = process.env.OLLAMA_URL || 'http://localhost:11434';
  private readonly model = process.env.OLLAMA_MODEL || 'llama3.1:8b';

  async generate(prompt: string): Promise<string> {
    const res = await fetch(`${this.baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.model,
        prompt,
        stream: false,
        options: {
          // Without this, Ollama can cap generation well short of a full
          // answer (visible as answers that stop mid-sentence or mid-list).
          // -1 means "no limit other than the model's context window."
          num_predict: -1,
          // Slightly below default (0.8) so the model sticks closer to the
          // provided context instead of paraphrasing loosely or trailing off.
          temperature: 0.3,
        },
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      this.logger.error(`Ollama request failed: ${res.status} ${body}`);
      throw new Error(
        `Ollama request failed (${res.status}). Is Ollama running? Try: ollama serve`,
      );
    }

    const data = (await res.json()) as { response: string };
    return data.response;
  }
}