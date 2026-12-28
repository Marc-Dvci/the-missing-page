/**
 * The last word belongs to plain code. It sets two readings beside the count, puts first what the plan's own letter asks
 * for, and counts in the archive how many reviewers named the thing before anyone repeats it.
 */
import { EVIDENCE, type EvidenceKind } from '../core/evidence.ts';
import { type Suggestion, settle } from '../core/gap.ts';
import { type Choice, type Examination, examine } from './examine.ts';

export interface Count extends Suggestion {
  /** The share, fitted to this patient (`weigh.ts`). */
  score: number;
}

export interface Decided {
  kind: EvidenceKind;
  /** The exact document to ask for. */
  document: string;
  /** What names it, such as a medicine or a test. Empty when fewer than two reviewers named it. */
  term: string;
  /** Lost appeals for this treatment where the reviewer named it. */
  named: number;
  why: string;
  /** The next two kinds worth adding. */
  next: EvidenceKind[];
  /** Whether the plan's own letter asks for it. */
  asked: boolean;
}

export interface Decision extends Examination {
  /** Every kind the file lacks, by how likely this patient is to need it. */
  counts: readonly Count[];
  /** Counts the reviewers of lost appeals who named this very thing. */
  naming: (kind: EvidenceKind, term: string) => Promise<number>;
}

/** Words that name no medicine and no test, whatever stands beside them. */
const GENERAL =
  /^(trials?|records?|notes?|reports?|results?|therap(y|ies)|treatments?|medications?|medicines?|drugs?|agents?|documentation|failures?|history|tests?|scores?|doses?|prior|with|from|two|three|multiple|preventi(ve|ves|on|ative)|prophylactics?|standard|conservative|alternatives?|adequate|formal|recent|first-line|oral|topical|generic)$/i;

const WORD = /[^\p{L}\p{N}-]+/u;

/** One reviewer is an anecdote: a name counts once two of them wrote it. */
const ENOUGH = 2;

/**
 * The name reviewers used. The Examiner may write "ezetimibe", "ezetimibe trial" or "ezetimibe and bempedoic acid":
 * the whole term first, then its parts, then its single words. None when fewer than two reviewers used any.
 */
async function mostNamed(term: string, condition: string, naming: (name: string) => Promise<number>) {
  const parts = term.split(/\s*(?:,|\/|\bor\b|\band\b|[()])\s*/);
  // A single word has to be a name: "preventive" describes a medicine, and "migraine" is why the patient takes it.
  const illness = new Set(condition.toLowerCase().split(WORD));
  const words = term.split(WORD).filter((word) => word.length >= 4 && !illness.has(word.toLowerCase()));
  // "Growth hormone stimulation test" may stand in the decisions as "stimulation test".
  const said = term.split(' ');
  const endings = said.slice(0, -1).map((_, index) => said.slice(index).join(' '));
  const asked = new Set<string>();
  for (const names of [[term, ...endings], parts, words]) {
    const wanted = [...new Set(names)]
      .filter((name) => name.length >= 3 && !GENERAL.test(name) && !asked.has(name))
      .slice(0, 5);
    for (const name of wanted) asked.add(name);
    const counted = await Promise.all(wanted.map(async (name) => ({ term: name, named: await naming(name) })));
    const best = counted.sort((x, y) => y.named - x.named)[0];
    if (best && best.named >= ENOUGH) return best;
  }
  return { term: '', named: 0 };
}

const withoutStop = (text: string): string => text.replace(/[.;\s]+$/, '');

export async function decide({ counts, naming, ...asked }: Decision): Promise<Decided> {
  // The same model answers twice, once without the card, so that a card that misleads can be outvoted.
  const [choices, second] = await Promise.all([
    examine(asked),
    asked.card ? examine({ ...asked, card: '' }).catch(() => []) : [],
  ]);
  const shown = new Set(asked.facts.map((fact) => fact.kind));
  // What the plan's own letter names comes first.
  const letter = (asked.asks ?? []).map((item) => item.kind).filter((kind) => !shown.has(kind));
  const kindsOf = (found: Choice[]) => found.map((item) => item.kind);
  const ranked = settle(counts, { card: kindsOf(choices), alone: kindsOf(second) }).map((row) => row.kind);
  const [kind, ...next] = [...new Set([...letter, ...ranked])];
  const choice = [...choices, ...second].find((item) => item.kind === kind && item.document !== '');
  const { term, named } = await mostNamed(choice?.term ?? '', asked.condition, (name) => naming(kind, name));
  return {
    kind,
    document: withoutStop(choice?.document ?? EVIDENCE[kind].ask),
    term,
    named,
    why: choice?.why || 'Reviewers missed this most often when appeals like this one were lost.',
    next: next.slice(0, 2),
    asked: letter.includes(kind),
  };
}
