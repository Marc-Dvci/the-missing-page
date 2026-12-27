/**
 * Writes the charts of sixteen patients for the experiment on lessons, one page of proof among fourteen in each, and
 * checks that no other page proves the point.
 *
 *   node --env-file=.env pipeline/charts.ts            writes data/charts/charts.json
 *   node --env-file=.env pipeline/charts.ts --file     files every page in the test datapack
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { chartPage } from '../src/agents/run.ts';
import { EVIDENCE, type EvidenceKind } from '../src/core/evidence.ts';
import { chatJson, usage } from '../src/llm/client.ts';
import { fileAll } from './filing.ts';
import { openMeko, packId } from './meko.ts';

export interface ChartPatient {
  id: string;
  person: string;
  age: number;
  request: string;
  kind: EvidenceKind;
  clinic: string;
  document: string;
  proof: { title: string; facts: string };
}

export interface FiledPage {
  id: string;
  title: string;
  text: string;
}

export const CHARTS = 'data/charts/charts.json';
export const patients: ChartPatient[] = JSON.parse(readFileSync('data/charts/patients.json', 'utf8'));
const MODEL = 'deepseek-v4.1-flash-1214';
const OTHERS = [
  'Visit note',
  'Earlier visit note',
  'Referral letter',
  'Phone message',
  'New patient form',
  'Medication list',
  'Laboratory report',
  'Billing sheet',
  'Prior authorization form',
  'Consent form',
  'Appointment history',
  'Letter to another doctor',
  'Specialist consultation',
];

const WRITE = `You write pages of one patient's chart at a clinic, as they would be typed in real life: letterhead, date, a few short lines, abbreviations here and there. 50 to 110 words a page.
You get the patient, the request, one page that proves a point with its facts, and the titles of the other pages.
Every other page may talk about the illness, the request and the point in general words ("several treatments tried", "has done exercises", "affects daily life", "symptoms significant"), and most should. None of them gives the facts that would prove it: no dates, doses, durations, results, scores or concrete examples about that point.
Every clinic, school and pharmacy is in California, and every page is in English. Fill in every name, date and number of the letterhead yourself. Never leave a placeholder in brackets.
Return JSON: {"pages": [{"title": "", "text": ""}]}, the page of proof first, then the others in the order given.`;

const PROVES = `You read one page of a patient's chart. Does this page alone prove the point to a strict reviewer, with concrete facts (names with dates or durations and results, a dated form with its total, or concrete daily activities)? A form counts for the illness this clinic treats, also when it doesn't name it. General words prove nothing.
Return JSON: {"proves": true or false}`;

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-');

async function write(patient: ChartPatient): Promise<FiledPage[]> {
  for (let round = 0; round < 8; round += 1) {
    const { pages } = await chatJson<{ pages: { title: string; text: string }[] }>({
      model: MODEL,
      system: WRITE,
      user: `Patient: ${patient.person}, ${patient.age}, seen at ${patient.clinic}. Request: ${patient.request}.\nThe point: ${EVIDENCE[patient.kind].label}.\nPage of proof: ${patient.proof.title}: ${patient.proof.facts}.\nOther pages: ${OTHERS.join('; ')}.`,
      maxTokens: 6000,
      accept: (value) => (value as { pages?: unknown[] } | null)?.pages?.length === OTHERS.length + 1,
    });
    if (pages.some((page) => /\[[a-z' ]+\]/i.test(page.text))) continue;
    const named = pages.map((page, index) => {
      const title = index === 0 ? patient.proof.title : OTHERS[index - 1];
      return { id: `${patient.id}-${slug(title)}`, title: `${title}, ${patient.person}`, text: page.text.trim() };
    });
    const proving = await Promise.all(
      named.map(({ text }) =>
        chatJson<{ proves: boolean }>({
          model: MODEL,
          system: PROVES,
          user: `The chart of ${patient.person} at ${patient.clinic}, for a request for ${patient.request}.\nThe point: ${patient.document}.\n\nPage:\n${text}`,
          maxTokens: 40,
        }),
      ),
    );
    if (proving.every(({ proves }, index) => proves === (index === 0))) return named;
    console.log(
      `${patient.id}: ${proving.flatMap(({ proves }, index) => (proves ? [named[index].id] : [])).join(', ')} prove it; again`,
    );
  }
  throw new Error(`no clean chart for ${patient.id}`);
}

if (import.meta.main) {
  const charts: Record<string, FiledPage[]> = existsSync(CHARTS) ? JSON.parse(readFileSync(CHARTS, 'utf8')) : {};
  if (process.argv.includes('--file')) {
    const pages = Object.values(charts).flat();
    await fileAll(
      openMeko(),
      packId('charts'),
      pages.map((page) => ({ name: `${page.id}.md`, content: chartPage(page) })),
    );
  } else {
    await Promise.all(
      patients
        .filter(({ id }) => !charts[id])
        .map(async (patient) => {
          charts[patient.id] = await write(patient);
          writeFileSync(CHARTS, `${JSON.stringify(charts, null, 1)}\n`);
        }),
    );
    console.log(`${Object.values(charts).flat().length} pages`, usage);
  }
}
