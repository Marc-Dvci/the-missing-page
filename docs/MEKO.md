# How The Missing Page uses Meko

The agents hand each other nothing directly. What the Reader finds goes into the patient's datapack, and the Examiner works from what comes back; the pages are stored as artifacts, and the Writer fetches them by
their hash; what one patient learns reaches the next one through Collective Memory. This page follows Ruth's case, whose complete record is in
[`web/public/data/runs/ruth.json`](../web/public/data/runs/ruth.json) and on the site under "What the agents did".

## One datapack per patient, one per clinic, one shared

| Datapack | Holds | Reader | Librarian | Examiner | Clinic | Writer | Learner |
|---|---|---|---|---|---|---|---|
| Appeal decisions | cards, shared lessons | | yes | yes | | yes | yes |
| Patient file: Ruth, Patient file: Daniel | facts, pages, the packet | their own case | | their own case | | their own case | their own case |
| Clinic charts: Harbor Street Cardiology, Lakeside Dermatology | what each clinic keeps | | | | its own | | |

A case is given three datapack ids: the shared memory, its own patient and that patient's clinic. In Ruth's run, no agent has a name for Daniel's file. Inside the case, each agent has a list
([`run-log.ts`](../src/agents/run-log.ts)) that [`client.ts`](../src/meko/client.ts) enforces before a request leaves the app, so Meko never sees the attempt. In both runs the clinic's agent also tries to read the patient's file. The attempt is
refused and written down.

## One case, step by step

| Step | Writes to Meko | Reads from Meko |
|---|---|---|
| Reader | `artifact_put` × 6 (the pages), `memory_add` × 12 (one fact each, with its quote and page) | |
| Librarian | upload of the Repatha card | `context_search`, `selflearning_query_log`, `selflearning_verify` |
| Examiner | | `memory_get_all` (the facts), `memory_get_all` with `promoted: true` (the lessons), the card; then four SQL statements on YugabyteDB |
| Clinic | | `knowledgebase_search` in its own chart, until a page proves the point |
| Examiner | `artifact_put`, `memory_add` × 2 (the new page and its facts) | `memory_get_all`, then SQL again |
| Writer | `artifact_put` (the packet) | `artifact_get` × 7 (every page, by its hash) |
| Learner | `memory_add`, and `memory_promote` after the patient's yes | the lessons already there |

`conversation_add_message` closes each step with the question, the answer, the reasoning, the plan, the sources and the SQL. `track_token_usage` adds the tokens. The whole case takes under a minute.

## Reading the trace back

After a run, [`traces.ts`](../src/agents/traces.ts) asks Meko for its own record of every step (`/decision-trace` and `/trace`) and saves it beside the agent's. On the site, opening a step shows
the plan, the documents each search returned with their scores, the phases Meko logged, and how many statements Meko itself ran on YugabyteDB to answer. Two accounts of the same step, one from the agent and
one from Meko, sit next to each other.

## The card, and why it has one heading

A card is what an agent reads instead of the decisions. It gives the counts for one treatment, then the reviewers' words behind each count, with the decision numbers:

```text
# Appeals for Evolocumab (Repatha)

Evolocumab (Repatha) (also written repatha injector, repatha pushtronex) was refused and appealed 117 times between 2016 and 2026. Patients won 47 and lost 70. In 57 of the lost appeals, the reviewer named something the file did not show.
What the lost files did not show:
- Proof of the diagnosis [diagnosis]: missing in 31 of 70 lost appeals (44%).
  Decision MN24-41870 (2024): "the records do not reflect that the patient meets the criteria for a diagnosis of heterozygous familial hypercholesterolemia"
  Other reviewers: ...
- Treatments already tried, and how they failed [tried_failed]: missing in 31 of 70 lost appeals (44%).
  Decision MN25-43459 (2025): "the records lack documentation of an adequate trial with bempedoic acid"
  Other reviewers: No trial of bempedoic acid or ezetimibe documented (MN25-43575); ...
...
What the winning files showed:
- Why the usual treatment is unsafe for this patient [cannot_take]: cited in 66% of the 47 appeals that won and 16% of those that lost.
```

Ruth's file already proves her diagnosis, so the second line is the one that matters to her.

Meko cuts a document at every heading. With a heading per kind of evidence, a search brought back a third of a card, and the Examiner decided from a third of the evidence. With a single heading the card comes back
whole, so that is how [`writeCard`](../src/core/card.ts) writes it.

## The self-learning loop

[`learn.ts`](../src/agents/learn.ts) does this for one treatment:

1. The Librarian searches in the words of the patient's letter: the treatment as the plan wrote it, and the condition.
2. The answer counts only when the card carries this very treatment's title. Cards read alike, so a strong match can belong to a neighbour.
3. Otherwise the Librarian writes the card from the archive, uploads it, and waits until it is indexed.
4. It finds its own search in Meko's log, by the words and the time, and asks Meko to replay it. A datapack keeps fifty replays; after that, the Librarian makes the same search again itself.

`pipeline/learn.ts` ran the loop over 36 of the most appealed treatments, each asked about in the words of a real appeal ([`learning.json`](../web/public/data/learning.json)). Of 36 common treatments, 2 had a card when the first patient asked. After the Librarian's work, 35 came back at once for a second patient who asked in other words.

Meko's portal draws the loop as well. This is Otezla, Daniel's drug, in the first round:

![Meko's self-learning tab: best-hit score 0.69 as asked, 0.88 at run 1, now High.](meko-portal.png)

## Collective memory between patients

A lesson has to pass three gates before another patient's agent can read it:

1. Plain rules refuse any date, any number, any contact detail, and any capital letter in the middle of a sentence, so a name is caught even when nobody listed it. The refusal goes back to the model with the words
   that caused it.
2. The lesson is saved with `memory_add`, where only its owner sees it.
3. The patient says yes, and `memory_promote` moves it to Collective Memory.

The next patient's agents read the lessons about the kind of document they lack, the most confirmed first. When a later case teaches the same thing, the Learner promotes a confirmation that points to the first lesson,
so the memory gains weight and not length. That is what Daniel's case did with Ruth's.

Visitors of the site can leave a lesson as well. The server drafts it from the page they found, seals the text, and shares only a sealed text, so nobody can write into the memory by hand. Each draft carries its
own ticket, so one visitor's yes counts once, however often it is sent.

## The live run

On the site, `POST /api/decide` ([`app.ts`](../src/server/app.ts)) runs the Librarian and the Examiner on Meko for a visitor's own denial and sends each step to the page as it happens. The memory is asked about a
treatment and a condition; nothing else of the visitor's file reaches it. The Examiner answers with the card and once more without it, so a card that misleads can be outvoted. Its counts are SQL, as in Ruth's case, and fitted to this patient, on YugabyteDB AMP for the public site and
on whatever `DATABASE_URL` points to elsewhere ([`counting.ts`](../src/server/counting.ts)). The page shows each statement. The run ends with a turn in Meko, which stores how the answer was reached: the card, the calls and the statements, without their values. What the
visitor's file shows or lacks stays out of it. The page shows the trace number.

## Staying inside the plan

The Free plan's allowance never renews, so [`Budget`](../src/meko/client.ts) counts every metered call before it is sent and stops at a limit. On the public site, one Durable Object keeps the totals per
visitor, per day and for all time ([`ALLOWANCE`](../src/server/app.ts)). When the searches of the day are spent, the Examiner works from the same card, written from the archive.
