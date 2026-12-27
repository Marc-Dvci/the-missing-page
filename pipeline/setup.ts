/** Creates the project, its folders and the four datapacks. Safe to run again: what exists is kept. */
import type { PackName } from '../src/meko/client.ts';
import { openMeko, readState, saveState } from './meko.ts';

const PACKS: Record<PackName, { name: string; folder: string; description: string }> = {
  decisions: {
    name: 'Appeal decisions',
    folder: 'shared',
    description: 'What reviewers found, and found missing, in health insurance appeals. Lessons shared by patients.',
  },
  patient: { name: 'Patient file: Ruth', folder: 'patients', description: 'Private file of one patient.' },
  'next-patient': { name: 'Patient file: Daniel', folder: 'patients', description: 'Private file of one patient.' },
  clinic: { name: 'Clinic charts', folder: 'clinic', description: 'Charts held by the clinic. Never sees an appeal.' },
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
  console.log('project', JSON.stringify(detail).slice(0, 700));
  project = {
    id,
    folders: Object.fromEntries((detail.folders ?? []).map((folder) => [folder.folder_name, folder.folder_id])),
  };
  saveState({ project });
}
for (const [key, { name, folder, description }] of Object.entries(PACKS) as [PackName, (typeof PACKS)[PackName]][]) {
  const { packs } = readState();
  if (packs[key]) continue;
  const created = await meko.rest<{ datapack_id: string }>('POST', '/datapacks', {
    name,
    description,
    folder_id: project.folders[folder],
  });
  saveState({ packs: { ...packs, [key]: created.datapack_id } });
}
console.log(readState());
