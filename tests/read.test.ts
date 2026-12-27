import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv, readDecisions } from '../pipeline/read.ts';

describe('parseCsv', () => {
  it('reads quotes, commas and line breaks inside a field', () => {
    expect(parseCsv('a,b\r\n"x, ""y""","line\nbreak"\n')).toEqual([
      ['a', 'b'],
      ['x, "y"', 'line\nbreak'],
    ]);
  });

  it('reads a last line without a line break', () => {
    expect(parseCsv('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('readDecisions', () => {
  const header =
    'ReferenceID,ReportYear,DiagnosisCategory,DiagnosisSubCategory,TreatmentCategory,TreatmentSubCategory,Determination,Type,AgeRange,PatientGender,IMRType,DaysToReview,DaysToAdopt,Findings';
  const row = (id: string, result: string) =>
    `${id},2024,Cardiac,High Cholesterol,Pharmacy,Cardiac Rx,${result} Decision of Health Plan,Medical Necessity,51 to 64,Female,Standard,30,1,"Text, here"`;
  const file = (body: string) => {
    const path = join(mkdtempSync(join(tmpdir(), 'imr-')), 'imr.csv');
    writeFileSync(path, body);
    return path;
  };

  it('turns the state’s wording into won and lost, and keeps repeated ids apart', () => {
    const rows = readDecisions(file([header, row('MN24-1', 'Overturned'), row('MN24-1', 'Upheld')].join('\n')));
    expect(rows.map(({ key, outcome }) => [key, outcome])).toEqual([
      ['MN24-1', 'won'],
      ['MN24-1#2', 'lost'],
    ]);
  });

  it('says which column is missing when the file changes', () => {
    expect(() => readDecisions(file('ReferenceID\nMN24-1'))).toThrow(/ReportYear is missing/);
  });
});
