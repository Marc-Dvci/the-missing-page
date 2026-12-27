/** Drafts an appeal. Plain code checks each sentence, a second reader checks what it means, and refusals go back. */
import { type CheckedSentence, checkLetter, type Sentence, type Source } from '../core/letter.ts';
import { normalise } from '../core/text.ts';
import { chatJson, type ModelConfig } from '../llm/client.ts';
import { CHECK_LETTER, WRITE_LETTER } from './prompts.ts';

export interface LetterRequest {
  /** Who asks, and for what. */
  about: string;
  /** The page that was missing and has been found. */
  added?: string;
  sources: readonly Source[];
  model?: string;
  config?: ModelConfig;
  rounds?: number;
}

const CAME_LATE = 'This page was missing from the file before, and it is attached to this appeal.';

export async function writeLetter({ about, added, sources: given, model, config, rounds = 3 }: LetterRequest) {
  // The writer, the rules and the second reader all have to know which page came late.
  const sources = given.map((source) =>
    source.id === added ? { ...source, text: `${source.text}\n${CAME_LATE}` } : source,
  );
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
        maxTokens: 2500,
        accept: (value) => Array.isArray((value as { sentences?: unknown } | null)?.sentences),
      },
      config,
    );
    const checked = checkLetter(
      draft.sentences.map((item) => ({
        text: String(item.text ?? ''),
        sources: (item.sources ?? []).map(String),
        words: (item.words ?? []).map(String),
      })),
      sources,
      added,
    );
    const standing = await secondReader(
      checked.filter((item) => item.ok),
      sources,
      { model, config },
    );
    // The fullest draft is the one that counts, not the last one.
    const kept = standing.filter((item) => item.ok);
    if (kept.length >= letter.length) letter = kept;
    const bad = [...checked, ...standing].filter((item) => !item.ok);
    refused.push(...bad);
    if (bad.length === 0) break;
    feedback = `\n\nYour last draft had sentences that were refused:\n${bad.map((item) => `- "${item.text}": ${item.problem}`).join('\n')}\nWrite the whole letter again. Keep the sentences that were not refused, and copy every "words" from its source exactly as it stands there.`;
  }
  // That line is ours, so it is never shown as a quote from the page.
  const ours = (words: string) => normalise(CAME_LATE).includes(normalise(words));
  return {
    letter: letter.map((item) => ({ ...item, words: item.words.map((words) => (ours(words) ? '' : words)) })),
    refused,
  };
}

/** Sees each sentence with its own sources only, and refuses what they do not say. */
async function secondReader(
  sentences: readonly CheckedSentence[],
  sources: readonly Source[],
  { model, config }: Pick<LetterRequest, 'model' | 'config'>,
): Promise<CheckedSentence[]> {
  if (sentences.length === 0) return [];
  const textOf = new Map(sources.map((source) => [source.id, source.text]));
  const used = [...new Set(sentences.flatMap((sentence) => sentence.sources))];
  const answer = await chatJson<{ sentences: { n?: number; ok?: boolean; problem?: string }[] }>(
    {
      model,
      system: CHECK_LETTER,
      user: `Sources:\n${used.map((id) => `[${id}]\n${textOf.get(id)}`).join('\n\n')}\n\nSentences:\n${sentences.map((sentence, index) => `${index + 1}. (${sentence.sources.join(', ')}) ${sentence.text}`).join('\n')}`,
      maxTokens: 1500,
      accept: (value) => (value as { sentences?: unknown[] } | null)?.sentences?.length === sentences.length,
    },
    config,
  );
  return sentences.map((sentence, index) => {
    const verdict = answer.sentences.find((item) => item.n === index + 1);
    return verdict?.ok === true
      ? sentence
      : { ...sentence, ok: false, problem: verdict?.problem || 'its sources do not say this' };
  });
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
    text: `Decision ${item.id}: appeal of another patient, ${item.year}, ${item.condition}, ${outcome}. The reviewer wrote: "${item.quote}"`,
  };
}
