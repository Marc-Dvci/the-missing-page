/**
 * Checks an appeal letter sentence by sentence. A sentence stays only when it names its sources, quotes the words it
 * relies on, and every number in it is in those sources. The model writes; this file decides what may be sent. A second
 * reader then compares the meaning (`agents/letter.ts`).
 */
import { quoteIsIn } from './text.ts';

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
  /** The words the sentence relies on, copied from its sources. */
  words: string[];
}

export interface CheckedSentence extends Sentence {
  ok: boolean;
  problem?: string;
}

const UNITS =
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const WORD_NUMBERS = new Map<string, string>([
  ...UNITS.map((word, index): [string, string] => [word, String(index + 1)]),
  ...TENS.map((word, index): [string, string] => [word, String(10 * index + 20)]),
  ['hundred', '100'],
]);
const COMPOUND = new RegExp(`\\b(${TENS.join('|')})[- ](${UNITS.slice(0, 9).join('|')})\\b`, 'gi');

/** "Twenty-eight" becomes "28". */
const joined = (text: string): string =>
  text.replace(COMPOUND, (_, tens: string, unit: string) =>
    String(Number(WORD_NUMBERS.get(tens.toLowerCase())) + Number(WORD_NUMBERS.get(unit.toLowerCase()))),
  );

const digitsIn = (text: string): string[] =>
  [...text.replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/\d+(?:\.\d+)?/g)].map((match) =>
    match[0].replace(/^0+(?=\d)/, ''),
  );

/** Every number in a text. "Jan 08" and "January 8" give the same one, and so do "1,234" and "1234". */
export function numbersIn(text: string): string[] {
  const plain = joined(text);
  const words = (plain.toLowerCase().match(/[a-z]+/g) ?? []).flatMap((word) => WORD_NUMBERS.get(word) ?? []);
  return [...digitsIn(plain), ...words];
}

/** "Twelve weeks" is a fact and has to be in the source. "One injection" is only a way of speaking. */
const MEASURED = new RegExp(
  `\\b(${[...WORD_NUMBERS.keys()].slice(1).join('|')})[- ](?:\\w+ )?(?:days?|weeks?|months?|years?|times|trials?|sessions?|visits?|episodes?|percent)\\b`,
  'gi',
);

function numbersClaimed(text: string): string[] {
  const plain = joined(text);
  const measured = [...plain.matchAll(MEASURED)].flatMap((match) => WORD_NUMBERS.get(match[1].toLowerCase()) ?? []);
  return [...digitsIn(plain), ...measured];
}

/** "Every two weeks" quotes a page that says "every 2 weeks". */
const inDigits = (text: string): string =>
  joined(text).replace(/[a-z]+/gi, (word) => WORD_NUMBERS.get(word.toLowerCase()) ?? word);
const isQuoted = (words: string, text: string): boolean =>
  quoteIsIn(words, text) || quoteIsIn(inDigits(words), inDigits(text));

/** Words that turn someone else's appeal into the patient's own. */
const OWNS_A_RESULT =
  /\b(my|our) (\w+ ){0,3}(appeal|case|request|denial)\b[^.;]{0,60}\b(won|lost|approved|overturned|upheld|granted)\b|\bI (have )?(won|lost)\b/i;
const CLAIMS_AS_OWN = /\bmy (\w+ ){0,3}(appeal|case|decision|file|records?)\b/i;
const SAYS_ATTACHED =
  /\b(missing|lacked|lacking|not in (my|the) file)\b.*\battached\b|\battached\b.*\b(missing|lacked|lacking)\b/i;

/**
 * `added` is the page that was missing and has been found, when there is one. A source whose words are not quoted is
 * dropped, and the sentence has to stand on the others.
 */
export function checkSentence(given: Sentence, sources: ReadonlyMap<string, Source>, added?: string): CheckedSentence {
  const refuse = (problem: string): CheckedSentence => ({ ...given, ok: false, problem });
  if (given.sources.length === 0) return refuse('no source');
  const unknown = given.sources.filter((id) => !sources.has(id));
  if (unknown.length > 0) return refuse(`unknown source ${unknown.join(', ')}`);
  const quoted = given.sources.flatMap((id) => {
    const source = sources.get(id);
    const words = given.words.find((item) => source && isQuoted(item, source.text));
    return source && words ? [{ source, words }] : [];
  });
  if (quoted.length === 0) return refuse(`no words quoted from ${given.sources.join(', ')}`);
  const found = quoted.map((item) => item.source);
  const sentence = {
    text: given.text,
    sources: found.map((source) => source.id),
    words: quoted.map((item) => item.words),
  };
  if (
    (found.every((source) => source.decision) && CLAIMS_AS_OWN.test(sentence.text)) ||
    (found.some((source) => source.decision) && OWNS_A_RESULT.test(sentence.text))
  )
    return refuse('this decision is about another patient');
  if (SAYS_ATTACHED.test(sentence.text) && !(added && sentence.sources.includes(added)))
    return refuse('the missing page is not in these sources, so it cannot be called attached');
  const allowed = new Set(found.flatMap((source) => numbersIn(`${source.id} ${source.text}`)));
  const strange = numbersClaimed(sentence.text).filter((number) => !allowed.has(number));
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
