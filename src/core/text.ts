/** Text clean-up shared by the archive reader and the checks on quotes. */

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
};

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith('#x') || code.startsWith('#X')) return String.fromCodePoint(Number.parseInt(code.slice(2), 16));
    if (code.startsWith('#')) return String.fromCodePoint(Number.parseInt(code.slice(1), 10));
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Removes the boilerplate every decision repeats: headings and the reviewer's credentials. */
export function cleanFindings(value: string): string {
  return decodeEntities(value)
    .replace(/<[^>]+>/g, ' ')
    .replace(/Credentials\s*\/\s*Qualifications\s*:[\s\S]*$/i, '')
    .replace(/^\s*Findings:\s*The physician reviewer found that\s*/i, '')
    .replace(/Nature of Statutory Criteria\s*\/\s*Case Summary\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Lower case, straight quotes, single spaces and no punctuation, so a quote matches whatever the typography. */
export function normalise(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9%.]+/g, ' ')
    .replace(/\.(?!\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when `quote` appears in `source`, ignoring typography. Very short quotes prove nothing and are refused. */
export function quoteIsIn(quote: string, source: string): boolean {
  const wanted = normalise(quote);
  return wanted.split(' ').length >= 3 && normalise(source).includes(wanted);
}

const SAYS_UNDOCUMENTED = new RegExp(
  [
    '\\b(no|not|lacks?|lacking|without|absence of|insufficient|inadequate|limited|minimal|incomplete|missing) (\\w+ ){0,4}(document|record|chart|note[sd]?\\b|mention|indicat|evidence that|information|rationale|detail|explanation|data (on|about|regarding|to)|submitted|provided|specified|described)',
    '\\b(document|record|chart|note|file|submission|plan|provider|request|history|report)\\w*\\b[^.;]{0,80}\\b(do|does|did|was|were|is|are|has|have)( not|n.t)\\b',
    '\\b(un(clear|documented|specified|known)|not (clear|been (documented|provided|submitted|demonstrated|established|shown|tried|attempted)))\\b',
    '\\bthere (is|was|are|were) (also )?no\\b',
    '\\bfail(s|ed)? to (document|show|include|mention|describe|provide|indicate|demonstrate|specify)',
  ].join('|'),
  'i',
);

/** True when the reviewer's words say the file does not show something, as opposed to showing that a rule is not met. */
export function saysUndocumented(quote: string): boolean {
  return SAYS_UNDOCUMENTED.test(quote);
}

const SAYS_ENDED =
  /\b(stop(s|ped)?|discontinu\w+|fail(ed|ure)?|unchanged|ineffective|intoleran\w+|not (tolerat\w+|reach\w*|respond\w*|work\w*|help\w*|improv\w*)|no (\w+ )?(improvement|change|response|relief|benefit|effect)|did(n.t| not)|without (\w+ ){0,3}(improvement|response|relief|benefit|reaching)|switched|replaced|side effects?|worse(ned)?)\b/i;

/** An earlier treatment counts only when the page's own words say that it ended or did not work. */
export function saysItEnded(quote: string): boolean {
  return SAYS_ENDED.test(quote);
}
