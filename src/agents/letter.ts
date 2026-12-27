/** Drafts an appeal and keeps only the sentences that stand on a source. Refused sentences go back with the reason. */
import { type CheckedSentence, checkLetter, type Sentence, type Source } from '../core/letter.ts';
import { chatJson, type ModelConfig } from '../llm/client.ts';
import { WRITE_LETTER } from './prompts.ts';

export interface LetterRequest {
  /** Who asks, and for what. */
  about: string;
  /** The page that was missing and has been found. */
  added?: string;
  sources: readonly Source[];
  model: string;
  config?: ModelConfig;
  rounds?: number;
}

export async function writeLetter({ about, added, sources, model, config, rounds = 3 }: LetterRequest) {
  const listed = sources.map((source) => `[${source.id}]\n${source.text}`).join('\n\n');
  const refused: CheckedSentence[] = [];
  let letter: CheckedSentence[] = [];
  let feedback = '';
  for (let round = 0; round < rounds; round += 1) {
    const draft = await chatJson<{ sentences: Partial<Sentence>[] }>(
      {
        model,
        system: WRITE_LETTER,
        user: `${about} ${added ? `The page that was missing before and is attached now: ${added}.` : 'No missing page has been found yet, so the letter does not mention one.'}\n\nSources:\n${listed}${feedback}`,
        thinking: true,
        maxTokens: 7000,
        accept: (value) => Array.isArray((value as { sentences?: unknown } | null)?.sentences),
      },
      config,
    );
    const checked = checkLetter(
      draft.sentences.map((item) => ({ text: String(item.text ?? ''), sources: (item.sources ?? []).map(String) })),
      sources,
      added,
    );
    letter = checked.filter((item) => item.ok);
    const bad = checked.filter((item) => !item.ok);
    refused.push(...bad);
    if (bad.length === 0) break;
    feedback = `\n\nYour last draft had sentences that were refused:\n${bad.map((item) => `- "${item.text}": ${item.problem}`).join('\n')}\nWrite the whole letter again.`;
  }
  return { letter, refused };
}

/** An earlier decision, as a source a letter may cite. */
export function decisionSource(item: {
  id: string;
  year: number;
  condition: string;
  quote: string;
  won: boolean;
}): Source {
  const outcome = item.won ? 'won' : 'lost';
  return {
    id: item.id,
    decision: true,
    text: `Appeal of another patient, ${item.year}, ${item.condition}, ${outcome}. The reviewer wrote: "${item.quote}"`,
  };
}
