/**
 * The kinds of evidence an independent reviewer looks for in a patient's file.
 *
 * Every decision in the archive is read against this one list, so "present in the cases that won" and
 * "missing in the cases that lost" can be counted. `ask` is what a patient can request, in their own words.
 */

export const EVIDENCE = {
  tried_failed: {
    label: 'Treatments already tried, and how they failed',
    ask: 'a note listing each treatment tried, the dates, and why it was stopped',
    from: 'the prescribing doctor',
  },
  cannot_take: {
    label: 'Why the usual treatment is unsafe for this patient',
    ask: 'a note naming the usual treatment and the reason this patient cannot take it',
    from: 'the prescribing doctor',
  },
  baseline: {
    label: 'The starting point, before treatment began',
    ask: 'the first measurement on file from before treatment began, with its date',
    from: 'the clinic’s records desk',
  },
  benefit: {
    label: 'Proof that the treatment is working',
    ask: 'a before-and-after comparison since treatment began',
    from: 'the prescribing doctor',
  },
  severity: {
    label: 'How severe it is, as a number',
    ask: 'the most recent score or measurement of severity, with its date',
    from: 'the treating doctor',
  },
  diagnosis: {
    label: 'Proof of the diagnosis',
    ask: 'the report that confirmed the diagnosis',
    from: 'the specialist who made the diagnosis',
  },
  imaging: {
    label: 'The imaging report',
    ask: 'the written report of any X-ray or scan already done, not only the images',
    from: 'the radiology department',
  },
  lab: {
    label: 'The lab or genetic result',
    ask: 'the lab report with the value, the date and the reference range',
    from: 'the lab or the ordering doctor',
  },
  conservative: {
    label: 'Simpler care tried first, with dates',
    ask: 'the therapy, exercise or program records, with start and end dates',
    from: 'the therapist or program that provided it',
  },
  lower_level: {
    label: 'Why a less intensive setting is not enough',
    ask: 'a statement of what outpatient care was tried and why it failed or was unsafe',
    from: 'the outpatient therapist or program',
  },
  safety: {
    label: 'The danger without it',
    ask: 'a note describing the risk of harm, with recent incidents and dates',
    from: 'the treating doctor',
  },
  function: {
    label: 'What the patient can no longer do',
    ask: 'a description of the daily activities affected',
    from: 'the treating doctor or therapist',
  },
  comorbidity: {
    label: 'Other conditions that make it worse',
    ask: 'a list of related diagnoses, each with its date',
    from: 'the primary care doctor',
  },
  history: {
    label: 'Personal or family history',
    ask: 'the personal and family history relevant to this request',
    from: 'the ordering doctor',
  },
  visit_notes: {
    label: 'Recent visit notes',
    ask: 'the notes of the last visits, including the examination',
    from: 'the clinic’s records desk',
  },
  specialist: {
    label: 'A specialist’s opinion',
    ask: 'the specialist’s consultation letter',
    from: 'the specialist',
  },
  plan: {
    label: 'A treatment plan with goals',
    ask: 'a plan stating the goal, how progress is measured and how long it will last',
    from: 'the treating doctor or program',
  },
  dose: {
    label: 'Why this dose or quantity',
    ask: 'the reason for this dose, number of sessions or quantity',
    from: 'the prescribing doctor',
  },
  alternatives: {
    label: 'Why the plan’s alternative will not do',
    ask: 'a sentence on why the alternative the plan offers is not suitable',
    from: 'the prescribing doctor',
  },
  guideline: {
    label: 'The medical guideline that supports it',
    ask: 'the name of the guideline and the paragraph that applies',
    from: 'the prescribing doctor',
  },
  indication: {
    label: 'The approved use, age or dose',
    ask: 'a note on whether this use is approved, or why it is justified when it is not',
    from: 'the prescribing doctor',
  },
  studies: {
    label: 'Published studies for this use',
    ask: 'one or two published studies on this treatment for this condition',
    from: 'the specialist',
  },
  emergency: {
    label: 'Why it could not wait',
    ask: 'the symptoms and time of arrival, from the emergency record',
    from: 'the hospital’s records desk',
  },
  network: {
    label: 'Why it had to be this provider',
    ask: 'proof that no provider in the plan’s network could do it in time',
    from: 'the plan’s member services, in writing',
  },
} as const;

export type EvidenceKind = keyof typeof EVIDENCE;

/** Kinds that are about medicine in general, not about this patient's file. The app supplies these itself. */
export const MEDICINE_KINDS: readonly EvidenceKind[] = ['guideline', 'indication', 'studies'];

export const EVIDENCE_KINDS = Object.keys(EVIDENCE) as EvidenceKind[];

export function isEvidenceKind(value: unknown): value is EvidenceKind {
  return typeof value === 'string' && Object.hasOwn(EVIDENCE, value);
}

/**
 * Why an item counted against the patient.
 * - `undocumented`: the file does not show it. A page can fix this.
 * - `not_met`: the file shows the rule is not satisfied. A page cannot fix this.
 * - `not_proven`: medicine itself has too little evidence for this use.
 */
export const GAP_REASONS = ['undocumented', 'not_met', 'not_proven'] as const;
export type GapReason = (typeof GAP_REASONS)[number];

/**
 * What could have answered a reviewer who said the file does not show something.
 * - `document`: a record the patient may already have, or a statement the doctor can write.
 * - `step`: something has to happen first, such as a treatment that was never tried.
 * - `none`: the patient, as the reviewer describes them, does not have what was asked for.
 */
export const FIXES = ['document', 'step', 'none'] as const;
export type Fix = (typeof FIXES)[number];

export type Outcome = 'won' | 'lost';

export interface Finding {
  kind: EvidenceKind;
  /** A few words on what exactly was shown or missing. */
  detail: string;
  /** The reviewer's own words, checked to exist in the decision. */
  quote: string;
}

export interface Gap extends Finding {
  reason: GapReason;
  /** For `undocumented`: the page that would have answered the reviewer. */
  page?: string;
  /** For `undocumented`: what could have answered the reviewer. Read for appeals lost since 2021. */
  fix?: Fix;
}

/** One real appeal decision, read into evidence. */
export interface Decision {
  /** Unique. A few decisions share a published number. */
  key: string;
  /** The number the state publishes. */
  id: string;
  year: number;
  outcome: Outcome;
  group: string;
  treatment: string;
  condition: string;
  present: Finding[];
  missing: Gap[];
}
