/**
 * Empties datapacks, so a run can start from a memory that knows nothing. Lessons that were promoted stay: trying
 * things out is done with `run.ts --private`.
 *
 *   node --env-file=.env pipeline/reset.ts ruth daniel        shows what would go
 *   ... --yes                                                 empties them
 */
import { MAY_OPEN } from '../src/agents/run-log.ts';
import { openMeko, type Pack, packId } from './meko.ts';

const meko = openMeko();
const sure = process.argv.includes('--yes');
for (const name of process.argv.slice(2).filter((word) => !word.startsWith('--')) as Pack[]) {
  const id = packId(name);
  const documents: { id: string }[] = [];
  for (let page = 1, more = true; more; page += 1) {
    const list = await meko.rest<{ items: { id: string }[]; has_more: boolean }>(
      'GET',
      `/datapacks/${id}/knowledge-bases/documents?page=${page}&page_size=200`,
    );
    documents.push(...list.items);
    more = list.has_more;
  }
  const { conversations = [] } = (await meko.tool('conversation_list', { datapack_id: id, limit: 100 })) as {
    conversations?: { id: string; agent_id: string }[];
  };
  console.log(name, `${documents.length} documents, ${conversations.length} conversations`);
  if (!sure) continue;
  for (let at = 0; at < documents.length; at += 10)
    await Promise.all(
      documents
        .slice(at, at + 10)
        .map((document) => meko.rest('DELETE', `/datapacks/${id}/knowledge-bases/documents/${document.id}`)),
    );
  const { id: conversation } = await meko.tool('conversation_create', {
    datapack_id: id,
    agent_id: 'reset',
    title: 'Reset',
  });
  const base = { datapack_id: id, conversation_id: conversation };
  await Promise.all(Object.keys(MAY_OPEN).map((agent) => meko.tool('memory_delete_all', { ...base, agent_id: agent })));
  await Promise.all(
    [...conversations, { id: String(conversation), agent_id: 'reset' }].map((item) =>
      meko
        .tool('conversation_delete', { datapack_id: id, conversation_id: item.id, agent_id: item.agent_id })
        .catch((error) => console.log(`  ${item.agent_id}: ${error.message}`)),
    ),
  );
}
