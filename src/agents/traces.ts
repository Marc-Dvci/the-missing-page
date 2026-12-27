/** Reads back what Meko recorded about each step, so the app can show Meko's own account beside the agent's. */
import type { Meko, PackName } from '../meko/client.ts';
import type { Recorded, Step } from './run-log.ts';

interface DecisionTrace {
  plan?: string[];
  kb_hits?: { document_name?: string; score?: number }[];
  processing_steps?: { name: string; duration_ms?: number; detail?: string }[];
}

interface Span {
  name: string;
  duration_ms?: number;
  input?: string;
}

const isStatement = ({ name, input }: Span): boolean =>
  /yugabytedb/i.test(name) && /^\s*(with|select|insert|update)\b/i.test(input ?? '');

export function readTrace(decision: DecisionTrace, spans: readonly Span[]): Recorded {
  const best = new Map<string, number>();
  for (const { document_name: document, score = 0 } of decision.kb_hits ?? []) {
    if (document) best.set(document, Math.max(score, best.get(document) ?? 0));
  }
  const statements = spans.filter(isStatement);
  return {
    plan: decision.plan ?? [],
    phases: (decision.processing_steps ?? []).map((phase) => ({
      name: phase.name,
      ms: phase.duration_ms ?? 0,
      detail: phase.detail ?? '',
    })),
    found: [...best].map(([document, score]) => ({ document, score })).sort((a, b) => b.score - a.score),
    queries: statements.length,
    queryMs: statements.reduce((sum, span) => sum + (span.duration_ms ?? 0), 0),
  };
}

/** Adds Meko's record to every step. Traces are indexed a little after the turn, so a missing one is asked for again. */
export async function readTraces(
  meko: Meko,
  packs: Record<PackName, string>,
  steps: readonly Step[],
  tries = 12,
): Promise<number> {
  const waiting = new Set(steps.filter((step) => step.trace));
  for (let round = 0; round < tries && waiting.size > 0; round += 1) {
    if (round > 0) await meko.wait(5000);
    await Promise.all(
      [...waiting].map(async (step) => {
        const { pack, conversation, message } = step.trace as NonNullable<Step['trace']>;
        const path = `/datapacks/${packs[pack]}/conversations/${conversation}/messages/${message}`;
        const [decision, full] = await Promise.all([
          meko.rest<{ decision_trace?: DecisionTrace }>('GET', `${path}/decision-trace`),
          meko.rest<{ spans?: Span[] }>('GET', `${path}/trace`),
        ]).catch(() => [{}, {}] as [{ decision_trace?: DecisionTrace }, { spans?: Span[] }]);
        if (!decision.decision_trace?.processing_steps?.length || !full.spans?.length) return;
        step.recorded = readTrace(decision.decision_trace, full.spans);
        waiting.delete(step);
      }),
    );
  }
  return waiting.size;
}
