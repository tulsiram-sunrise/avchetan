/**
 * Files stay at about 300 lines or less (docs/conventions/code-style.md, R36). A new source file
 * fails over 300 lines; a file that was larger when the check came in is listed in
 * tooling/size-baseline.json at its size and may only shrink; declarative files are named
 * exceptions there, each with its reason. Rust is counted without its `#[cfg(test)]` block; test
 * files, generated code and migrations aren't counted. Run from avchetan-code/: `pnpm size:check`,
 * or `pnpm size:check --update` to lower the listed sizes after a split (it never raises one).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const MAX_LINES = 300;

const workspace = resolve(import.meta.dirname, '..', '..');
const baselinePath = resolve(workspace, 'tooling', 'size-baseline.json');

type Baseline = {
  /** Files larger than the limit when the check came in: path → the most lines they may have. */
  shrinkOnly: Record<string, number>;
  /** Declarative files (schemas, registries, barrels, seed data): path → why they may be long. */
  exceptions: Record<string, string>;
};

/** Source files the rule covers, tracked or new, as paths relative to avchetan-code/. */
export function isCounted(path: string): boolean {
  if (!/\.(ts|tsx|rs)$/.test(path)) return false;
  if (/\.(test|live)\.tsx?$/.test(path) || /\.d\.ts$/.test(path)) return false;
  return !/(^|\/)(node_modules|dist|target|gen|migrations)\/|\.generated\.ts$/.test(path);
}

/** Lines in a file; a Rust file stops at its test module. */
export function countLines(path: string, text: string): number {
  const cut = path.endsWith('.rs') ? text.indexOf('#[cfg(test)]') : -1;
  const body = cut >= 0 ? text.slice(0, cut) : text;
  const lines = body.split('\n');
  return body.endsWith('\n') ? lines.length - 1 : lines.length;
}

export type SizeProblem = { path: string; message: string };

/** What breaks the rule, given each file's size and the baseline. */
export function sizeProblems(
  sizes: ReadonlyMap<string, number>,
  baseline: Baseline,
): SizeProblem[] {
  const problems: SizeProblem[] = [];
  for (const [path, lines] of sizes) {
    if (path in baseline.exceptions) continue;
    const allowed = baseline.shrinkOnly[path];
    if (allowed === undefined) {
      if (lines > MAX_LINES) {
        problems.push({ path, message: `${lines} lines, over ${MAX_LINES}: split it by subject` });
      }
    } else if (lines > allowed) {
      problems.push({
        path,
        message: `${lines} lines, more than its listed ${allowed}: listed files may only shrink`,
      });
    }
  }
  for (const path of [...Object.keys(baseline.shrinkOnly), ...Object.keys(baseline.exceptions)]) {
    if (!sizes.has(path)) {
      problems.push({
        path,
        message: 'listed in tooling/size-baseline.json but gone: take it off',
      });
    }
  }
  return problems;
}

/** The baseline with every listed size lowered to today's, and files now within the limit dropped. */
export function lowered(sizes: ReadonlyMap<string, number>, baseline: Baseline): Baseline {
  const shrinkOnly: Record<string, number> = {};
  for (const [path, allowed] of Object.entries(baseline.shrinkOnly)) {
    const lines = sizes.get(path);
    if (lines === undefined || lines <= MAX_LINES) continue;
    shrinkOnly[path] = Math.min(allowed, lines);
  }
  return { ...baseline, shrinkOnly };
}

function main(): void {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: workspace,
    encoding: 'utf8',
  });
  const sizes = new Map<string, number>();
  // A file deleted but not yet staged is still listed: it has no size.
  const present = (path: string) => existsSync(resolve(workspace, path));
  for (const path of listed.split('\n').filter(isCounted).filter(present)) {
    const text = readFileSync(resolve(workspace, path), 'utf8');
    sizes.set(path, countLines(path, text));
  }
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as Baseline;

  if (process.argv.includes('--update')) {
    writeFileSync(baselinePath, `${JSON.stringify(lowered(sizes, baseline), null, 2)}\n`);
    process.stdout.write("size baseline lowered to today's sizes\n");
    return;
  }
  const problems = sizeProblems(sizes, baseline);
  for (const { path, message } of problems) process.stderr.write(`${path}: ${message}\n`);
  if (problems.length > 0) process.exit(1);
  const listedCount = Object.keys(baseline.shrinkOnly).length;
  process.stdout.write(
    `file sizes ok: ${sizes.size} files, ${listedCount} still over ${MAX_LINES} and shrinking\n`,
  );
}

if (import.meta.main) main();
