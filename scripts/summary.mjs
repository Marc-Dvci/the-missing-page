/** The run page's summary: tests, coverage and the evaluation, as tables. */
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
const show = (value) => `${(100 * value).toFixed(1)}%`;
const coverage = read('coverage/coverage-summary.json');
const { withMemory, alone, counting, habit, model, testFrom, archiveUntil } = read('web/public/data/evaluation.json');
if (coverage) {
  const { lines, branches, functions } = coverage.total;
  console.log(
    `### Coverage\n\n| Lines | Branches | Functions |\n|---|---|---|\n| ${lines.pct}% | ${branches.pct}% | ${functions.pct}% |\n`,
  );
}
const row = (name, { cases, first, firstThree }) => `| ${name} | ${cases} | ${show(first)} | ${show(firstThree)} |`;
console.log(`### Naming the missing document\n
Appeals lost since ${testFrom} that a document could have answered, with a memory that stops at the end of ${archiveUntil}.\n
| | Appeals | Right first | In the first three |\n|---|---|---|---|
${row(`${model} with the shared memory`, withMemory)}
${row(`${model} alone`, alone)}
${row('Counting the archive', counting)}
${row('Always the most common gap', habit)}`);
