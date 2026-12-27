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
  shown: ReadonlySet<EvidenceKind>,
  archive: () => Promise<Archive>,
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
  const ranked = (await sql((it) => it.rank(summary.id, shown)))?.ranked ?? [];
  const lostWithout = (kind: EvidenceKind) => summary.kinds.find((item) => item.kind === kind)?.lostWithout ?? 0;
  return {
    counts:
      ranked.length > 0
        ? ranked
        : missingPages(await archive(), summary.id, shown).map((row) => ({
            ...row,
            lostWithout: lostWithout(row.kind),
          })),
    naming: async (kind, term) =>
      (await sql((it) => it.naming(summary.id, kind, term)))?.times ?? namedIn(summary, kind, term),
    asked: () => statements,
  };
}

/** For the shared trace: the statement says which count ran, and not what the visitor's file is missing by name. */
export const forTrace = (statements: readonly Asked[]): Asked[] =>
  statements.map((item) => ({ ...item, purpose: item.purpose.replace(/“.*”/, 'the document') }));
