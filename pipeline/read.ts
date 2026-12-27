/** Reads the public CSV of Independent Medical Review decisions (California DMHC, CC BY). */
import { readFileSync } from 'node:fs';
import type { Outcome } from '../src/core/evidence.ts';

export interface RawDecision {
  /** Unique within the file: a few reference ids appear twice. */
  key: string;
  id: string;
  year: number;
  outcome: Outcome;
  diagnosisGroup: string;
  diagnosisSub: string;
  treatmentGroup: string;
  treatmentSub: string;
  type: string;
  findings: string;
}

/** A small RFC 4180 reader: quoted fields, doubled quotes, line breaks inside quotes. */
export function parseCsv(source: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char !== '"') field += char;
      else if (source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += char;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function readDecisions(path: string): RawDecision[] {
  const [header, ...body] = parseCsv(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  const at = (name: string): number => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`column ${name} is missing from ${path}`);
    return index;
  };
  const columns = {
    id: at('ReferenceID'),
    year: at('ReportYear'),
    diagnosisGroup: at('DiagnosisCategory'),
    diagnosisSub: at('DiagnosisSubCategory'),
    treatmentGroup: at('TreatmentCategory'),
    treatmentSub: at('TreatmentSubCategory'),
    determination: at('Determination'),
    type: at('Type'),
    findings: at('Findings'),
  };
  const seen = new Map<string, number>();
  return body.map((cells) => {
    const id = cells[columns.id];
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return {
      key: count === 0 ? id : `${id}#${count + 1}`,
      id,
      year: Number(cells[columns.year]),
      outcome: cells[columns.determination].startsWith('Overturned') ? 'won' : 'lost',
      diagnosisGroup: cells[columns.diagnosisGroup],
      diagnosisSub: cells[columns.diagnosisSub],
      treatmentGroup: cells[columns.treatmentGroup],
      treatmentSub: cells[columns.treatmentSub],
      type: cells[columns.type],
      findings: cells[columns.findings],
    };
  });
}
