/**
 * A lesson may leave a patient's file only when nothing in it points back to the patient. Plain rules check that; the
 * person then decides whether to share it. The rules are strict on purpose: a general lesson needs no name, no date and
 * no number, so any capital letter in the middle of a sentence is enough to send it back.
 */

export interface Leak {
  what: 'name' | 'date' | 'number' | 'contact';
  text: string;
}

const MONTH =
  '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)';

const PATTERNS: [Leak['what'], RegExp][] = [
  ['contact', /[\w.+-]+@[\w-]+\.\w+|\+?\d[\d ()-]{8,}\d/g],
  [
    'date',
    new RegExp(
      `\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b${MONTH}\\.? \\d{1,4}(?:, \\d{4})?\\b|\\b\\d{1,2} ${MONTH}\\b`,
      'gi',
    ),
  ],
  ['number', /\b\w*\d\w*\b/g],
  [
    'number',
    /\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen)\b/gi,
  ],
];

/** Words a sentence may open with. Anything else with a capital letter could be someone's name. */
const OPENERS = new Set(
  `a after always an and another any appeal ask asking attach be because before both bring by call check clinic clinics collect
  confirm copies copy describe doctor doctors document documents don even every find for from get give have home hospital if
  imaging in include insurers it its keep lab laboratories laboratory letters look make many medical most no not notes often on
  once one only or our patient patients pharmacies pharmacy photograph physical physicians plans please proof records remember
  reports request requests review reviewers school schools search send show sometimes start such test that the their then
  therapists therapy there these they this those to treatment try use when where which with without write you your`.split(
    /\s+/,
  ),
);

/** Finds what would identify someone. `names` holds the people, clinics and plans known to appear in the case. */
export function findLeaks(lesson: string, names: readonly string[]): Leak[] {
  const leaks: Leak[] = [];
  let rest = lesson;
  for (const [what, pattern] of PATTERNS) {
    rest = rest.replace(pattern, (text) => {
      leaks.push({ what, text });
      return '#';
    });
  }
  for (const { 0: word, index } of rest.matchAll(/\b[A-Z][a-z’']+/g)) {
    const opens =
      /(^|[.!?:;]\s*["“(]?)$/.test(rest.slice(0, index).trimEnd() || '') || rest.slice(0, index).trim() === '';
    if (!(opens && OPENERS.has(word.toLowerCase().replace(/[’'].*$/, '')))) leaks.push({ what: 'name', text: word });
  }
  const known = new Set(names.flatMap((name) => name.split(/[\s,.]+/)).filter((word) => /^[A-Z][a-z]{2,}/.test(word)));
  for (const word of known) {
    if (new RegExp(`\\b${word}\\b`).test(rest) && !leaks.some((leak) => leak.text.startsWith(word)))
      leaks.push({ what: 'name', text: word });
  }
  return leaks;
}
