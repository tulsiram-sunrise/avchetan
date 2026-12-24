/**
 * Functions stay simple enough to read (docs/conventions/code-style.md, R37): Biome's
 * `noExcessiveCognitiveComplexity` scores each function, and a score over 15 fails in a new file
 * or a new function. Files that had such functions when the check came in are listed in
 * tooling/complexity-baseline.json with their scores, highest first; a listed file may not gain
 * one, and none may score higher than the listed score in the same place. Test files aren't
 * counted (the same files as size:check). Run from avchetan-code/: `pnpm complexity:check`, or
 * `pnpm complexity:check --update` to lower the list after simplifying (it never raises it).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isCounted } from './check-size.ts';

export const MAX_COMPLEXITY = 15;

const workspace = resolve(import.meta.dirname, '..', '..');
const baselinePath = resolve(workspace, 'tooling', 'complexity-baseline.json');
const RULE = 'lint/complexity/noExcessiveCognitiveComplexity';

/** Path → the scores over the limit of its functions, highest first. */
export type Scores = Record<string, number[]>;

type Diagnostic = { category?: string; message?: string; location?: { path?: string } };

/** The scores over the limit in Biome's JSON report, by file. */
export function scoresOf(report: { diagnostics?: Diagnostic[] }): Scores {
  const scores: Scores = {};
  for (const diagnostic of report.diagnostics ?? []) {
    const score = /complexity of (\d+)/.exec(diagnostic.message ?? '')?.[1];
    const path = diagnostic.location?.path?.replaceAll('\\', '/');
    if (diagnostic.category !== RULE || !score || !path || !isCounted(path)) continue;
    scores[path] = [...(scores[path] ?? []), Number(score)];
  }
  for (const list of Object.values(scores)) list.sort((a, b) => b - a);
  return scores;
}

export type ComplexityProblem = { path: string; message: string };

/** What breaks the rule: a new file over the limit, or a listed file gaining or raising a score. */
export function complexityProblems(scores: Scores, baseline: Scores): ComplexityProblem[] {
  const problems: ComplexityProblem[] = [];
  for (const [path, list] of Object.entries(scores)) {
    const allowed = baseline[path];
    if (!allowed) {
      problems.push({
        path,
        message: `scores ${list.join(', ')}, over ${MAX_COMPLEXITY}: split those functions into smaller ones`,
      });
    } else if (list.length > allowed.length || list.some((score, i) => score > (allowed[i] ?? 0))) {
      problems.push({
        path,
        message: `scores ${list.join(', ')}, more than the listed ${allowed.join(', ')}: listed files may only get simpler`,
      });
    }
  }
  return problems;
}

/** The baseline lowered to today's scores; files now within the limit drop off. */
export function lowered(scores: Scores, baseline: Scores): Scores {
  const next: Scores = {};
  for (const [path, allowed] of Object.entries(baseline)) {
    const list = scores[path];
    if (!list) continue;
    next[path] = list.map((score, i) => Math.min(score, allowed[i] ?? score));
  }
  return next;
}

function main(): void {
  const biome = resolve(workspace, 'node_modules', '@biomejs', 'biome', 'bin', 'biome');
  const args = [
    'lint',
    `--only=${RULE.slice('lint/'.length)}`,
    '--reporter=json',
    '--max-diagnostics=none',
    '.',
  ];
  // Biome exits 0 here: the rule isn't turned on in biome.json, so its findings are only reported.
  const output = execFileSync(process.execPath, [biome, ...args], {
    cwd: workspace,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const scores = scoresOf(JSON.parse(output));
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as Scores;

  if (process.argv.includes('--update')) {
    writeFileSync(baselinePath, `${JSON.stringify(lowered(scores, baseline), null, 2)}\n`);
    process.stdout.write("complexity baseline lowered to today's scores\n");
    return;
  }
  const problems = complexityProblems(scores, baseline);
  for (const { path, message } of problems) process.stderr.write(`${path}: ${message}\n`);
  if (problems.length > 0) process.exit(1);
  const count = Object.values(baseline).flat().length;
  process.stdout.write(
    `complexity ok: ${count} listed functions over ${MAX_COMPLEXITY}, getting simpler\n`,
  );
}

if (import.meta.main) main();
