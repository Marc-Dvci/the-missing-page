/** The run page's summary: tests, coverage and the evaluation, as tables. */
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
const show = (value) => `${(100 * value).toFixed(1)}%`;
const coverage = read('coverage/coverage-summary.json');
const { memory, habit, modelAlone, testFrom, archiveUntil } = read('web/public/data/evaluation.json');
if (coverage) {
  const { lines, branches, functions } = coverage.total;
  console.log(
    `### Coverage\n\n| Lines | Branches | Functions |\n|---|---|---|\n| ${lines.pct}% | ${branches.pct}% | ${functions.pct}% |\n`,
  );
}
console.log(`### Naming the missing page\n
Appeals lost since ${testFrom}, with a memory that stops at the end of ${archiveUntil}.\n
| | Appeals | Right first | In the first three |\n|---|---|---|---|
| Shared memory | ${memory.cases} | ${show(memory.first)} | ${show(memory.firstThree)} |
| ${modelAlone.model}, no shared memory | ${modelAlone.cases} | ${show(modelAlone.first)} | ${show(modelAlone.firstThree)} |
| Always the most common gap | ${habit.cases} | ${show(habit.first)} | ${show(habit.firstThree)} |`);
