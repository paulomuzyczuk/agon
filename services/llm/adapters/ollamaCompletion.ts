import { z } from 'zod';
import type {
  CompletionClientConfig,
  LlmCompletionClient,
  StructuredCompletionRequest,
} from '../completion';
import { extractJson } from '../json';

// Local, free, open-source completion via Ollama (CLAUDE.md Model Portability +
// the self-hosted Linux tower). Talks Ollama's native /api/chat with `fetch` — no
// SDK, no API key (it's a local server). A 7–8B model (Qwen2.5 7B, Llama 3.1 8B)
// runs comfortably on an 8 GB GPU and is plenty for transcript → structured JSON
// parsing. As with every adapter here, structured output is NOT trusted from the
// provider: we nudge JSON with `format: "json"` + temperature 0, then validate
// against the CALLER's zod schema — swapping providers can't change the shape.

const DEFAULT_BASE_URL = 'http://localhost:11434';

// A first request can include loading a model into VRAM, and a model that spills
// to CPU can crawl; without a bound the call (and the bot/app behind it) hangs
// forever. 300 s is generous for a cold load, finite for a stuck one.
// Override with AGON_LLM_TIMEOUT_MS (see completionConfigFromEnv).
export const DEFAULT_TIMEOUT_MS = 300_000;

// Minimal slice of Ollama's /api/chat (non-streaming) response.
const chatResponseSchema = z.object({
  message: z.object({ content: z.string() }),
  // Token counts, when Ollama reports them (MZY-764); absent on an error or a cached prompt.
  prompt_eval_count: z.number().int().min(0).optional(),
  eval_count: z.number().int().min(0).optional(),
});

/** Token counts, only when Ollama reported at least one (MZY-764). */
function reportUsage(
  r: z.infer<typeof chatResponseSchema>,
  onUsage: StructuredCompletionRequest['onUsage'],
): void {
  if (!onUsage) return;
  if (r.prompt_eval_count === undefined && r.eval_count === undefined) return;
  onUsage({
    inputTokens: r.prompt_eval_count ?? 0,
    outputTokens: r.eval_count ?? 0,
    cacheReadTokens: 0,
    cacheCreationTokens: 0,
  });
}

export class OllamaCompletionClient implements LlmCompletionClient {
  constructor(private readonly config: CompletionClientConfig) {}

  async complete<S extends z.ZodTypeAny>(
    req: StructuredCompletionRequest<S>,
  ): Promise<z.output<S>> {
    const base = (this.config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    const timeoutMs = this.config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    let res: Response;
    try {
      res = await fetch(`${base}/api/chat`, {
        signal: AbortSignal.timeout(timeoutMs),
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: this.config.model,
          stream: false,
          format: 'json', // nudge JSON-only; we still validate with our schema
          options: { temperature: 0 }, // deterministic parsing
          messages: [
            { role: 'system', content: req.prompt.system },
            { role: 'user', content: req.prompt.buildUser(req.input) },
          ],
        }),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'TimeoutError' || err.name === 'AbortError')
      ) {
        throw new Error(
          `ollama completion: timed out after ${Math.round(timeoutMs / 1000)}s at ${base} ` +
            `(model '${this.config.model}' may still be loading, or is stuck/offloaded to CPU)`,
        );
      }
      throw err;
    }

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(
        `ollama completion: request failed (${res.status} ${res.statusText}) ${text} ` +
          `— is Ollama running at ${base} and the model '${this.config.model}' pulled?`,
      );
    }

    const parsed = chatResponseSchema.parse(await res.json());
    if (!parsed.message.content.trim()) {
      throw new Error('ollama completion: response had empty content');
    }
    reportUsage(parsed, req.onUsage);
    // Isolate the JSON, then validate against the CALLER's schema.
    return req.schema.parse(extractJson(parsed.message.content));
  }
}
