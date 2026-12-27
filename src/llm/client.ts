/** A small client for any OpenAI-compatible chat endpoint. The key and address come from the environment. */

export interface ChatRequest {
  model?: string;
  system: string;
  user: string;
  /** A picture to read along with the text, as a data URL. */
  image?: string;
  maxTokens?: number;
  /** Lets the model reason before it answers. Slower and better. */
  thinking?: boolean;
  /** Refuses an answer in the wrong shape, which is then asked again. */
  accept?: (value: unknown) => boolean;
}

export interface ModelConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Tokens spent by this process, so every run can state its cost. */
export const usage = { calls: 0, input: 0, output: 0 };

export function configFromEnv(env: Record<string, string | undefined> = process.env): ModelConfig {
  const apiKey = env.MODEL_API_KEY;
  if (!apiKey) throw new Error('MODEL_API_KEY is not set');
  return {
    apiKey,
    baseUrl: (env.MODEL_BASE_URL ?? '').replace(/\/$/, ''),
    model: env.MODEL_NAME ?? 'qwen3.8-flash',
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Asks for a JSON object and parses it. Retries on rate limits, server errors and unreadable JSON. */
export async function chatJson<T>(request: ChatRequest, config: ModelConfig = configFromEnv()): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 7; attempt += 1) {
    if (attempt > 0) await wait(Math.min(30_000, 700 * 2 ** attempt) * (0.6 + Math.random() * 0.8));
    try {
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: request.model ?? config.model,
          messages: [
            { role: 'system', content: request.system },
            {
              role: 'user',
              content: request.image
                ? [
                    { type: 'image_url', image_url: { url: request.image } },
                    { type: 'text', text: request.user },
                  ]
                : request.user,
            },
          ],
          response_format: { type: 'json_object' },
          temperature: attempt === 0 ? 0 : 0.3,
          max_tokens: request.maxTokens ?? 1200,
          enable_thinking: request.thinking ?? false,
        }),
        signal: AbortSignal.timeout(request.thinking ? 150_000 : 60_000),
      });
      if (!response.ok) {
        last = new Error(`model answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
        if (response.status !== 429 && response.status < 500) break;
        continue;
      }
      const body = (await response.json()) as {
        usage?: { prompt_tokens?: number; completion_tokens?: number };
        choices: { message: { content: string } }[];
      };
      usage.calls += 1;
      usage.input += body.usage?.prompt_tokens ?? 0;
      usage.output += body.usage?.completion_tokens ?? 0;
      const value: unknown = JSON.parse(body.choices[0].message.content);
      if (request.accept && !request.accept(value)) {
        last = new Error('the model answered in the wrong shape');
        continue;
      }
      return value as T;
    } catch (error) {
      last = error;
    }
  }
  throw last;
}
