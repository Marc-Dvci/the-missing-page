/** Runs the site on a computer: `node src/server/node.ts`. Keys are optional; without them the page still works. */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import type { TopicSummary } from '../core/card.ts';
import { type PackedArchive, unpackArchive } from '../core/store.ts';
import { Budget, Meko } from '../meko/client.ts';
import { ALLOWANCE, type Counter, createApp } from './app.ts';
import { modelsFrom } from './model.ts';

const ROOT = resolve('dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

export function memoryCounter(): Counter {
  const totals = new Map<string, number>();
  return {
    add: async (name) => {
      totals.set(name, (totals.get(name) ?? 0) + 1);
      return totals.get(name) ?? 0;
    },
  };
}

const { MODEL_API_KEY, MEKO_API_KEY, MEKO_DECISIONS, PORT = '8080', HOST = '127.0.0.1' } = process.env;
const archive = unpackArchive(JSON.parse(readFileSync(join(ROOT, 'data/archive.json'), 'utf8')) as PackedArchive);
const limits = {
  turns: 0,
  memoryAdds: 0,
  contextSearches: ALLOWANCE.ask.ever + 3 * ALLOWANCE.learn.ever,
  memorySearches: 0,
  knowledgeSearches: 0,
};
const app = createApp({
  archive: async () => archive,
  topic: async (id) => JSON.parse(readFileSync(join(ROOT, `data/topics/${id}.json`), 'utf8')) as TopicSummary,
  counter: memoryCounter(),
  ...(MODEL_API_KEY ? modelsFrom(process.env) : {}),
  ...(MEKO_API_KEY && MEKO_DECISIONS
    ? { meko: { client: new Meko({ apiKey: MEKO_API_KEY, budget: new Budget(limits) }), decisions: MEKO_DECISIONS } }
    : {}),
});

createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? HOST}`);
  if (url.pathname.startsWith('/api/')) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const answer = await app.request(url.pathname, {
      method: request.method ?? 'GET',
      headers: { 'content-type': request.headers['content-type'] ?? 'text/plain' },
      ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
    });
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
    return;
  }
  const wanted = join(ROOT, normalize(decodeURIComponent(url.pathname)));
  const file =
    wanted.startsWith(ROOT) && existsSync(wanted) && statSync(wanted).isFile() ? wanted : join(ROOT, 'index.html');
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
}).listen(Number(PORT), HOST, () => console.log(`The Missing Page is open on http://${HOST}:${PORT}`));
