<h1 align="center">The Missing Page</h1>

<p align="center"><b>Finds the one document your health insurance appeal is missing, by comparing your file with 42,749 real appeal decisions.</b></p>

<p align="center">
  <a href="https://github.com/Marc-Dvci/the-missing-page/actions/workflows/tests.yml"><img src="https://github.com/Marc-Dvci/the-missing-page/actions/workflows/tests.yml/badge.svg" alt="tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-blue" alt="MIT licence"></a>
  <img src="https://img.shields.io/badge/node-24-3c873a" alt="Node 24">
</p>

<p align="center"><a href="#see-it-work">See it work</a> · <a href="#how-it-works">How it works</a> · <a href="#how-it-uses-meko">Meko</a> · <a href="#evidence">Evidence</a> · <a href="#run-it">Run it</a></p>

![Ruth's file as seven small pages. The seventh is a yellow hole: treatments already tried, and how they failed.](docs/ruth.png)

A denial letter says that the criteria were not met. It rarely says what was missing. In California, a patient can take that denial to an independent doctor, and the state
publishes every decision. I read all of them. Patients lost 20,304 appeals, and in 8,088 of the lost ones the reviewer named something the file did not show. Often the
proof existed all along, in a pharmacy's records or a therapist's drawer.

Tools that write appeal letters already exist. A better letter doesn't help when the proof isn't attached, and fewer than one denied claim in a hundred is appealed at
all[^1], so the few people who try should know what the reviewer will look for.

The Missing Page reads the denial and the file, counts what similar files lacked when they lost, and tells the patient which page to ask for and whom to ask. Once the page is
in, it writes the appeal, with a source beside every sentence.

In audits in the financial sector, a note written on the day counts for more than anything remembered later. Reviewers of medical files turn out to think the same way: a pharmacist's note from May
beats a patient's memory in December.

| | |
|---|---|
| **Challenge** | ContextCon: Remember Everything, theme 6, medical record management |
| **Built with** | [Meko](https://mekodata.ai) for memory, knowledge, traces and self-learning; [YugabyteDB](https://www.yugabyte.com) for the archive; TypeScript on Node 24 |
| **Measured on** | 650 lost appeals from 2024 on, with a memory that stops at the end of 2023 |
| **Result** | the page the reviewer asked for is its first answer in 37% of the cases and among its first three in 63%; always naming the most common gaps gives 27% and 53% |

## For judges

| Criterion | Where to look |
|---|---|
| Use of Meko | [How it uses Meko](#how-it-uses-meko), the calls and results in [docs/MEKO.md](docs/MEKO.md), the learning loop in [`learn.ts`](src/agents/learn.ts) |
| Impact and usefulness | Your own denial: paste it, photograph it or open the PDF, and get the page to ask for in a few seconds |
| Technical execution | [`ledger.ts`](src/db/ledger.ts) (SQL on YugabyteDB), [`letter.ts`](src/core/letter.ts) (the check on every sentence), [tests](#tests), [CI](.github/workflows/tests.yml) |
| Innovation | Patients who never meet teach each other's agents, and nothing about them travels: [`lesson.ts`](src/core/lesson.ts) |
| Presentation | This page, [docs/EVALUATION.md](docs/EVALUATION.md), and a decision trace behind every step on the site |

## See it work

**Ruth, 61, was refused Repatha after a heart attack.** Her file proves the heart attack, the stent and the cholesterol. It never says that she had already tried the cheaper drug
beside her statin. In 31 of the 70 lost Repatha appeals, that is what the file didn't show. Her agent asks the clinic for one page, the clinic's own agent finds a pharmacy record
in its chart, and the letter quotes it.

![The agent asks the clinic, and the yellow hole becomes a pharmacy record.](docs/ruth.gif)

| Lost: decision MN19-30486 | Won: decision MN21-35304 |
|---|---|
| "This patient's records do not document an adequate trial of multi-drug therapy with maximal statin and ezetimibe" | "He had attempted combination therapy with atorvastatin/ezetimibe at highest doses, but his LDL level did not reach goal." |

**Daniel, 34, has another illness, another plan and another clinic.** Ruth agreed to share one lesson, which names nobody: ask for the pharmacy's fill history. Daniel's agent adds
that lesson to its request, so the first search in his dermatologist's chart goes straight to the right kind of document.

**Then your own denial.** Paste the letter, photograph it, or open the PDF. Three example letters are one click away.

![A denied MRI: the message to send to the therapist, and the hole in the file.](docs/check.png)

**The memory learns in front of you.** Ask about a treatment nobody has asked about yet, and watch it write the missing card and pass the same search.

![A search graded mid, a card written from 67 decisions, and the same search graded high.](docs/learn.gif)

## How it works

![Six agents, the Meko datapacks each one may open, and the archive in YugabyteDB.](docs/architecture.png)

1. **Reader** goes through each page and notes what it proves. A fact is kept only when the page contains the quoted words.
2. **Librarian** asks the shared memory how appeals for this treatment were decided. The memory holds one card per treatment, a page that sums up its decisions in the reviewers' own words. If
   the card isn't there, the Librarian writes it from the archive and has Meko replay the same search.
3. **Examiner** counts, in SQL, what was missing from the files that lost. It also finds the two decisions closest to this file: one lost without the page, one won with it.
4. **Clinic** receives one request and knows nothing else about the case. It searches its own chart and returns one page.
5. **Writer** drafts the letter. Each sentence names its source, and plain code refuses it when the source doesn't exist, when a number isn't in that source, or when it presents another
   patient's appeal as this patient's own.
6. **Learner** turns the case into one lesson. Names, dates and numbers are refused by rule. The lesson stays private until the patient says yes.

Fixed rules choose the missing page. A language model reads pages, plans searches and writes sentences; it has no say in the ranking, so the same file always gets the same answer and
every count opens to the decisions behind it.

## How it uses Meko

| Part of Meko | What it does here |
|---|---|
| Datapacks | `Appeal decisions` is shared. Each patient has a private one, and so does the clinic. Each agent has [a fixed list](src/agents/run-log.ts) of the datapacks it may open, and a refused attempt is recorded |
| Knowledge base | One card per treatment, written from its decisions, every count followed by a real decision number. Also the pages of each file |
| Context search and its grades | Meko grades every match "low", "mid" or "high". Below "high", or on the wrong card, the Librarian teaches the memory something new |
| Self-learning | `selflearning_query_log` finds the weak search and `selflearning_verify` replays it. 2 of 40 treatments were found at the first search, 40 of 40 after the card was written, and 40 of 40 when the same questions came again |
| Memory and promotion | Facts about a patient stay private. When the patient says yes, a lesson is promoted to the Collective Memory of `Appeal decisions`, which every examiner reads |
| Conversations and decision traces | One turn per agent step with its plan, its reason, its sources, its tokens and the SQL it ran. The site reads each trace back from Meko and shows it |
| Artifacts | The finished appeal packet, stored with its content hash |

Meko finds by meaning. **YugabyteDB** answers what needs an exact count: 42,749 decisions and 193,685 findings, a median of 85 ms per question on one node. The SQL, its values and its
row count go into the decision trace of the agent that asked. [docs/MEKO.md](docs/MEKO.md) has the details.

## Evidence

The test takes appeals that were lost, hides the reviewer's reasons, and asks what was missing from the file. The memory holds only decisions from before.

| Appeals lost since 2024 | Appeals | Right first | In the first three |
|---|---|---|---|
| **The shared memory** | 650 | **37.4%** | **63.2%** |
| The shared memory, on 400 of them | 400 | 37.3% | 64.8% |
| qwen4-max without it, on the same 400 | 400 | 34.3% | 58.0% |
| Always the most common gap | 650 | 26.9% | 53.1% |

It improves as it reads. With only the decisions up to 2003, the right page is among the first three answers in 49% of the cases, and with everything up to 2023, in 63%.

A card also spares the agents a lot of reading. The 40 cards of the learning round come to 111,426 characters and the 14,779 decisions behind them to 29,871,769, so an agent reads less than half a percent
of the text and still gets counts over all of it.

`npm run evaluate` gives these numbers again without a key. The method, the learning curve and the experiment on Ruth's lesson are in [docs/EVALUATION.md](docs/EVALUATION.md).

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

**With keys**, copy `.env.example` to `.env`. A model key switches on reading and letters. A Meko key switches on the live memory. To run the agents yourself:

```sh
docker compose up -d --wait db                    # one YugabyteDB node
node pipeline/load.ts                             # 42,749 decisions, about 16 seconds
node --env-file=.env pipeline/setup.ts            # creates the four datapacks in your Meko account
node --env-file=.env pipeline/run.ts ruth         # six agents, one case; asks before sharing the lesson
node --env-file=.env pipeline/run.ts daniel       # starts with Ruth's lesson
```

## Tests

`npm test` runs 180 tests in a few seconds, with no key and no network. The SQL runs on real Postgres inside the tests, and again on YugabyteDB in CI, where 320 questions on 160 treatments have
to get the same answer as the browser's own counting. `npm run e2e` drives every screen in a real browser at five window sizes, with the axe accessibility rules.

| What the page says | Code | Test |
|---|---|---|
| The same file always gets the same page | [`gap.ts`](src/core/gap.ts), [`ledger.ts`](src/db/ledger.ts) | [`gap.test.ts`](tests/gap.test.ts), [`ledger.test.ts`](tests/ledger.test.ts) |
| A sentence without its source is refused | [`letter.ts`](src/core/letter.ts) | [`letter.test.ts`](tests/letter.test.ts) |
| A lesson never names anyone | [`lesson.ts`](src/core/lesson.ts) | [`lesson.test.ts`](tests/lesson.test.ts), [`run.test.ts`](tests/run.test.ts) |
| The clinic cannot open the patient's file | [`client.ts`](src/meko/client.ts) | [`meko.test.ts`](tests/meko.test.ts), [`run.test.ts`](tests/run.test.ts) |
| A weak search teaches the memory, and the same search is replayed | [`learn.ts`](src/agents/learn.ts) | [`run.test.ts`](tests/run.test.ts), [`server.test.ts`](tests/server.test.ts) |
| The site stores nothing a visitor adds | [`app.ts`](src/server/app.ts) | [`server.test.ts`](tests/server.test.ts) |

## Layout

| Folder | What is in it |
|---|---|
| `src/core` | The counting, the cards, the letter check and the privacy rule. No network |
| `src/db` | The archive in SQL |
| `src/meko` | The Meko client, the access lists and the budget |
| `src/agents` | The six agents, the learning loop and the traces |
| `src/server`, `worker` | The API, on Node or on Cloudflare |
| `web` | The site |
| `pipeline` | Reading the decisions, loading the database, running and measuring |
| `data` | The evidence read from every decision, the patients' files, recorded model answers |

Decisions: [Independent Medical Review determinations](https://data.ca.gov/dataset/independent-medical-review-imr-determinations-trend), California Department of Managed Health Care, CC BY.
Code: [MIT](LICENSE).

[^1]: KFF, [Claims Denials and Appeals in ACA Marketplace Plans in 2024](https://www.kff.org/affordable-care-act/claims-denials-and-appeals-in-aca-marketplace-plans-in-2024/), on HealthCare.gov insurers.
