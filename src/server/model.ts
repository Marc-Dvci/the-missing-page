/** Connects the API to the language model that reads pasted letters. */
import { chatJson, configFromEnv } from '../llm/client.ts';
import { READ_LETTER, type Reading } from './app.ts';

export function readWithModel(env: { MODEL_API_KEY?: string; MODEL_BASE_URL?: string; MODEL_NAME?: string }) {
  const config = configFromEnv({ ...env });
  return (text: string): Promise<Reading> =>
    chatJson<Reading>(
      {
        system: READ_LETTER,
        user: text,
        maxTokens: 1500,
        accept: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
      },
      config,
    );
}
