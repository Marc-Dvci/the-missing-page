/** Connects the API to the language models that read pages and draft letters. */
import { writeLetter } from '../agents/letter.ts';
import { READ_LETTER } from '../agents/prompts.ts';
import { chatJson, configFromEnv } from '../llm/client.ts';
import type { Reading, ServerOptions } from './app.ts';

export interface ModelEnv {
  MODEL_API_KEY?: string;
  MODEL_BASE_URL?: string;
  /** Reads pages. */
  MODEL_NAME?: string;
  /** Drafts letters. The same model when absent. */
  LETTER_MODEL?: string;
}

export function modelsFrom(env: ModelEnv): Required<Pick<ServerOptions, 'read' | 'write'>> {
  const config = configFromEnv({ ...env });
  return {
    read: (page) =>
      chatJson<Reading>(
        {
          system: READ_LETTER,
          user: 'text' in page ? page.text : 'Read this page.',
          ...('image' in page ? { image: page.image } : {}),
          maxTokens: 3500,
          accept: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
        },
        config,
      ),
    write: (about, sources, added) =>
      writeLetter({ about, added, sources, model: env.LETTER_MODEL ?? config.model, config, rounds: 2 }),
  };
}
