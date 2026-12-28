/**
 * The archive in SQL. Meko finds the right card by meaning; this file answers the questions that need an exact count.
 * Every answer carries the statement that produced it, so it can be stored in the agent's decision trace.
 */
import { type EvidenceKind, isEvidenceKind, MEDICINE_KINDS } from '../core/evidence.ts';
import { PRIOR, type Suggestion } from '../core/gap.ts';
import { type Patient, wordsIn } from '../core/weigh.ts';

export type Row = Record<string, unknown>;
export type Query = (text: string, values: unknown[]) => Promise<Row[]>;

/** One statement, as it goes into the trace. */
export interface Statement {
  purpose: string;
  text: string;
  values: unknown[];
  rows: number;
  ms: number;
}

export interface Ranked extends Suggestion {
  /** Of the lost appeals without it, the ones where the step had never been taken. */
  never: number;
}

export interface Alike {
  id: string;
  year: number;
  won: boolean;
  condition: string;
  quote: string;
  page?: string;
  /** Kinds of evidence this file shared with the patient's file. */
  inCommon: number;
}

/** From the whole archive down to this treatment, each level corrects the one above it. */
export const RANK = `
WITH asked AS (
  SELECT id, parent, coalesce(parent, id) AS category FROM treatment WHERE id = $1
), lost AS (
  SELECT count(*) AS everywhere,
         count(*) FILTER (WHERE d.category = asked.category) AS similar,
         count(*) FILTER (WHERE d.treatment = asked.id) AS here
  FROM decision d CROSS JOIN asked
  WHERE NOT d.won
), named AS (
  SELECT f.kind,
         count(DISTINCT d.key) AS everywhere,
         count(DISTINCT d.key) FILTER (WHERE d.category = asked.category) AS similar,
         count(DISTINCT d.key) FILTER (WHERE d.treatment = asked.id) AS here,
         count(DISTINCT d.key) FILTER (WHERE f.fix = 'step' AND d.category = asked.category) AS similar_never,
         count(DISTINCT d.key) FILTER (WHERE f.fix = 'step' AND d.treatment = asked.id) AS here_never
  FROM finding f JOIN decision d ON d.key = f.decision CROSS JOIN asked
  WHERE f.gap = 'undocumented' AND NOT d.won AND f.kind <> ALL ($2::text[])
  GROUP BY f.kind
), nearby AS (
  SELECT named.kind,
         (named.similar + $3::float8 * (named.everywhere / (lost.everywhere + $3::float8))) / (lost.similar + $3::float8) AS share
  FROM named CROSS JOIN lost
)
SELECT kind,
       CASE WHEN asked.parent IS NULL THEN named.similar ELSE named.here END::int AS lost_without,
       CASE WHEN asked.parent IS NULL THEN named.similar_never ELSE named.here_never END::int AS never,
       CASE WHEN asked.parent IS NULL THEN lost.similar ELSE lost.here END::int AS lost,
       CASE WHEN asked.parent IS NULL THEN nearby.share
            ELSE (named.here + $3::float8 * nearby.share) / (lost.here + $3::float8) END AS share
FROM named JOIN nearby USING (kind) CROSS JOIN lost CROSS JOIN asked
ORDER BY share DESC, kind`;

/** What the learned weights add for this patient: the treatment, each thing the file shows, and the words of the request. */
export const FIT = `
WITH heard AS (
  SELECT sqrt(greatest(count(DISTINCT feature), 1)) AS voices FROM weight WHERE feature = ANY ($2::text[])
)
SELECT kind,
       (coalesce(sum(hundredths) FILTER (WHERE feature = ANY ($1::text[])), 0)
        + coalesce(sum(hundredths) FILTER (WHERE feature = ANY ($2::text[])), 0) / voices)::float8 / 100 AS added
FROM weight CROSS JOIN heard
WHERE feature = ANY ($1::text[]) OR feature = ANY ($2::text[])
GROUP BY kind, voices`;

/**
 * Lost files with the same hole, where a document could have helped, or won files that had the page. When the missing
 * thing has a name, such as a medicine, the decisions that name it come first. Then the files most like the patient's:
 * how many kinds of evidence both show, and whether the condition is described in the same words.
 */
export const ALIKE = `
WITH close AS (
  SELECT d.reference, d.year, d.won, d.condition, f.quote, f.page,
         ($7::text <> '' AND strpos(lower(f.quote), lower($7::text)) > 0) AS names_it,
         coalesce(f.fix = 'document', false) AS fixable,
         count(DISTINCT same.kind)::int AS in_common,
         (SELECT count(DISTINCT word) FROM regexp_split_to_table(lower(d.condition), '[^a-z]+') AS word
          WHERE word = ANY ($5::text[]))::int AS same_words
  FROM decision d
  JOIN finding f ON f.decision = d.key AND f.kind = $2 AND f.gap IS NOT DISTINCT FROM $3 AND coalesce(f.fix, 'document') = 'document'
  LEFT JOIN finding same ON same.decision = d.key AND same.gap IS NULL AND same.kind = ANY ($4::text[])
  WHERE (d.treatment = $1 OR d.category = $1) AND d.won = ($3::text IS NULL) AND length(f.quote) BETWEEN 60 AND 260
  GROUP BY d.key, d.reference, d.year, d.won, d.condition, f.place, f.quote, f.page, f.fix
)
SELECT * FROM close
ORDER BY names_it DESC, fixable DESC, in_common + least(same_words, 2) DESC, year DESC, reference DESC
LIMIT $6`;

/** How many lost appeals for this treatment name the very thing, such as "ezetimibe", among what the file did not show. */
export const NAMING = `
SELECT count(DISTINCT d.key)::int AS times
FROM decision d
JOIN finding f ON f.decision = d.key AND f.kind = $2 AND f.gap = 'undocumented'
WHERE (d.treatment = $1 OR d.category = $1) AND NOT d.won
  AND strpos(lower(f.quote), lower($3::text)) > 0`;

export class Ledger {
  private readonly query: Query;
  private readonly now: () => number;

  constructor(query: Query, now: () => number = Date.now) {
    this.query = query;
    this.now = now;
  }

  private async ask(purpose: string, text: string, values: unknown[]): Promise<{ rows: Row[]; statement: Statement }> {
    const started = this.now();
    const rows = await this.query(text, values);
    return { rows, statement: { purpose, text: text.trim(), values, rows: rows.length, ms: this.now() - started } };
  }

  /** Every kind of evidence the file lacks, by how often its absence was named when similar appeals were lost. */
  async rank(
    topicId: string,
    shown: Iterable<EvidenceKind>,
  ): Promise<{ ranked: Ranked[]; lost: number; statement: Statement }> {
    const skip = [...new Set([...shown, ...MEDICINE_KINDS])];
    const { rows, statement } = await this.ask('count what lost files lacked', RANK, [topicId, skip, PRIOR]);
    const ranked = rows.flatMap((row) =>
      isEvidenceKind(row.kind)
        ? [
            {
              kind: row.kind,
              share: Number(row.share),
              lostWithout: Number(row.lost_without),
              never: Number(row.never),
            },
          ]
        : [],
    );
    return { ranked, lost: Number(rows[0]?.lost ?? 0), statement };
  }

  /** What to add to each kind's score for this patient. Empty when nothing was learned about the request. */
  async fit({ topic, treatment, condition, shown }: Patient): Promise<{
    added: Map<string, number>;
    statement: Statement;
  }> {
    const { rows, statement } = await this.ask('fit the count to this patient', FIT, [
      [`treatment ${topic}`, ...[...new Set(shown)].map((kind) => `shows ${kind}`)],
      wordsIn(treatment, condition).map((word) => `word ${word}`),
    ]);
    return { added: new Map(rows.map((row) => [String(row.kind), Number(row.added)])), statement };
  }

  /** Real decisions close to this file: `lost` ones with the same hole, or `won` ones that had the page. */
  async alike(
    topicId: string,
    kind: EvidenceKind,
    outcome: 'lost' | 'won',
    shown: Iterable<EvidenceKind>,
    condition = '',
    term = '',
    limit = 3,
  ): Promise<{ found: Alike[]; statement: Statement }> {
    const gap = outcome === 'lost' ? 'undocumented' : null;
    const purpose = outcome === 'lost' ? 'find lost files with the same hole' : 'find won files that had the page';
    const words = [...new Set(condition.toLowerCase().match(/[a-z]{5,}/g) ?? [])];
    const { rows, statement } = await this.ask(purpose, ALIKE, [topicId, kind, gap, [...shown], words, limit, term]);
    const found = rows.map((row) => ({
      id: String(row.reference),
      year: Number(row.year),
      won: Boolean(row.won),
      condition: String(row.condition),
      quote: String(row.quote),
      inCommon: Number(row.in_common),
      ...(row.page ? { page: String(row.page) } : {}),
    }));
    return { found, statement };
  }

  /** Counts the lost appeals that name the very thing the Examiner wants to ask for. */
  async naming(topicId: string, kind: EvidenceKind, term: string): Promise<{ times: number; statement: Statement }> {
    const { rows, statement } = await this.ask(`count the reviewers who named “${term}”`, NAMING, [
      topicId,
      kind,
      term,
    ]);
    return { times: Number(rows[0]?.times ?? 0), statement };
  }
}
