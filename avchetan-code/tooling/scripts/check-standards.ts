/**
 * The rules in CLAUDE.md and docs/conventions/ that a search can check and Biome can't (R37; the
 * list of every rule and what checks it is docs/conventions/checks.md). Each finds its pattern in
 * the source files size:check counts (tests aren't checked); a deliberate exception is listed in
 * EXCEPTIONS with its reason, and an exception that no longer matches fails too, so the list stays
 * true. Run from avchetan-code/ as `pnpm standards:check` (part of `pnpm check`).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isCounted } from './check-size.ts';

const workspace = resolve(import.meta.dirname, '..', '..');

export type Rule =
  | 'wall-clock'
  | 'vendor-ai'
  | 'model-id'
  | 'barrel'
  | 'log-content'
  | 'danger-button';

/** What each rule asks, shown with its problems. */
const FIX: Record<Rule, string> = {
  'wall-clock': 'take the time from clock.now() (docs/conventions/time-and-ids.md), not new Date()',
  'vendor-ai': 'only packages/core imports the AI SDK and its providers (CLAUDE.md rule 6)',
  'model-id': 'model names live in packages/core/src/models/presets.json and settings (rule 6)',
  barrel: 'import by path inside a package; index.ts only for package.json exports (code-style.md)',
  'log-content':
    'log IDs, counts and durations, never content or error.message (errors-and-logging.md)',
  'danger-button':
    'use the shared danger button, which has its bin and its question (ui.md#buttons)',
};

/** Deliberate exceptions: rule and path → why. */
export const EXCEPTIONS: ReadonlyArray<{ rule: Rule; path: string; reason: string }> = [
  {
    rule: 'wall-clock',
    path: 'packages/shared/src/logger.ts',
    reason: "a log record's time is the wall clock's, and the clock module logs through it",
  },
  {
    rule: 'wall-clock',
    path: 'packages/shared/src/format.ts',
    reason: 'display only: the year shown with a due date when the caller passes no today',
  },
  {
    rule: 'barrel',
    path: 'packages/core/src/routines/index.ts',
    reason: 'the routines folder’s public names, re-exported only by the package root',
  },
  {
    rule: 'barrel',
    path: 'packages/core/src/screen-time/index.ts',
    reason: 'the screen-time folder’s public names, re-exported only by the package root',
  },
  {
    rule: 'danger-button',
    path: 'apps/desktop/src/main-window/buttons.tsx',
    reason: 'the shared button itself (PC)',
  },
  {
    rule: 'danger-button',
    path: 'apps/mobile/src/ui/parts.tsx',
    reason: 'the shared button itself (phone)',
  },
  {
    rule: 'danger-button',
    path: 'apps/desktop/src/database-locked.tsx',
    reason: 'the last step of Start fresh, before the app and its theme are running',
  },
];

/** AI SDK packages: the `ai` package and its providers. */
const VENDOR_AI = /\bfrom\s+['"](ai|ai\/[\w-]+|@ai-sdk\/[\w-]+|ollama-ai-provider[\w-]*)['"]/;
/** A string that starts like a hosted or local model's name. */
const MODEL_ID =
  /['"](gpt-[0-9o]|o[134]-|claude-[a-z0-9]|gemini-[0-9]|llama-?[0-9]|qwen[0-9]|mistral-|mixtral|deepseek-|gemma[0-9]|phi[0-9]|nomic-embed|text-embedding-|whisper-|ggml-)/i;
/** Field names that hold what the user wrote or a secret, and `.message`. */
const CONTENT_FIELD =
  /\b(text|title|content|prompt|response|apiKey|token|password|clipboard|windowTitle|transcript)\b\s*[:,}]|\.message\b/;

export type Problem = { rule: Rule; path: string; line: number; text: string };

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length;

/** Calls `log.info|warn|error(…)`, each with its whole argument list. */
function logCalls(text: string): Array<{ index: number; args: string }> {
  const calls: Array<{ index: number; args: string }> = [];
  for (const match of text.matchAll(/\blog\.(info|warn|error)\(/g)) {
    let end = match.index + match[0].length;
    for (let depth = 1; depth > 0 && end < text.length; end++) {
      if (text[end] === '(') depth++;
      else if (text[end] === ')') depth--;
    }
    calls.push({ index: match.index, args: text.slice(match.index + match[0].length, end - 1) });
  }
  return calls;
}

const isTs = (path: string) => /\.tsx?$/.test(path);
const isTool = (path: string) => /(^|\/)scripts\//.test(path) || path.startsWith('tooling/');
const indexes = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m.index);

/** Where each rule finds a problem in a file: character positions. */
const FINDERS: Record<Rule, (path: string, text: string) => number[]> = {
  'wall-clock': (path, text) =>
    isTs(path) && !isTool(path) ? indexes(text, /new Date\(\s*\)/g) : [],
  'vendor-ai': (path, text) =>
    isTs(path) && !path.startsWith('packages/core/')
      ? indexes(text, new RegExp(VENDOR_AI, 'g'))
      : [],
  'model-id': (_path, text) => indexes(text, new RegExp(MODEL_ID, 'gi')),
  barrel: (path) =>
    /^packages\/[\w-]+\/.+\/index\.ts$/.test(path) &&
    !/^packages\/[\w-]+\/src\/index\.ts$/.test(path)
      ? [0]
      : [],
  'log-content': (path, text) =>
    isTs(path)
      ? logCalls(text)
          // The first argument is the message; the fields come after it.
          .filter(
            (call) =>
              call.args.includes(',') &&
              CONTENT_FIELD.test(call.args.slice(call.args.indexOf(',') + 1)),
          )
          .map((call) => call.index)
      : [],
  // The colour of words on solid red is used for nothing else.
  'danger-button': (path, text) =>
    path.endsWith('.tsx') ? indexes(text, /\btext-on-?danger\b/gi) : [],
};

/** What breaks the rules in one file, before exceptions: one problem per rule and line. */
export function problemsIn(path: string, whole: string): Problem[] {
  // Rust's test module may use anything; it ends the file (as in size:check).
  const cut = path.endsWith('.rs') ? whole.indexOf('#[cfg(test)]') : -1;
  const text = cut >= 0 ? whole.slice(0, cut) : whole;
  const lines = text.split('\n');
  const problems: Problem[] = [];
  // Object.entries widens the keys to string; FINDERS has exactly one entry per Rule.
  for (const [rule, find] of Object.entries(FINDERS) as Array<[Rule, (typeof FINDERS)[Rule]]>) {
    const found = new Set(find(path, text).map((index) => lineOf(text, index)));
    for (const line of found) {
      problems.push({ rule, path, line, text: (lines[line - 1] ?? '').trim() });
    }
  }
  return problems;
}

/** Each package's `exports` targets, as workspace paths: index files there are its public API. */
function exportedFiles(): Set<string> {
  const files = new Set<string>();
  for (const name of ['core', 'db', 'shared', 'sync']) {
    const manifest = JSON.parse(
      readFileSync(resolve(workspace, 'packages', name, 'package.json'), 'utf8'),
    ) as { exports?: Record<string, string> };
    for (const target of Object.values(manifest.exports ?? {})) {
      files.add(`packages/${name}/${target.replace(/^\.\//, '')}`);
    }
  }
  return files;
}

/** Packages other than core that list the AI SDK as a dependency (tests may, as dev). */
function vendorDependencies(): Problem[] {
  const problems: Problem[] = [];
  for (const dir of [
    'apps/desktop',
    'apps/mobile',
    'apps/server',
    'packages/db',
    'packages/shared',
    'packages/sync',
  ]) {
    const path = `${dir}/package.json`;
    const manifest = JSON.parse(readFileSync(resolve(workspace, path), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    for (const dep of Object.keys(manifest.dependencies ?? {})) {
      if (/^(ai|@ai-sdk\/.+|ollama-ai-provider.*)$/.test(dep)) {
        problems.push({ rule: 'vendor-ai', path, line: 1, text: `dependencies: ${dep}` });
      }
    }
  }
  return problems;
}

function main(): void {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: workspace,
    encoding: 'utf8',
  });
  const exported = exportedFiles();
  const found: Problem[] = [...vendorDependencies()];
  for (const path of listed.split('\n').filter(isCounted)) {
    if (!existsSync(resolve(workspace, path))) continue;
    const problems = problemsIn(path, readFileSync(resolve(workspace, path), 'utf8'));
    found.push(...problems.filter((p) => !(p.rule === 'barrel' && exported.has(p.path))));
  }
  const excused = (p: Problem) => EXCEPTIONS.some((e) => e.rule === p.rule && e.path === p.path);
  const problems = found.filter((p) => !excused(p));
  for (const p of problems) {
    process.stderr.write(`${p.path}:${p.line} [${p.rule}] ${p.text}\n  ${FIX[p.rule]}\n`);
  }
  const stale = EXCEPTIONS.filter(
    (e) => !found.some((p) => p.rule === e.rule && p.path === e.path),
  );
  for (const e of stale) {
    process.stderr.write(
      `${e.path} [${e.rule}]: listed in EXCEPTIONS but no longer needed: take it off\n`,
    );
  }
  if (problems.length > 0 || stale.length > 0) process.exit(1);
  process.stdout.write(
    `standards ok: ${Object.keys(FIX).length} rules, ${EXCEPTIONS.length} listed exceptions\n`,
  );
}

if (import.meta.main) main();
