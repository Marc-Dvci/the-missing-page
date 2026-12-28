/**
 * The counts behind a live answer. With a database attached they are SQL, and the statements go to the page and into the
 * decision trace. Without one, or when it doesn't answer, the same formula runs on the archive file. CI asks both the
 * same questions and accepts no difference (`pipeline/agree.ts`).
 */
import type { Count } from '../agents/decide.ts';
import type { Archive } from '../core/archive.ts';
import { namedIn, type TopicSummary } from '../core/card.ts';
import type { EvidenceKind } from '../core/evidence.ts';
import { missingPages } from '../core/gap.ts';
import { adjustments, type Patient, type Weights, weigh } from '../core/weigh.ts';
import { Ledger, type Statement } from '../db/ledger.ts';
import type { Database } from '../db/open.ts';

/** A statement without its values, which would say what the visitor's file shows. */
export type Asked = Omit<Statement, 'values'>;

export interface Counting {
  counts: Count[];
  naming: (kind: EvidenceKind, term: string) => Promise<number>;
  /** What the database was asked so far. */
  asked: () => Asked[];
}

export async function countingFor(
  summary: TopicSummary,
  patient: Patient,
  archive: () => Promise<Archive>,
  weights: () => Promise<Weights>,
  database: Database | null,
): Promise<Counting> {
  const statements: Asked[] = [];
  let ledger = database && new Ledger(database.query);
  const sql = async <T extends { statement: Statement }>(ask: (ledger: Ledger) => Promise<T>): Promise<T | null> => {
    if (!ledger) return null;
    try {
      const answer = await ask(ledger);
      const { purpose, text, rows, ms } = answer.statement;
      statements.push({ purpose, text, rows, ms });
      return answer;
    } catch {
      // One failure is enough: the visitor should not wait for the next.
      ledger = null;
      return null;
    }
  };
  const ranked = (await sql((it) => it.rank(summary.id, patient.shown)))?.ranked ?? [];
  const fitted = ranked.length > 0 ? await sql((it) => it.fit(patient)) : null;
  const counts =
    ranked.length > 0
      ? ranked
      : missingPages(await archive(), summary.id, patient.shown).filter((row) => row.share > 0);
  return {
    counts: weigh(counts, fitted?.added ?? adjustments(await weights(), patient)),
    naming: async (kind, term) =>
      (await sql((it) => it.naming(summary.id, kind, term)))?.times ?? namedIn(summary, kind, term),
    asked: () => statements,
  };
}

/** For the shared trace: the statement says which count ran, and not what the visitor's file is missing by name. */
export const forTrace = (statements: readonly Asked[]): Asked[] =>
  statements.map((item) => ({ ...item, purpose: item.purpose.replace(/“.*”/, 'the document') }));
