/**
 * Every relative link and image in the README and the docs leads to a file, every anchor to a heading, and every link to
 * lines of code to the thing it names. `--lines` writes the line numbers again after the code has moved.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const pages = [
  'README.md',
  ...readdirSync('docs')
    .filter((name) => name.endsWith('.md'))
    .map((name) => `docs/${name}`),
];
const anchors = (path) =>
  new Set(
    [...readFileSync(path, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, title]) =>
      title
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .trim()
        .replace(/\s/g, '-'),
    ),
  );
/** Where a function, class or constant starts, and the line that closes it. */
const linesOf = (path, name) => {
  const lines = readFileSync(path, 'utf8').split('\n');
  const first = lines.findIndex((line) =>
    new RegExp(`^(export )?(async )?(function|class|const) ${name}\\b`).test(line),
  );
  const last = lines.findIndex((line, index) => index > first && /^(\};?|\S.*`;)$/.test(line));
  return first < 0 ? '' : `#L${first + 1}-L${last + 1}`;
};
const CODE = /\[`(\w+)`\]\(([^)\s#]+)(#L\d+-L\d+)\)/g;
const broken = [];
let checked = 0;
for (const page of pages) {
  if (process.argv.includes('--lines')) {
    const now = (_, name, path) => `[\`${name}\`](${path}${linesOf(join(dirname(page), path), name)})`;
    writeFileSync(page, readFileSync(page, 'utf8').replace(CODE, now));
  }
  for (const [link, name, path, lines] of readFileSync(page, 'utf8').matchAll(CODE))
    if (linesOf(join(dirname(page), path), name) !== lines) broken.push(`${page}: ${link}`);
  const text = readFileSync(page, 'utf8').replace(/```[\s\S]*?```/g, '');
  const targets = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/(?:src|href)="([^"]+)"/g)].map(
    (match) => match[1],
  );
  for (const target of targets) {
    if (/^(https?:|mailto:)/.test(target)) continue;
    checked += 1;
    const [path, anchor] = target.split('#');
    const file = path ? join(dirname(page), path) : page;
    if (!existsSync(file)) broken.push(`${page}: ${target}`);
    else if (anchor && file.endsWith('.md') && !anchors(file).has(anchor)) broken.push(`${page}: ${target}`);
  }
}
console.log(`${checked} local links in ${pages.length} pages, ${broken.length} broken`);
if (broken.length > 0) throw new Error(broken.join('\n'));
