/** Files many documents at once without asking Meko about each: a few uploads at a time, then one list for them all. */
import type { Meko } from '../src/meko/client.ts';

export async function fileAll(
  meko: Meko,
  pack: string,
  documents: readonly { name: string; content: string }[],
): Promise<void> {
  const there = await meko.documents(pack);
  const waiting = documents.filter(({ name }) => !there.has(name));
  console.log(`${waiting.length} of ${documents.length} documents to file`);
  let sent = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let item = waiting.shift(); item; item = waiting.shift()) {
        await meko.uploadKnowledge(pack, item.name, item.content);
        sent += 1;
        if (sent % 50 === 0) console.log(`${sent} sent`);
      }
    }),
  );
  for (;;) {
    const now = await meko.documents(pack);
    const ready = documents.filter(({ name }) => now.get(name)).length;
    if (ready === documents.length) break;
    console.log(`${ready} of ${documents.length} ready`);
    await meko.wait(6000);
  }
}
