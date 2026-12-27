/**
 * A lesson may leave a patient's file only when nothing in it points back to the patient. Plain rules check that; the
 * person then decides whether to share it.
 */

export interface Leak {
  what: 'name' | 'date' | 'number' | 'contact' | 'place';
  text: string;
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';

const PATTERNS: [Leak['what'], RegExp][] = [
  ['contact', /[\w.+-]+@[\w-]+\.\w+|\+?\d[\d ()-]{8,}\d/g],
  [
    'date',
    new RegExp(
      `\\b\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}\\b|\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b${MONTH}\\.? \\d{1,4}(?:, \\d{4})?\\b|\\b\\d{1,2} ${MONTH}\\b|\\b(?:19|20)\\d{2}\\b`,
      'gi',
    ),
  ],
  ['number', /\b(?=\w*\d)(?=\w*[a-z])\w{6,}\b|\b\d{5,}\b/gi],
];

/** Finds what would identify someone. `names` holds the people, clinics and plans that appear in the case. */
export function findLeaks(lesson: string, names: readonly string[]): Leak[] {
  const leaks: Leak[] = [];
  let rest = lesson;
  for (const [what, pattern] of PATTERNS) {
    rest = rest.replace(pattern, (text) => {
      leaks.push({ what, text });
      return ' ';
    });
  }
  const words = new Set(names.flatMap((name) => name.split(/[\s,.]+/)).filter((word) => /^[A-Z][a-z]{2,}/.test(word)));
  for (const word of words) {
    if (new RegExp(`\\b${word}(?:'s|’s)?\\b`).test(rest)) leaks.push({ what: 'name', text: word });
  }
  return leaks;
}
