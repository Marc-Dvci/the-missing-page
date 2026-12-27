# How The Missing Page uses Meko

Every agent step is a turn in a Meko conversation, and everything an agent knows about a case comes from a datapack it is allowed to open. This page follows Ruth's case, whose complete record is in
[`web/public/data/runs/ruth.json`](../web/public/data/runs/ruth.json) and on the site under "What the agents did".

## Four datapacks and who may open them

| Datapack | Holds | Reader | Librarian | Examiner | Clinic | Writer | Learner |
|---|---|---|---|---|---|---|---|
| Appeal decisions | cards, shared lessons | | yes | yes | | yes | yes |
| Patient file: Ruth | her pages, her facts, her packet | yes | | yes | | yes | yes |
| Patient file: Daniel | the same, for him | yes | | yes | | yes | yes |
| Clinic charts | what each clinic keeps | | | | yes | | |

The list is in [`run-log.ts`](../src/agents/run-log.ts) and enforced in [`client.ts`](../src/meko/client.ts), before a request leaves the app. In both runs the clinic's agent also tries to open the
patient's file. The attempt is refused and written down.

## One case, step by step

| Step | Meko calls | What is stored |
|---|---|---|
| Reader | `knowledgebase_upload_document` × 6, `memory_add` × 12 | each page, and each fact with the page it comes from |
| Librarian | `context_search`, upload, `selflearning_query_log`, `selflearning_verify` | the Repatha card. The match went from low (0.00) to high (0.87) |
| Examiner | three SQL statements on YugabyteDB, `memory_get_all` with `promoted: true` | the statements, their values, row counts and timings, in the turn's metadata |
| Clinic | upload × 3, `context_search` × 3 | its three searches with their grades, and why it chose the page |
| Examiner | upload, `memory_add` × 2, SQL | the new page, its facts and the second count |
| Writer | `artifact_put` | the packet, with its content hash |
| Learner | `memory_add`, `memory_promote` | the lesson, shared after the patient's yes |

`conversation_add_message` closes each step with the question, the answer, the reasoning and the plan. `track_token_usage` adds the tokens.

## Reading the trace back

After a run, [`traces.ts`](../src/agents/traces.ts) asks Meko for its own record of every step (`/decision-trace` and `/trace`) and saves it beside the agent's. On the site, opening a step shows
the plan, the documents each search returned with their scores, the phases Meko logged, and how many statements Meko itself ran on YugabyteDB to answer. Two accounts of the same step, one from the agent and
one from Meko, sit next to each other.

## The self-learning loop

[`learn.ts`](../src/agents/learn.ts), about 60 lines, does this for one treatment:

1. The Librarian searches the shared knowledge base with a fixed question about the treatment.
2. The answer counts only when Meko grades it "high" **and** the card is about this very treatment. Cards read alike, so a strong match can belong to a neighbour: a search for inpatient psychiatric care
   came back "high" on the card for residential treatment.
3. Otherwise the Librarian writes the card from the archive, uploads it, and waits until it is indexed.
4. It finds its own search in Meko's log, by the words and the time, and asks Meko to replay it.

`pipeline/learn.ts` runs the loop over 40 of the most appealed treatments and records both grades and both scores in
[`learning.json`](../web/public/data/learning.json). 2 were found at the first search, 40 of 40 on replay, and the median best match went from 0.70 to 0.87.

Meko's portal keeps the same record. This is Otezla, Daniel's drug, before and after its card:

![Meko's self-learning tab: best-hit score 0.69 as asked, 0.88 at run 1, now High.](meko-portal.png)

The same loop runs on the site. Under "Check any denial", a visitor who asks about a treatment nobody has asked about sees the first grade, the new card and the second grade. The four times it was recorded, that took 4 to 12 seconds.
What the visitor pasted never goes into a card, because cards are written from the public archive only.

## Collective memory between patients

A lesson has to pass three gates before another patient's agent can read it:

1. Plain rules refuse any name in the case, any date, any number, any contact detail. The refusal goes back to the model with the words that caused it.
2. The lesson is saved with `memory_add`, where only its owner sees it.
3. The patient says yes, and `memory_promote` moves it to Collective Memory.

Daniel's Examiner reads the promoted lessons, finds the one about the kind of page he lacks, and adds it to the request. The clinic's agent looks for the document the lesson names first.
[EVALUATION.md](EVALUATION.md#what-one-shared-lesson-changes) measures that.

## What an agent reads instead of the archive

A card is a page. It gives the counts for one treatment, then the reviewer's words behind each count, with the decision number:

```text
## Evolocumab (Repatha) denied: what was missing from the files that lost

- Proof of the diagnosis: missing in 31 of 70 lost appeals (44%).
  Decision MN25-43459 (2025): "The documentation does not support established cardiovascular disease."
- Treatments already tried, and how they failed: missing in 31 of 70 lost appeals (44%).
  Decision MN25-43459 (2025): "the records lack documentation of an adequate trial with bempedoic acid"

## Evolocumab (Repatha) approved on appeal: what the winning files showed

- Treatments already tried, and how they failed: cited in 38% of the 47 appeals that won and 4% of those that lost.
```

The 40 cards of the learning round hold 111,426 characters, and the 14,779 decisions behind them hold 29,871,769.

## Staying inside the plan

The Free plan's allowance never renews, so [`Budget`](../src/meko/client.ts) counts every metered call before it is sent and stops at a limit. On the public site, one Durable Object keeps the totals per
visitor, per day and for all time ([`ALLOWANCE`](../src/server/app.ts)).
