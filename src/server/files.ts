/** Finds the file an address stands for, inside one folder and nowhere else. */
import { existsSync, statSync } from 'node:fs';
import { join, normalize, sep } from 'node:path';

/** Any address that names no file gets the page itself. */
export function fileFor(path: string, root: string): string {
  try {
    const wanted = join(root, normalize(decodeURIComponent(path)));
    if (wanted.startsWith(root + sep) && existsSync(wanted) && statSync(wanted).isFile()) return wanted;
  } catch {
    // An address that cannot be decoded names no file.
  }
  return join(root, 'index.html');
}
