/** Empties this project's four datapacks, so a run can start from a memory that knows nothing. Lessons that were
 * promoted stay: Meko keeps them for good, so trying things out is done with `run.ts --private`.
 *
 *   node --env-file=.env pipeline/reset.ts --yes
 */
import { MAY_OPEN } from '../src/agents/run-log.ts';
import type { PackName } from '../src/meko/client.ts';
import { openMeko, packIds } from './meko.ts';

const meko = openMeko();
const sure = process.argv.includes('--yes');
for (const [name, id] of Object.entries(packIds()) as [PackName, string][]) {
  const { items: documents } = await meko.rest<{ items: { id: string }[] }>(
    'GET',
    `/datapacks/${id}/knowledge-bases/documents`,
  );
  const { conversations = [] } = (await meko.tool('conversation_list', { datapack_id: id, limit: 100 })) as {
    conversations?: { id: string; agent_id: string }[];
  };
  console.log(name, `${documents.length} documents, ${conversations.length} conversations`);
  if (!sure) continue;
  await Promise.all(
    documents.map((document) => meko.rest('DELETE', `/datapacks/${id}/knowledge-bases/documents/${document.id}`)),
  );
  const { id: conversation } = await meko.tool('conversation_create', {
    datapack_id: id,
    agent_id: 'reset',
    title: 'Reset',
  });
  const base = { datapack_id: id, conversation_id: conversation };
  const agents = Object.entries(MAY_OPEN).flatMap(([agent, packs]) => (packs.includes(name) ? [agent] : []));
  await Promise.all(agents.map((agent) => meko.tool('memory_delete_all', { ...base, agent_id: agent })));
  await Promise.all(
    [...conversations, { id: String(conversation), agent_id: 'reset' }].map((item) =>
      meko
        .tool('conversation_delete', { datapack_id: id, conversation_id: item.id, agent_id: item.agent_id })
        .catch((error) => console.log(`  ${item.agent_id}: ${error.message}`)),
    ),
  );
}
