/** Runs the site on a computer: `node src/server/node.ts`. Keys are optional; without them the page still works. */
import { createReadStream, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import type { TopicSummary } from '../core/card.ts';
import { type PackedArchive, packIndex, unpackArchive, unpackIndex } from '../core/store.ts';
import type { Weights } from '../core/weigh.ts';
import { pooled } from '../db/open.ts';
import { Budget, Meko } from '../meko/client.ts';
import { type Counter, createApp, type Limit, liveLimits, spendAll } from './app.ts';
import { fileFor } from './files.ts';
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
  '.gz': 'application/gzip',
  '.woff2': 'font/woff2',
};

export function memoryCounter(): Counter {
  const totals = new Map<string, number>();
  const add = ({ name }: Limit): number => {
    const total = (totals.get(name) ?? 0) + 1;
    totals.set(name, total);
    return total;
  };
  return { spend: (limits) => spendAll(limits, add) };
}

const { MODEL_API_KEY, MEKO_API_KEY, MEKO_DECISIONS, DATABASE_URL, PORT = '8080', HOST = '127.0.0.1' } = process.env;
const archive = unpackArchive(JSON.parse(readFileSync(join(ROOT, 'data/archive.json'), 'utf8')) as PackedArchive);
const index = unpackIndex(packIndex(archive));
const weights = JSON.parse(readFileSync(join(ROOT, 'data/weights.json'), 'utf8')) as Weights;
const app = createApp({
  index: async () => index,
  archive: async () => archive,
  weights: async () => weights,
  topic: async (id) => JSON.parse(readFileSync(join(ROOT, `data/topics/${id}.json`), 'utf8')) as TopicSummary,
  counter: memoryCounter(),
  ...(DATABASE_URL ? { database: pooled(DATABASE_URL) } : {}),
  ...(MODEL_API_KEY ? { models: modelsFrom(process.env) } : {}),
  ...(MEKO_API_KEY && MEKO_DECISIONS
    ? {
        meko: {
          client: new Meko({ apiKey: MEKO_API_KEY, budget: new Budget(liveLimits) }),
          decisions: MEKO_DECISIONS,
          secret: MEKO_API_KEY,
        },
      }
    : {}),
});

async function serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const path = (request.url ?? '/').split('?')[0];
  if (path.startsWith('/api/')) {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const answer = await app.request(path, {
      method: request.method ?? 'GET',
      headers: {
        'content-type': request.headers['content-type'] ?? 'text/plain',
        'cf-connecting-ip': request.socket.remoteAddress ?? 'local',
      },
      ...(chunks.length > 0 ? { body: Buffer.concat(chunks) } : {}),
    });
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    // The live run is sent line by line, as it happens.
    for await (const part of answer.body ?? []) response.write(part);
    response.end();
    return;
  }
  const file = fileFor(path, ROOT);
  response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
}

createServer((request, response) => {
  serve(request, response).catch(() => {
    if (!response.headersSent) response.writeHead(500);
    response.end();
  });
}).listen(Number(PORT), HOST, () => console.log(`The Missing Page is open on http://${HOST}:${PORT}`));
