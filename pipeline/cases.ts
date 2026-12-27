/** Opens a patient's case from `data/cases`. */
import { readFileSync } from 'node:fs';
import type { CaseFile } from '../src/agents/run.ts';

export function readCase(id: string): CaseFile {
  const folder = `data/cases/${id}`;
  const file = JSON.parse(readFileSync(`${folder}/case.json`, 'utf8'));
  const open = (page: { file: string }) => ({
    ...page,
    id: page.file.replace(/^.*\//, '').replace(/\.md$/, ''),
    text: readFileSync(`${folder}/${page.file}`, 'utf8').trim(),
  });
  return { ...file, pages: file.pages.map(open), clinicPages: file.clinicPages.map(open) };
}
