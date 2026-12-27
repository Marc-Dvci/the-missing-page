# Evaluation

Three questions, each with the command that answers it again:

1. [Can the memory name the page a reviewer said was missing?](#naming-the-missing-page) `npm run evaluate`
2. [Does it learn what it doesn't know?](#learning-a-treatment) `node --env-file=.env pipeline/learn.ts --count 40`
3. [What does one shared lesson change?](#what-one-shared-lesson-changes) `node --env-file=.env pipeline/lesson.ts`

## From decisions to counts

California publishes the findings of every Independent Medical Review: 42,749 decisions from 2001 to 2026, of which patients won 22,445 and lost 20,304.

[`extract.ts`](../pipeline/extract.ts) reads each one with qwen4-35b-a3b and sorts what the reviewer relied on, or missed, into 24 kinds of evidence ([`evidence.ts`](../src/core/evidence.ts)). Every item
needs a quote that exists in the decision, word for word once typography is set aside. The archive holds 193,685 items that passed; 6,912 were refused because the quote or the kind did
not check out.

A gap also needs a reason. `undocumented` means that the file does not show it, and a page can fix that. `not_met` and `not_proven` mean that the rule isn't satisfied, or that medicine has too
little evidence for this use. Only the first kind counts towards a missing page: 8,088 of the 20,304 lost appeals (40%) have one.

## Ranking the missing pages

For a treatment, each kind of evidence the file lacks gets a share: how often its absence was named when appeals were lost. Few treatments have hundreds of lost appeals, so the share is corrected in
steps, from the whole archive to similar treatments, then to this one:

$$share = \frac{lost\ without\ it + 30 \times share\ one\ level\ above}{lost + 30}$$

The 30 was chosen on appeals lost from 2021 to 2023. The formula exists twice, in SQL ([`ledger.ts`](../src/db/ledger.ts)) for the agents and in TypeScript ([`gap.ts`](../src/core/gap.ts)) for the
browser. [`agree.ts`](../pipeline/agree.ts) asks both the same 320 questions on 160 treatments, and CI fails on a single different answer.

## Naming the missing page

**The test.** Take every appeal lost from 2024 on where the reviewer named at least one missing page. Hide the reviewer's reasons. Give the system the treatment and the kinds of evidence the file did
show, and ask what was missing. An answer is right when the reviewer named it. The memory stops at the end of 2023.

| | Appeals | Right first | In the first three |
|---|---|---|---|
| **Shared memory** | 650 | **37.4%** | **63.2%** |
| Always the most common gap | 650 | 26.9% | 53.1% |
| qwen4-max with thinking, no shared memory | 400 | 34.3% | 58.0% |
| Shared memory on those same 400 | 400 | 37.3% | 64.8% |

There are 21 kinds to choose from. The model's answers are recorded in [`data/eval`](../data/eval/qwen4-max.json), so the table can be scored again without a key.

**The learning curve.** The same 650 appeals, with the memory cut at earlier years:

| Memory up to | Decisions | Right first | In the first three |
|---|---|---|---|
| 2003 | 1,461 | 25.7% | 49.1% |
| 2007 | 5,630 | 30.9% | 54.0% |
| 2011 | 11,471 | 30.9% | 58.8% |
| 2015 | 17,383 | 35.4% | 59.4% |
| 2019 | 28,406 | 36.2% | 61.5% |
| 2023 | 36,758 | 37.4% | 63.2% |

## Learning a treatment

For 40 of the most appealed treatments, the Librarian searched the shared memory, wrote the card when it wasn't there, and had Meko replay the same search.

| | First search | Replayed |
|---|---|---|
| The treatment's own card found, graded high | 2 of 40 | 40 of 40 |
| Median best match | 0.70 | 0.87 |

6 first searches were graded "high" on the card of a neighbouring treatment. The Librarian checks whose card it is, so it wrote the right one anyway.

Asked the same 40 questions again afterwards, as the next patients would, the memory found all 40 at the first search, in a median of 1.1 seconds
([`recall.ts`](../pipeline/recall.ts), [`recall.json`](../data/eval/recall.json)).

**Reading saved.** The 40 cards hold 111,426 characters and the 14,779 decisions behind them 29,871,769, so an agent reads 268 times less, and still gets counts over all of them.

## What one shared lesson changes

Ruth's lesson says to ask for the pharmacy's fill history. Daniel's clinic agent planned its first search ten times with that lesson and ten times without, and each search ran on Meko.

| First search | Without the lesson | With it |
|---|---|---|
| Looks for the pharmacy's record | 0 of 10 | 10 of 10 |
| Median match with the right page | 0.33 | 0.99 |
| Right page on top | 9 of 10 | 7 of 10 |

The lesson sends the agent to the right kind of document every time, and the match is usually near perfect. Three of its wordings brought back nothing, which is why the agent makes three searches and
not one. All twenty are in [`data/eval/lesson.json`](../data/eval/lesson.json).

## One node, one question

On one YugabyteDB 2025.2 node in Docker, ranking the missing pages of a treatment over 42,749 decisions and 193,685 findings takes a median of 85 ms, and 186 ms at most, with four questions at a time.
Loading the whole archive takes about 16 seconds.
