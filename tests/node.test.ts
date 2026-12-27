/** The server for one computer. It has to survive any address a stranger types. */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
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
