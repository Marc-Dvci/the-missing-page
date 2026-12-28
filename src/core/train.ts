/**
 * Learns the weights of `weigh.ts` from lost appeals. For every year, each appeal is seen with the archive of the years
 * before it, as it would have been that day, and the weights move until the documents reviewers named come first.
 */
import { type Archive, buildArchive, levels } from './archive.ts';
import { type Case, casesFrom } from './evaluate.ts';
import { type Decision, EVIDENCE_KINDS, type EvidenceKind, MEDICINE_KINDS } from './evidence.ts';
import { PRIOR } from './gap.ts';
import { minimise } from './minimise.ts';
import { topicOf } from './topics.ts';
import { FLOOR, type Weights, wordsIn } from './weigh.ts';

const KINDS = EVIDENCE_KINDS.filter((kind) => !MEDICINE_KINDS.includes(kind));
const N = KINDS.length;
/** The first year with an archive behind it. */
export const FIRST = 2004;
/** A word has to stand in this many appeals. */
const RARE = 3;
/** An appeal of twenty years ago counts about a third of a new one. */
const MEMORY = 20;
/** What a file shows speaks more softly than the words of the request. */
const SOFT = 0.4;
/** How hard each part is held near zero: words, the common part, the four counts, and what only a document can fix. */
const HOLD = { words: 2, kinds: 1, counts: 4, document: 5 };

/** Four views of the archive for one treatment: missing overall, missing in its family, shown when won, shown when lost. */
const VIEWS = 4;

function view(archive: Archive, topicId: string): { views: Float64Array; share: Float64Array } {
  const chain = levels(archive, topicId).reverse();
  const views = new Float64Array(VIEWS * N);
  const share = new Float64Array(N);
  KINDS.forEach((kind, index) => {
    const missing: number[] = [];
    let [without, won, lost] = [0, 0, 0];
    for (const count of chain) {
      const seen = count.kinds[kind];
      without = (seen.lostWithout + PRIOR * without) / (count.lost + PRIOR);
      won = (seen.wonShown + PRIOR * won) / (count.won + PRIOR);
      lost = (seen.lostShown + PRIOR * lost) / (count.lost + PRIOR);
      missing.push(without);
    }
    share[index] = Math.log(without + FLOOR);
    views[index] = Math.log(missing[0] + FLOOR);
    views[N + index] = Math.log((missing[1] ?? missing[0]) + FLOOR);
    views[2 * N + index] = Math.log(won + 0.01);
    views[3 * N + index] = Math.log(lost + 0.01);
  });
  return { views, share };
}

interface Row {
  year: number;
  words: string[];
  shown: number[];
  views: Float64Array;
  share: Float64Array;
  /** What the reviewer missed, and the part of it a document could have answered. */
  missed: number[];
  document: number[];
}

const placesOf = (kinds: Iterable<EvidenceKind>): number[] =>
  [...new Set(kinds)].map((kind) => KINDS.indexOf(kind)).filter((place) => place >= 0);

function rowOf({ decision, truth, shown }: Case, archive: Archive): Row {
  const answered = decision.missing.filter((gap) => gap.reason === 'undocumented' && gap.fix === 'document');
  const missed = placesOf(truth);
  return {
    year: decision.year,
    words: wordsIn(decision.treatment, decision.condition),
    shown: placesOf(shown),
    ...view(archive, topicOf(archive.map, decision)),
    missed,
    document: placesOf(answered.map((gap) => gap.kind)).filter((place) => missed.includes(place)),
  };
}

/** Every lost appeal up to `until` that names something missing, each beside the archive of the years before it. */
export function rowsUntil(decisions: readonly Decision[], until: number): Row[] {
  const known = decisions.filter((decision) => decision.year <= until);
  const first = Math.min(FIRST, until);
  const years = Array.from({ length: Math.max(0, until - first + 1) }, (_, index) => first + index);
  return years.flatMap((year) => {
    const cases = casesFrom(known, { from: year, to: year });
    const before = known.filter((decision) => decision.year < year);
    if (cases.length === 0 || before.length === 0) return [];
    const archive = buildArchive(before);
    return cases.map((item) => rowOf(item, archive));
  });
}

/** Weights for every treatment of `archive`, learned from the rows. */
export function learnWeights(rows: readonly Row[], archive: Archive): Weights {
  const times = new Map<string, number>();
  for (const { words } of rows) for (const word of words) times.set(word, (times.get(word) ?? 0) + 1);
  const vocabulary = [...times].flatMap(([word, count]) => (count >= RARE ? [word] : [])).sort();
  const place = new Map(vocabulary.map((word, index) => [word, index]));
  const latest = Math.max(...rows.map((row) => row.year));

  // Each row as a few numbers: which weights it uses, and how much of each.
  const seen = rows.map((row) => {
    const known = row.words.flatMap((word) => place.get(word) ?? []);
    return {
      ...row,
      uses: [...known, ...row.shown.map((kind) => vocabulary.length + kind)],
      much: [...known.map(() => 1 / Math.sqrt(known.length)), ...row.shown.map(() => SOFT)],
      open: KINDS.map((_, kind) => !row.shown.includes(kind)),
      weight: Math.exp((row.year - latest) / MEMORY),
    };
  });

  const features = vocabulary.length + N;
  const [atKind, atView, atDocument] = [features * N, features * N + N, features * N + N + VIEWS];
  const score = new Float64Array(N);
  const push = new Float64Array(N);

  /** Adds one row's error when `wanted` should come first, and what each score should do about it. */
  const blame = (open: boolean[], wanted: number[], weight: number, extra: ArrayLike<number> | null): number => {
    const of = (kind: number) => score[kind] + (extra ? extra[atDocument + kind] : 0);
    let top = Number.NEGATIVE_INFINITY;
    for (let kind = 0; kind < N; kind += 1) if (open[kind]) top = Math.max(top, of(kind));
    let sum = 0;
    for (let kind = 0; kind < N; kind += 1) if (open[kind]) sum += Math.exp(of(kind) - top);
    const total = top + Math.log(sum);
    for (let kind = 0; kind < N; kind += 1) push[kind] = open[kind] ? weight * Math.exp(of(kind) - total) : 0;
    let error = 0;
    for (const kind of wanted) {
      error -= (weight / wanted.length) * (of(kind) - total);
      push[kind] -= weight / wanted.length;
    }
    return error;
  };

  const found = minimise(atDocument + N, (x, slope) => {
    slope.fill(0);
    let error = 0;
    for (const { uses, much, open, weight, views, share, missed, document } of seen) {
      for (let kind = 0; kind < N; kind += 1) {
        let sum = share[kind] + x[atKind + kind];
        for (let index = 0; index < VIEWS; index += 1) sum += x[atView + index] * views[index * N + kind];
        for (let index = 0; index < uses.length; index += 1) sum += much[index] * x[uses[index] * N + kind];
        score[kind] = sum;
      }
      const spread = () => {
        for (let kind = 0; kind < N; kind += 1) {
          const by = push[kind];
          if (by === 0) continue;
          slope[atKind + kind] += by;
          for (let index = 0; index < VIEWS; index += 1) slope[atView + index] += by * views[index * N + kind];
          for (let index = 0; index < uses.length; index += 1) slope[uses[index] * N + kind] += by * much[index];
        }
      };
      error += blame(open, missed, weight, null);
      spread();
      if (document.length > 0) {
        error += blame(open, document, 1, x);
        spread();
        for (let kind = 0; kind < N; kind += 1) slope[atDocument + kind] += push[kind];
      }
    }
    const hold = (from: number, to: number, by: number) => {
      for (let index = from; index < to; index += 1) {
        error += (by / 2) * x[index] ** 2;
        slope[index] += by * x[index];
      }
    };
    hold(0, atKind, HOLD.words);
    hold(atKind, atView, HOLD.kinds);
    hold(atView, atDocument, HOLD.counts);
    hold(atDocument, atDocument + N, HOLD.document);
    return error;
  });

  const hundredths = (value: number): number => Math.round(value * 100) || 0;
  const line = (feature: number, by = 1) => KINDS.map((_, kind) => hundredths(by * found[feature * N + kind]));
  return {
    kinds: KINDS,
    topics: Object.fromEntries(
      [...archive.counts.keys()].map((id) => {
        const { views } = view(archive, id);
        const own = KINDS.map((_, kind) => {
          let sum = found[atKind + kind] + found[atDocument + kind];
          for (let index = 0; index < VIEWS; index += 1) sum += found[atView + index] * views[index * N + kind];
          return hundredths(sum);
        });
        return [id, own];
      }),
    ),
    shows: Object.fromEntries(KINDS.map((kind, index) => [kind, line(vocabulary.length + index, SOFT)])),
    words: Object.fromEntries(
      vocabulary
        .map((word, index): [string, number[]] => [word, line(index)])
        .filter(([, row]) => row.some((value) => value !== 0)),
    ),
  };
}
