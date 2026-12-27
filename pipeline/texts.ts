/**
 * Writes the full text of every decision the site can quote, in small compressed files. Needs the state's CSV in `raw/`.
 *
 *   node pipeline/texts.ts
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import type { CaseRun } from '../src/agents/run-log.ts';
import type { TopicSummary } from '../src/core/card.ts';
import { SHARDS, shardOf } from '../src/core/shards.ts';
import { cleanFindings } from '../src/core/text.ts';
import { readDecisions } from './read.ts';

const DATA = 'web/public/data';
const files = (folder: string) =>
  readdirSync(`${DATA}/${folder}`).map((name) => readFileSync(`${DATA}/${folder}/${name}`, 'utf8'));
const quoted = new Set<string>();
for (const file of files('topics')) {
  const { kinds, guidelines } = JSON.parse(file) as TopicSummary;
  for (const item of [...guidelines, ...kinds.flatMap((kind) => [...kind.gaps, ...kind.wins])]) quoted.add(item.id);
}
for (const file of files('runs')) {
  const { gap } = JSON.parse(file) as CaseRun;
  for (const item of [...gap.lostLikeThis, ...gap.wonLikeThis]) quoted.add(item.id);
}
const shards: Record<string, string>[] = Array.from({ length: SHARDS }, () => ({}));
for (const { id, findings } of readDecisions('raw/imr.csv')) {
  if (quoted.has(id)) shards[Number(shardOf(id))][id] ??= cleanFindings(findings);
}
rmSync(`${DATA}/decisions`, { recursive: true, force: true });
mkdirSync(`${DATA}/decisions`, { recursive: true });
let size = 0;
shards.forEach((texts, index) => {
  const packed = gzipSync(JSON.stringify(texts), { level: 9 });
  size += packed.length;
  writeFileSync(`${DATA}/decisions/${String(index).padStart(3, '0')}.json.gz`, packed);
});
const count = shards.reduce((sum, texts) => sum + Object.keys(texts).length, 0);
console.log(`${count} of ${quoted.size} quoted decisions, ${(size / 1e6).toFixed(1)} MB in ${SHARDS} files`);
