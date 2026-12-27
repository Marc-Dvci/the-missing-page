/** Connects the API to the language models that read pages, decide and draft. */
import { draftLesson, mayBeShared } from '../agents/lessons.ts';
import { writeLetter } from '../agents/letter.ts';
import { READ_LETTER } from '../agents/prompts.ts';
import { chatJson, configFromEnv } from '../llm/client.ts';
import type { Models, Reading } from './app.ts';

export interface ModelEnv {
  MODEL_API_KEY?: string;
  MODEL_BASE_URL?: string;
  /** Reads pages, photos included. */
  MODEL_NAME?: string;
  /** Decides, writes and checks. The same model when absent. */
  AGENT_MODEL?: string;
}

export function modelsFrom(env: ModelEnv): Models {
  const reader = configFromEnv({ ...env });
  const config = { ...reader, model: env.AGENT_MODEL ?? reader.model };
  return {
    config,
    read: (page) =>
      chatJson<Reading>(
        {
          system: READ_LETTER,
          user: 'text' in page ? page.text : 'Read this page.',
          ...('image' in page ? { image: page.image } : {}),
          maxTokens: 3500,
          accept: (value) => typeof value === 'object' && value !== null && !Array.isArray(value),
        },
        reader,
      ),
    write: (about, sources, added) => writeLetter({ about, added, sources, config, rounds: 2 }),
    teach: async (kind, page, known) => {
      const draft = await draftLesson({ kind, page, known, names: [], config });
      if (draft.text !== '' && !(await mayBeShared(draft.text, config))) return { ...draft, text: '' };
      return draft;
    },
  };
}
