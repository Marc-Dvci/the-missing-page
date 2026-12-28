<h1 align="center">The Missing Page</h1>

<p align="center"><b>Finds the one document your health insurance appeal is missing, by comparing your file with 42,749 real appeal decisions.</b></p>

<p align="center">
  <a href="https://github.com/Marc-Dvci/the-missing-page/actions/workflows/tests.yml"><img src="https://github.com/Marc-Dvci/the-missing-page/actions/workflows/tests.yml/badge.svg" alt="tests"></a>
  <a href="https://github.com/Marc-Dvci/the-missing-page/actions/workflows/codeql.yml"><img src="https://github.com/Marc-Dvci/the-missing-page/actions/workflows/codeql.yml/badge.svg" alt="codeql"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/node-24-3c873a" alt="Node 24">
  <a href="https://codespaces.new/Marc-Dvci/the-missing-page?quickstart=1"><img src="https://img.shields.io/badge/open%20in-Codespaces-24292f?logo=github" alt="Open in GitHub Codespaces"></a>
</p>

<p align="center"><a href="https://the-missing-page.chatisthisreal.workers.dev/#/ruth"><b>Open it</b></a> · <a href="https://youtu.be/U5OjyPiac9w"><b>Watch the film</b></a> · <a href="#see-it-work">See it work</a> · <a href="#how-it-works">How it works</a> · <a href="#how-it-uses-meko">Meko</a> · <a href="#evidence">Evidence</a> · <a href="#run-it">Run it</a></p>

<p align="center"><a href="https://youtu.be/U5OjyPiac9w"><img src="docs/film.png" width="850" alt="Watch the film: The Missing Page finds the one document your health insurance appeal is missing."></a></p>

In California, a patient whose health plan refuses a treatment can ask an independent doctor to decide, and the state publishes every decision. Patients lost 4,208 of these appeals since 2021. In 1,622 of
them the reviewer wrote that the file did not show something it needed, and in 1,185 of those a document could have answered: a record the patient may already have, or a statement the doctor can write.

Tools that write appeal letters already exist. A better letter doesn't help when the proof isn't attached, and fewer than one denied claim in a hundred is appealed at
all[^1], so the few people who try should know what the reviewer will look for.

The Missing Page reads the denial and the file. It asks a shared memory how appeals for the same treatment were decided, and names the document to add, whom to ask, and how many reviewers asked for it. Once
the document is in, it writes the appeal, with a quote beside every sentence.

In audits in the financial sector, a note written on the day counts for more than anything remembered later. Reviewers of medical files turn out to think the same way: a pharmacist's note from May
beats a patient's memory in December.

| | |
|---|---|
| **Live** | [the-missing-page.chatisthisreal.workers.dev](https://the-missing-page.chatisthisreal.workers.dev/#/ruth), no login |
| **Film** | [Three and a half minutes on YouTube](https://youtu.be/U5OjyPiac9w) |
| **Challenge** | ContextCon: Remember Everything, theme 6, medical record management |
| **Built with** | [Meko](https://mekodata.ai) for memory, knowledge, artifacts, traces and self-learning; [YugabyteDB](https://www.yugabyte.com) for the archive; TypeScript on Node 24 |
| **Measured on** | 300 appeals lost since 2024 that a document could have answered, with a memory that stops at the end of 2023 |
| **Result** | the kind of document the reviewer missed is among the first three answers in 205 of them with the memory, and in 161 with the same model alone (p < 0.0001) |

## For judges

| Criterion | Where to look |
|---|---|
| Use of Meko | [How it uses Meko](#how-it-uses-meko): agents hand each other nothing except through Meko. [`recall`](src/agents/learn.ts#L67-L99) is the self-learning loop, [`Access`](src/meko/client.ts#L240-L298) the datapacks each agent may open. The calls, step by step, in [docs/MEKO.md](docs/MEKO.md) |
| Impact and usefulness | Your own denial, live: paste it, photograph it or open the PDF, and get the document to ask for |
| Technical execution | [`decide`](src/agents/decide.ts#L72-L95) (code has the last word), [`RANK`](src/db/ledger.ts#L38-L69) and [`FIT`](src/db/ledger.ts#L72-L81) (SQL on YugabyteDB), [`learnWeights`](src/core/train.ts#L94-L197) (what past appeals teach), [`checkSentence`](src/core/letter.ts#L87-L115) (the check on every sentence), [tests](#tests), [CI](.github/workflows/tests.yml) |
| Innovation | Patients who never meet teach each other's agents, confirm each other's lessons, and nothing about them travels: [`readLessons`](src/agents/lessons.ts#L24-L36), [`findLeaks`](src/core/lesson.ts#L44-L64) |
| Presentation | This page, [docs/EVALUATION.md](docs/EVALUATION.md), and a decision trace behind every step on the site |

## See it work

![Ruth's file as seven small pages. The seventh is a yellow hole: treatments already tried, and how they failed.](docs/ruth.png)

**Ruth, 61, was refused Repatha after a heart attack.** Her plan only says that its criteria are not met. Her file proves the heart attack, the stent and the cholesterol, and says nothing about the cheaper
drugs reviewers expect to see first. In 31 of the 70 lost Repatha appeals that was the hole, and 8 reviewers named the same drug: ezetimibe. Her agent asks the clinic for that record, the clinic's own agent
finds it in a pharmacy's fill history, and the letter quotes it.

![The agent asks the clinic, and the yellow hole becomes a pharmacy record.](docs/ruth.gif)

| Lost: decision MN22-37104 | Won: decision MN21-35304 |
|---|---|
| The records "do not document that this patient has undergone an adequate trial of treatment with ezetimibe" | "He had attempted combination therapy with atorvastatin/ezetimibe at highest doses, but his LDL level did not reach goal." |

**Daniel, 34, has another illness, another plan and another clinic.** Ruth agreed to share one lesson, which names nobody: a pharmacy's fill history can prove what was tried. The agent of Daniel's clinic reads it
before it searches, asks its own chart for the pharmacy's record first, and finds the page. His case then confirms her lesson, so the memory holds one lesson with two patients behind it.

**Then your own denial, live.** Paste the letter, photograph it, or open the PDF, and watch the Librarian and the Examiner work on Meko. When the plan's letter says what is missing, that comes first. Three example
letters are one click away, and so are Ruth's and Daniel's files.

![A denied MRI: the message to send, and the hole in the file.](docs/check.png)

**The memory learns in front of you.** Under "How the memory learns", pick a treatment nobody has asked about. The search misses, the Librarian writes the card, and Meko replays the same search.

![A search that misses, a card written from its decisions, and the same search replayed.](docs/learn.gif)

## How it works

![Six agents, the Meko datapacks each one may open, and the archive in YugabyteDB.](docs/architecture.png)

1. **Reader** goes through each page. A fact is kept only when the page contains the quoted words, and it is saved in Meko as a private memory of this patient. So is anything the denial letter itself asks for.
2. **Librarian** asks the shared memory how appeals for this treatment were decided, in the words of the letter. The memory holds one card per treatment, a page that sums up its decisions with the reviewers' own
   words. If the card doesn't come back, the Librarian writes it from the archive and has Meko replay the same search.
3. **Examiner** reads the facts and the card back from Meko and names the documents this file lacks. Plain code has the last word. It puts the plan's own request first. Then it counts in SQL what the lost
   files for this treatment lacked, fits that count to this patient with weights learned from past appeals, and gives the Examiner's reading a say in the order.
4. **Clinic** receives one request and the lessons of earlier patients, and knows nothing else about the case. It searches its own chart until it sees a page that proves the point, and sends that page.
5. **Writer** reads the pages back and drafts the letter. Each sentence has to quote its source. Plain code refuses it when the quote or a number isn't there, or when it presents another patient's appeal as this
   patient's own. A second reader, who sees only the sentence and its source, then refuses what the source doesn't say.
6. **Learner** turns the case into one lesson, or confirms one that is already there. Any name, date or number is refused by rule. The lesson stays private until the patient says yes.

## How it uses Meko

| Part of Meko | What it does here |
|---|---|
| Datapacks | `Appeal decisions` is shared. Each patient and each clinic has its own. A case can reach three: the shared one, its patient's and that patient's clinic's. Each agent has [a fixed list](src/agents/run-log.ts), and a refused attempt is recorded |
| Memory | The facts of a file, each with its quote and page. The Reader writes them and the Examiner works from what comes back |
| Knowledge base | One card per treatment, written from its decisions, every count followed by real decision numbers. Also each clinic's charts |
| Context search and its grades | Searches in the patient's words. Meko grades the match, and the agent checks whose card it is |
| Self-learning | `selflearning_query_log` finds the search that missed and `selflearning_verify` replays it. Of 36 common treatments, 2 had a card when the first patient asked. After the Librarian's work, 35 came back at once for a second patient who asked in other words |
| Collective Memory | Lessons, promoted when a patient says yes, and confirmed by later patients. Visitors of the site can leave one too |
| Conversations and decision traces | One turn per agent step with its plan, its reason, its sources, its tokens and the SQL it ran. The site reads each trace back from Meko and shows it |
| Artifacts | Every page of the file, stored exactly and read back by its hash when the letter is written, and the finished packet |

Meko finds by meaning. **YugabyteDB** answers what needs an exact count: 42,749 decisions and 193,685 findings, a median of 123 ms per question on one node of a desktop PC. The public site asks
the same SQL on YugabyteDB AMP, Yugabyte's serverless Postgres, and shows each statement. The SQL, its values and its
row count go into the decision trace of the agent that asked. [docs/MEKO.md](docs/MEKO.md) has the details.

## Evidence

The test takes appeals that were lost although a document could have answered the reviewer, hides the reviewer's reasons, and asks which of 21 kinds of document was missing. A Meko datapack holds the memory as it stood at the end of
2023, and each question uses the reviewer's own words for the treatment and the condition.

| 300 appeals lost since 2024 | Right first | In the first three |
|---|---|---|
| **The agents with the shared memory** | **45.7%** | **68.3%** |
| The same model alone, deepseek-v4.1-flash | 36.3% | 53.7% |
| Counting the archive, no model | 42.3% | 63.3% |
| Always the three most common gaps | 19.3% | 54.0% |

The archive and the Examiner do different jobs. The archive knows that a refused MRI most often lacks the simpler care tried first, and that Botox refused for migraine lacks the earlier medicines, while Botox
refused for stiff muscles lacks the therapy. The Examiner says which medicine, which test, and why it matters for this patient.

It improves as it reads. With only the decisions up to 2003, the archive puts the right kind of document among the first three in 45% of the appeals, and with everything up to 2023, in 68%. A second reader from another model
family labelled 200 decisions without seeing ours; scored against that reader's answers, the figures hold.

`npm run evaluate` gives these numbers again without a key. The method, the learning round and what lessons change are in [docs/EVALUATION.md](docs/EVALUATION.md).

**What is real:** the decisions, their numbers and every quote come from the state's public record, and the Meko traces and YugabyteDB timings were recorded while the agents ran.

## Run it

With Docker, no key needed:

```sh
git clone https://github.com/Marc-Dvci/the-missing-page && cd the-missing-page
docker compose up site
```

Or with Node 24:

```sh
npm ci
npm run build
npm start
```

Then open http://127.0.0.1:8080. Both patients, the archive, the test and the check by treatment work at once.

**With keys**, copy `.env.example` to `.env`. A model key switches on reading, deciding and letters. A Meko key switches on the live memory. With the database
running, live answers count in SQL as well, and the page shows the statements. To run the agents yourself:

```sh
docker compose up -d --wait db                    # one YugabyteDB node
node pipeline/load.ts                             # 42,749 decisions, about 16 seconds
node --env-file=.env pipeline/setup.ts            # creates the datapacks in your Meko account
node --env-file=.env pipeline/run.ts ruth         # six agents, one case, under a minute; asks before sharing the lesson
node --env-file=.env pipeline/run.ts daniel       # starts with Ruth's lesson
```

## Tests

`npm test` runs 284 tests in a few seconds, with no key and no network. They cover 99% of the lines and 86% of the branches. Meko is replaced by a small working memory, so the agents still have to hand over through it. The SQL runs on real Postgres inside the
tests, and again on YugabyteDB in CI, where 1,120 questions on 160 treatments have to get the same answer as the browser's own counting. `npm run e2e` drives every screen in a real browser at five window sizes,
with the axe accessibility rules.

| What the page says | Code | Test |
|---|---|---|
| Agents know a file only through what Meko gives back | [`run.ts`](src/agents/run.ts), [`facts.ts`](src/agents/facts.ts) | [`run.test.ts`](tests/run.test.ts), [`memory.test.ts`](tests/memory.test.ts) |
| What the plan's own letter asks for comes first | [`decide.ts`](src/agents/decide.ts) | [`run.test.ts`](tests/run.test.ts), [`server.test.ts`](tests/server.test.ts) |
| A sentence that doesn't quote its source is refused | [`letter.ts`](src/core/letter.ts) | [`letter.test.ts`](tests/letter.test.ts) |
| A lesson never names anyone | [`lesson.ts`](src/core/lesson.ts) | [`lesson.test.ts`](tests/lesson.test.ts), [`run.test.ts`](tests/run.test.ts) |
| The clinic cannot open the patient's file | [`client.ts`](src/meko/client.ts) | [`meko.test.ts`](tests/meko.test.ts), [`run.test.ts`](tests/run.test.ts) |
| A search that misses teaches the memory, and the same search is replayed | [`learn.ts`](src/agents/learn.ts) | [`run.test.ts`](tests/run.test.ts), [`server.test.ts`](tests/server.test.ts) |
| Meko hears a visitor's treatment and condition, and nothing else of the file | [`app.ts`](src/server/app.ts) | [`server.test.ts`](tests/server.test.ts) |

## Layout

| Folder | What is in it |
|---|---|
| `src/core` | The counting, the learned weights, the cards, the letter check and the privacy rule. No network |
| `src/db` | The archive in SQL |
| `src/meko` | The Meko client, the access lists and the budget |
| `src/agents` | The six agents, the learning loop and the traces |
| `src/server`, `worker` | The API, on Node or on Cloudflare |
| `web` | The site |
| `pipeline` | Reading the decisions, loading the database, running and measuring |
| `data` | The evidence read from every decision, the patients' files, the charts of the lesson test, recorded answers |

Decisions: [Independent Medical Review determinations](https://data.ca.gov/dataset/independent-medical-review-imr-determinations-trend), California Department of Managed Health Care, CC BY.
Code: [MIT](LICENSE).

[^1]: KFF, [Claims Denials and Appeals in ACA Marketplace Plans in 2024](https://www.kff.org/affordable-care-act/claims-denials-and-appeals-in-aca-marketplace-plans-in-2024/), on HealthCare.gov insurers.
