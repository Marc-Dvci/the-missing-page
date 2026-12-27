/**
 * Creates the project and its datapacks, and files each clinic's own charts. Safe to run again: what exists is kept.
 *
 *   node --env-file=.env pipeline/setup.ts
 */
import { AgentTools } from '../src/agents/recorder.ts';
import { chartPage } from '../src/agents/run.ts';
import { Access } from '../src/meko/client.ts';
import { readCase } from './cases.ts';
import { onlyPack, openMeko, type Pack, readState, saveState } from './meko.ts';

const PACKS: Record<Pack, { name: string; folder: string; description: string }> = {
  decisions: {
    name: 'Appeal decisions',
    folder: 'shared',
    description: 'What reviewers found, and found missing, in health insurance appeals. Lessons shared by patients.',
  },
  ruth: { name: 'Patient file: Ruth', folder: 'patients', description: 'Private file of one patient.' },
  daniel: { name: 'Patient file: Daniel', folder: 'patients', description: 'Private file of one patient.' },
  harbor: {
    name: 'Clinic charts: Harbor Street Cardiology',
    folder: 'clinic',
    description: 'Charts held by the clinic. Never sees an appeal.',
  },
  lakeside: {
    name: 'Clinic charts: Lakeside Dermatology',
    folder: 'clinic',
    description: 'Charts held by the clinic. Never sees an appeal.',
  },
  charts: {
    name: 'Test: the charts of sixteen patients',
    folder: 'clinic',
    description: 'Used to measure what lessons from earlier patients change.',
  },
  past: {
    name: 'Test: decisions up to 2023',
    folder: 'shared',
    description: 'The memory as it stood at the end of 2023. Used to test it on later appeals.',
  },
};

const meko = openMeko();
let { project } = readState();
if (!project) {
  const created = await meko.rest<{ project_id?: string; id?: string }>('POST', '/projects', {
    project_name: 'The Missing Page',
    description: 'Finds the one document a health insurance appeal is missing.',
    theme_key: 'custom',
    folders: ['shared', 'patients', 'clinic'],
  });
  const id = String(created.project_id ?? created.id);
  const detail = await meko.rest<{ folders?: { folder_id: string; folder_name: string }[] }>('GET', `/projects/${id}`);
  project = {
    id,
    folders: Object.fromEntries((detail.folders ?? []).map((folder) => [folder.folder_name, folder.folder_id])),
  };
  saveState({ project });
}
for (const [key, { name, folder, description }] of Object.entries(PACKS) as [Pack, (typeof PACKS)[Pack]][]) {
  const { packs } = readState();
  if (packs[key]) continue;
  const created = await meko.rest<{ datapack_id: string }>('POST', '/datapacks', {
    name,
    description,
    folder_id: project.folders[folder],
  });
  saveState({ packs: { ...packs, [key]: created.datapack_id } });
}

for (const [clinic, patient] of [
  ['harbor', 'ruth'],
  ['lakeside', 'daniel'],
] as const) {
  const access = new Access('clinic', ['clinic'], meko, onlyPack('clinic', clinic));
  const tools = new AgentTools(access, '', []);
  await Promise.all(
    readCase(patient).clinicPages.map((page) => tools.file('clinic', `${page.id}.md`, chartPage(page))),
  );
}
console.log(readState().packs);
