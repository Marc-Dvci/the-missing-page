/**
 * Checks an appeal letter sentence by sentence. A sentence stays only when it names its source, the source exists, and
 * every number in the sentence is in that source. The model writes; this file decides what may be sent.
 */

export interface Source {
  /** "p4" for a page of the file, or a decision number such as "MN19-30486". */
  id: string;
  text: string;
  /** An earlier appeal, which another patient made. */
  decision?: true;
}

export interface Sentence {
  text: string;
  sources: string[];
}

export interface CheckedSentence extends Sentence {
  ok: boolean;
  problem?: string;
}

const WORD_NUMBERS: Record<string, string> = {
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  twelve: '12',
};

/** Every number in a text. "Jan 08" and "January 8" give the same one, and so do "1,234" and "1234". */
export function numbersIn(text: string): string[] {
  const digits = [...text.replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/\d+(?:\.\d+)?/g)].map((match) =>
    match[0].replace(/^0+(?=\d)/, ''),
  );
  const words = (text.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((word) => WORD_NUMBERS[word] ?? []);
  return [...digits, ...words];
}

/** Words that turn someone else's appeal into the patient's own. */
const CLAIMS_AS_OWN = /\bmy (\w+ ){0,3}(appeal|case|decision|file|records?)\b|\bI (won|lost)\b/i;
const SAYS_ATTACHED =
  /\b(missing|lacked|lacking|not in (my|the) file)\b.*\battached\b|\battached\b.*\b(missing|lacked|lacking)\b/i;

/** `added` is the page that was missing and has been found, when there is one. */
export function checkSentence(
  sentence: Sentence,
  sources: ReadonlyMap<string, Source>,
  added?: string,
): CheckedSentence {
  const refuse = (problem: string): CheckedSentence => ({ ...sentence, ok: false, problem });
  if (sentence.sources.length === 0) return refuse('no source');
  const found = sentence.sources.map((id) => sources.get(id));
  const unknown = sentence.sources.filter((_, index) => !found[index]);
  if (unknown.length > 0) return refuse(`unknown source ${unknown.join(', ')}`);
  if (found.every((source) => source?.decision) && CLAIMS_AS_OWN.test(sentence.text))
    return refuse('this decision is about another patient');
  if (SAYS_ATTACHED.test(sentence.text) && !(added && sentence.sources.includes(added)))
    return refuse('the missing page is not in these sources, so it cannot be called attached');
  const allowed = new Set(found.flatMap((source) => numbersIn(`${source?.id} ${source?.text}`)));
  // Small words such as "one injection" are style, so only digits have to match.
  const digits = numbersIn(
    sentence.text.replace(/[a-z]+/gi, (word) => (WORD_NUMBERS[word.toLowerCase()] ? ' ' : word)),
  );
  const strange = digits.filter((number) => !allowed.has(number));
  if (strange.length > 0) return refuse(`number not in the source: ${strange.join(', ')}`);
  return { ...sentence, ok: true };
}

export function checkLetter(
  sentences: readonly Sentence[],
  sources: readonly Source[],
  added?: string,
): CheckedSentence[] {
  const byId = new Map(sources.map((source) => [source.id, source]));
  return sentences.map((sentence) => checkSentence(sentence, byId, added));
}
