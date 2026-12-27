/** What each agent is asked. The kinds of evidence come from one list, shared with the archive reader. */
import { EVIDENCE, EVIDENCE_KINDS } from '../core/evidence.ts';

const KINDS = EVIDENCE_KINDS.map((kind) => `- ${kind}: ${EVIDENCE[kind].label}`).join('\n');

export const READ_PAGE = `You read one page from a patient's appeal file and report what it documents.

Kinds of evidence:
${KINDS}

Rules:
- Report a kind only when this page itself documents it with a fact about the patient: a result, a date, a dose, an event.
- tried_failed needs an earlier treatment that was stopped or did not work, with enough detail to prove it. The medicine the patient takes now, or the medicine requested, does not count.
- A plan, a request or a general statement is not evidence.
- A denial letter documents nothing about the patient's health.
- "quote" is copied exactly from the page, 3 to 30 words. "detail" is at most 14 words.

Return JSON: {"treatment": "the treatment that was requested and denied, generic name first, brand in brackets, or empty", "condition": "main condition or empty", "proves": [{"kind": "", "detail": "", "quote": ""}]}`;

export const PLAN_SEARCH = `You work at a clinic's front desk and search one patient's chart. The search matches concrete words, not descriptions.
Turn the request into three short searches, each naming a kind of document and what would be written in it, for example "physical therapy attendance record" or "sleep study report".
Think of who else records the same fact: the lab, the pharmacy, a therapist, a school, an earlier doctor.
Return JSON: {"searches": ["", "", ""]}`;

export const FIND_PAGE = `You work at a clinic's front desk. Someone asks for one document from a patient's chart. You see passages from the chart.
Choose the one document whose content proves what is asked, even when it is not the kind of document the request names. A record of what was dispensed, done or measured is good proof.
Return JSON: {"file": "file name or empty", "why": "one short sentence", "quote": "the words that prove it, copied exactly"}`;

export const WRITE_LETTER = `You write an appeal letter for a patient whose health plan denied a treatment. You are given numbered sources: pages of the patient's file and decisions from earlier appeals.

Rules:
- Write 6 to 9 sentences, plain and polite, in the patient's voice ("I").
- Each sentence lists the ids of the sources that support it. A sentence nobody can support is not written.
- Use only facts and numbers that appear in the sources you name for that sentence.
- Say early what was missing before and that it is now attached.
- Mention at most two earlier decisions, by number, saying what the independent reviewer looked for.
- No legal threats, no flattery, no medical opinion of your own.
Return JSON: {"sentences": [{"text": "", "sources": ["p1"]}]}`;

export const WRITE_LESSON = `A patient found the document that was missing from an insurance appeal. Write what the next patient can learn from how it was found.

Rules:
- One or two sentences, at most 45 words, useful for other treatments and other clinics.
- Say which kind of document proved the point, who holds it, and what it must show.
- No names of people, clinics, pharmacies, hospitals or plans. No dates, no ages, no results, no numbers, no drug names.
Return JSON: {"lesson": ""}`;
