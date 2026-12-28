/**
 * The test: take an appeal that was lost, hide the reviewer's reasons, and ask what is missing from the file.
 * The answer is right when it names what the reviewer said was not documented.
 */
import { type Archive, buildArchive } from './archive.ts';
import { type Decision, type EvidenceKind, MEDICINE_KINDS } from './evidence.ts';
import { missingPages, PRIOR, type Readings, settle } from './gap.ts';
import { topicOf } from './topics.ts';
import { adjustments, type Weights, weigh } from './weigh.ts';

export interface Case {
  decision: Decision;
  /** What the reviewer said the file did not show. */
  truth: EvidenceKind[];
  shown: EvidenceKind[];
}

/**
 * Lost appeals from these years where the reviewer named something the file did not show. With `fixable`, only what a
 * document could have answered counts: the question a patient has before an appeal.
 */
export function casesFrom(
  decisions: readonly Decision[],
  { from, to = Number.POSITIVE_INFINITY, fixable = false }: { from: number; to?: number; fixable?: boolean },
): Case[] {
  return decisions
    .filter((decision) => decision.outcome === 'lost' && decision.year >= from && decision.year <= to)
    .map((decision) => {
      const shown = decision.present.map((finding) => finding.kind);
      const truth = decision.missing
        .filter((gap) => gap.reason === 'undocumented' && (!fixable || gap.fix === 'document'))
        .map((gap) => gap.kind)
        .filter((kind) => !MEDICINE_KINDS.includes(kind) && !shown.includes(kind));
      return { decision, truth, shown };
    })
    .filter(({ truth }) => truth.length > 0);
}

export interface Score {
  cases: number;
  first: number;
  firstThree: number;
}

export function score(cases: readonly Case[], answer: (test: Case) => readonly EvidenceKind[]): Score {
  let first = 0;
  let firstThree = 0;
  for (const test of cases) {
    const answers = answer(test);
    if (answers.length > 0 && test.truth.includes(answers[0])) first += 1;
    if (answers.slice(0, 3).some((kind) => test.truth.includes(kind))) firstThree += 1;
  }
  return { cases: cases.length, first: first / cases.length, firstThree: firstThree / cases.length };
}

/** The archive as it stood at the end of `year`: nothing later can leak into an answer. */
export function archiveUntil(decisions: readonly Decision[], year: number): Archive {
  return buildArchive(decisions.filter((decision) => decision.year <= year));
}

export function byCounting(archive: Archive, prior: number = PRIOR): (test: Case) => EvidenceKind[] {
  return ({ decision, shown }) =>
    missingPages(archive, topicOf(archive.map, decision), shown, prior).map((suggestion) => suggestion.kind);
}

/** The answer as the agents give it: the count, fitted to the patient, with the model's readings beside it. */
export function byAgents(
  archive: Archive,
  weights: Weights,
  readings?: (test: Case) => Readings,
): (test: Case) => EvidenceKind[] {
  return (test) => {
    const { decision, shown } = test;
    const topic = topicOf(archive.map, decision);
    const { treatment, condition } = decision;
    const added = adjustments(weights, { topic, treatment, condition, shown });
    return settle(weigh(missingPages(archive, topic, shown), added), readings?.(test)).map((row) => row.kind);
  };
}

/** The simplest possible advice: always name what is missing most often in the whole archive. */
export function byHabit(archive: Archive): (test: Case) => EvidenceKind[] {
  const order = (Object.entries(archive.all.kinds) as [EvidenceKind, { lostWithout: number }][])
    .filter(([kind]) => !MEDICINE_KINDS.includes(kind))
    .sort((a, b) => b[1].lostWithout - a[1].lostWithout)
    .map(([kind]) => kind);
  return ({ shown }) => order.filter((kind) => !shown.includes(kind));
}
