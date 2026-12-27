/** The server for one computer. It has to survive any address a stranger types. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { connecting, pooled } from '../src/db/open.ts';
import { fileFor } from '../src/server/files.ts';

const root = join(mkdtempSync(join(tmpdir(), 'page-')), 'dist');
mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(join(root, 'index.html'), 'the page');
writeFileSync(join(root, 'data', 'a b.json'), '{}');
writeFileSync(join(root, '..', 'secret.txt'), 'no');

describe('fileFor', () => {
  it('finds a file, also when its name is encoded', () => {
    expect(fileFor('/data/a%20b.json', root)).toBe(join(root, 'data', 'a b.json'));
  });

  it.each(['/', '/nothing.js', '/data', '/%E0%A4%A', '/../secret.txt', '/..%2Fsecret.txt', '/%00'])(
    'answers %s with the page itself',
    (path) => expect(fileFor(path, root)).toBe(join(root, 'index.html')),
  );
});

describe('a database that is not there', () => {
  // Port 1 refuses at once, as a stopped database does. The live run then counts in the archive file.
  const NOWHERE = 'postgresql://nobody@127.0.0.1:1/nothing';

  it('fails at once when a worker opens it for one visitor', async () => {
    await expect(connecting(NOWHERE)()).rejects.toThrow();
  });

  it('fails at the first question on a server that stays up, and stays usable', async () => {
    const { query, close } = await pooled(NOWHERE)();
    await expect(query('SELECT 1', [])).rejects.toThrow();
    await expect(query('SELECT 1', [])).rejects.toThrow();
    await expect(close()).resolves.toBeUndefined();
  });
});
