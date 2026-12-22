#!/usr/bin/env node
/**
 * Prints a Vitest json-summary coverage report as a Markdown table, for the
 * GitHub Actions job summary.
 *   node scripts/coverage-summary.mjs <coverage-summary.json> "<title>"
 */
import { existsSync, readFileSync } from 'node:fs';

const [file, title = 'Coverage'] = process.argv.slice(2);
if (!file || !existsSync(file)) {
  console.log(`### ${title}\n\nNo coverage report found (${file}).`);
  process.exit(0);
}
const { total } = JSON.parse(readFileSync(file, 'utf8'));
const row = (k) => `| ${k[0].toUpperCase()}${k.slice(1)} | ${total[k].pct}% | ${total[k].covered} / ${total[k].total} |`;
console.log([`### ${title}`, '', '| Metric | Covered | Count |', '|---|---:|---:|', ...['statements', 'branches', 'functions', 'lines'].map(row), ''].join('\n'));
