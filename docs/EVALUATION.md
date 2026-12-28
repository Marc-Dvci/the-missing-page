# Evaluation

Four questions, each with the command that answers it again:

1. [Does the memory help an agent name the missing document?](#naming-the-missing-document) `npm run evaluate`, no key
2. [Do two readers see the same thing in a decision?](#a-second-reader) `npm run evaluate`, no key
3. [Does it learn what it doesn't know?](#learning-a-treatment) `node --env-file=.env pipeline/learn.ts`
4. [What do the lessons of other patients change?](#what-lessons-change) `node --env-file=.env pipeline/lessons.ts`

## From decisions to counts

California publishes the findings of every Independent Medical Review: 42,749 decisions from 2001 to 2026, of which patients won 22,445 and lost 20,304.

**First reading.** [`extract.ts`](../pipeline/extract.ts) reads each one with qwen4-35b-a3b and sorts what the reviewer relied on, or missed, into 24 kinds of evidence ([`evidence.ts`](../src/core/evidence.ts)).
Every item needs a quote that exists in the decision, word for word once typography is set aside. The archive holds 193,685 items that passed; 6,912 were refused because the quote or the kind did not check out.

**Second reading.** "The file does not show it" can mean that the record says the opposite. [`steps.ts`](../pipeline/steps.ts) sets each such remark beside the whole decision again, this time with
deepseek-v4.1-flash, and moved 494 of them out of the gaps. In what remains, 7,800 of the 20,304 lost appeals name something the file did not show.

**Could a document have answered?** [`fixable.ts`](../pipeline/fixable.ts) asks that of every appeal lost since 2021. A record the patient may already have counts, and so does a statement the doctor can write. A
treatment that was never tried doesn't, and neither does a symptom the patient, as the reviewer describes them, doesn't have.

| Appeals lost since 2021 | |
|---|---|
| All | 4,208 |
| The reviewer named something the file did not show | 1,622 |
| A document could have answered | 1,185 |

## Ranking what is missing

For a treatment, each kind of evidence the file lacks gets a share: how often its absence was named when appeals were lost. Few treatments have hundreds of lost appeals, so the share is corrected in
steps, from the whole archive to similar treatments, then to this one:

$$share = \frac{lost\ without\ it + 30 \times share\ one\ level\ above}{lost + 30}$$

The 30 was chosen on appeals lost from 2021 to 2023. The formula exists twice, in SQL ([`ledger.ts`](../src/db/ledger.ts)) for the agents and in TypeScript ([`gap.ts`](../src/core/gap.ts)) for the
browser. [`agree.ts`](../pipeline/agree.ts) asks both the same 960 questions on 160 treatments, 320 rankings and 640 counts of a name, and CI fails on a single different answer.

The Examiner, a language model, reads the card and the file and gives its own three kinds, each with the exact document. [`combine`](../src/core/gap.ts) sets that reading beside the count: the Examiner's first answer
stands unless reviewers missed another kind much more often. Its weights were chosen on 2021 to 2023 too.

## Naming the missing document

**The test.** Take appeals lost since 2024 where a document could have answered the reviewer: 300 of them, spread evenly over the years and the treatments. Hide the reviewer's reasons. Give the agent the treatment, the
condition and what the file did show, and ask what was missing. An answer is one of 21 kinds of document, and it is right when the
reviewer named that kind.

**The memory.** A Meko datapack holds 241 cards written from the decisions up to the end of 2023. The agent searches it with the reviewer's own words for the treatment and the condition, and reads the card that comes
back. [`past.ts`](../pipeline/past.ts) runs this, and [`data/eval/meko.json`](../data/eval/meko.json) keeps every answer.

| | Right first | In the first three |
|---|---|---|
| **deepseek-v4.1-flash with the memory** | **42.7%** | **63.3%** |
| The same model alone | 36.3% | 53.7% |
| Counting the archive, no model | 42.3% | 63.3% |
| Always the three most common gaps | 19.3% | 54.0% |

With the memory, the same model is right within three answers on 62 appeals where it is wrong alone, and wrong on 33 where it is right alone (McNemar's exact test, p = 0.004). The right card came back for 270 of the 300 questions:
130 of the 141 about a treatment with its own card, and 140 of the 159 about a rare one that shares a card with its family.

The model answers in about 150 words. qwen4-max, a much larger model, reasoned at length on 199 of the same appeals without the memory and reached 43.7% and 66.8%; on those, the small one with the memory reaches 46.2% and
66.8%.

**The learning curve.** The same 300 appeals, counted with the archive cut at earlier years:

| Archive up to | Decisions | Right first | In the first three |
|---|---|---|---|
| 2003 | 1,461 | 17.0% | 42.7% |
| 2007 | 5,630 | 25.7% | 46.3% |
| 2011 | 11,471 | 25.7% | 54.3% |
| 2015 | 17,383 | 34.0% | 56.3% |
| 2019 | 28,406 | 39.0% | 61.7% |
| 2021 | 32,736 | 40.3% | 64.3% |
| 2023 | 36,758 | 42.3% | 63.3% |

## A second reader

The labels come from language models, so another one, from a different family, read 200 of the decisions lost since 2024 without seeing them: Claude Haiku 5.5, in two sittings of 100. It listed what each reviewer said the
file did not show ([`second-reader.json`](../data/eval/second-reader.json)).

| | |
|---|---|
| Decisions where both readers name at least one kind in common | 148 of 200 |
| Kinds of ours that the second reader names too | 186 of 267 |
| Same answer to "could a document have answered?" | 144 of 186 |
| Counting, in the first three, scored on our labels | 62.0% |
| Counting, in the first three, scored on the second reader's | 64.3% |

The two disagree most often on which of two close kinds a remark belongs to, and the score doesn't depend on whose labels are used.

## Learning a treatment

For 36 of the most appealed treatments, a first patient asks the shared memory in the words of the newest real appeal. When the treatment's card doesn't come back, the Librarian writes it and has Meko replay the same
search. Then a second patient asks about the same treatment, with the treatment and the condition written another way.

| | |
|---|---|
| The card was there for the first patient | 2 of 36 |
| The card came back for the second patient, at the first search | 35 of 36 |
| Median time of that search | 1.5 s |

The 36 cards hold 171,384 characters and the 15,896 decisions behind them 31,460,588, so an agent reads a page and still gets counts over all of them.

## What lessons change

Sixteen patients each need one page from a clinic archive of 224 pages ([`data/charts`](../data/charts/patients.json)). In each chart, thirteen pages mention the case and one proves it, which a separate check confirms.
The page has the name a clinic would give it: a pharmacy's fill history, an attendance sheet, a report from a school, a form filled in while waiting that names neither the illness nor the score. The clinic's agent has
six searches. It looks once with no lessons, and once with whatever the patients before left in Meko, and whoever finds the page leaves a lesson or confirms an earlier one. The whole round was run twice.

For the patients who had somebody before them:

| 24 later patients | Pages found | At the first search | Searches in all |
|---|---|---|---|
| Without lessons | 22 | 13 | 48 |
| With the lessons of the patients before | 23 | 17 | 35 |

The lesson changes where the agent starts. Hugo Brandt was refused Xeljanz and needs a score for his arthritis. Without a lesson the agent searched for "rheumatoid arthritis disease activity score DAS28" and had not found
the page after six searches. An earlier patient's depression score had been on a waiting-room form, so with that lesson it searched for "questionnaire scored total photocopy clinic", and there it was. Nine of the 24 needed
fewer searches with the lessons and four needed more, which makes 13 fewer in all. The two rounds left 10 lessons and 21 confirmations; every search is in [`lessons.json`](../data/eval/lessons.json).

## One node, one question

On one YugabyteDB 2025.2 node in Docker on a desktop PC (Ryzen 5 7600), ranking what is missing for a treatment over 42,749 decisions and 193,685 findings takes a median of 123 ms, and 427 ms at most, with
four questions at a time. Loading the whole archive takes about 16 seconds. CI asks the same questions on GitHub's smaller shared machines, where the median is around 430 ms.

The public site counts on YugabyteDB AMP, Yugabyte's serverless Postgres, with 1 vCPU. Asked the 960 questions of `agree.ts`, it gave the same 960 answers.
