import type { Task } from '@avchetan/db/sqlite';
import type { RecipeStep, TimeZone } from '@avchetan/shared';
import { buildCaptureInput } from '../../capture';
import { normalizeTagPath } from '../../normalize/tags';
import { runWrite } from '../../writes/actions';
import { type CommandPlan, quote, type SharedCommandDeps, syncMessage } from '../handlers';
import { matchOpenTask } from '../match';
import { type OpenDeps, planOpen } from '../open';
import { dueDate } from './days';
import { stepText } from './describe';
import { type ShownList, type ShowStep, showList } from './show';

/** What taught commands need besides the built-in ones' (docs/product/teach-avchetan.md §1). */
export type TaughtDeps = SharedCommandDeps & {
  timeZone: () => TimeZone;
  open: OpenDeps;
  /** Locks the app and says how it went. */
  lockNow: () => Promise<string>;
  /** After an entry was saved: organize it and sync, in the background. */
  captured: () => void;
};

export type StepResult = {
  message?: string;
  list?: ShownList;
  /** Takes the step's change back; safe to run again. */
  undo?: () => Promise<void>;
};

/** A step checked against the device's data, ready to run. */
export type ReadyStep = {
  text: string;
  changes: boolean;
  /** It does something Undo can't take back (a sync, a brief): the preview says so. */
  stays?: boolean;
  run: () => Promise<StepResult>;
};

export type PreparedStep =
  | { kind: 'ready'; step: ReadyStep }
  /** `done` fits several tasks equally: the person picks one. */
  | { kind: 'pick'; tasks: Task[] }
  | { kind: 'error'; code: string; message: string };

const ready = (text: string, changes: boolean, run: ReadyStep['run']): PreparedStep => ({
  kind: 'ready',
  step: { text, changes, run },
});

const staying = (text: string, message: () => Promise<string>): PreparedStep => ({
  kind: 'ready',
  step: { text, changes: false, stays: true, run: async () => ({ message: await message() }) },
});

function logStep(deps: TaughtDeps, text: string): PreparedStep {
  const { store, textSource } = deps.write;
  return ready(stepText({ do: 'log', text }), true, async () => {
    const input = buildCaptureInput(text, { source: textSource, capturedTz: deps.timeZone() });
    const { id } = await store.write((tx) => store.repos.rawLogs.capture(tx, input));
    deps.captured();
    return {
      message: `Logged ${quote(text)}`,
      undo: async () => {
        await runWrite(deps.write, 'log.delete', { id });
      },
    };
  });
}

function addTaskStep(
  deps: TaughtDeps,
  step: Extract<RecipeStep, { do: 'add_task' }>,
): PreparedStep {
  const { title, due } = step;
  return ready(stepText(step), true, async () => {
    const { id } = await runWrite(deps.write, 'task.add', {
      title,
      dueDate: due ? dueDate(due, deps.today()) : null,
    });
    return {
      message: `Added task ${quote(title)}`,
      undo: async () => {
        await runWrite(deps.write, 'task.delete', { id });
      },
    };
  });
}

export function finishTask(deps: TaughtDeps, task: Task): ReadyStep {
  return {
    text: `Done: ${task.title}`,
    changes: true,
    run: async () => {
      await runWrite(deps.write, 'task.setDone', { id: task.id, done: true });
      return {
        message: `Done: ${task.title}`,
        undo: async () => {
          await runWrite(deps.write, 'task.setDone', { id: task.id, done: false });
        },
      };
    },
  };
}

function doneStep(deps: TaughtDeps, words: string, openTasks: readonly Task[]): PreparedStep {
  const match = matchOpenTask(words, openTasks);
  if (match.kind === 'several') return { kind: 'pick', tasks: match.tasks };
  if (match.kind === 'one') return { kind: 'ready', step: finishTask(deps, match.task) };
  return { kind: 'error', code: 'command_no_match', message: `No open task matches “${words}”` };
}

function openStep(deps: TaughtDeps, page: string): PreparedStep {
  const plan: CommandPlan = planOpen(deps.open, page);
  if (plan.kind === 'run') {
    return ready(plan.label, false, async () => ({ message: (await plan.run()).message }));
  }
  // The apps have different Settings pages; the id one app saved says little in the other.
  if (plan.kind === 'error' && page.startsWith('settings:')) {
    const message = `The Settings page it opens isn’t on this ${deps.words.device}`;
    return { kind: 'error', code: 'command_no_match', message };
  }
  const message = plan.kind === 'error' ? plan.message : `Several pages fit “${page}”`;
  return { kind: 'error', code: 'command_no_match', message };
}

const BRIEF_MESSAGES = {
  made: 'Today’s brief is ready',
  empty: 'Today has no entries yet, so no brief',
};

/** The step as it is looked up: a tag typed as `#Health` is `health`. */
export const lookedUp = (step: ShowStep): ShowStep =>
  step.what === 'entries' && step.tag ? { ...step, tag: normalizeTagPath(step.tag) } : step;

/** Checks one step against the open tasks and pages; writes nothing. */
export function prepareStep(
  deps: TaughtDeps,
  step: RecipeStep,
  openTasks: readonly Task[],
): PreparedStep {
  switch (step.do) {
    case 'log':
      return logStep(deps, step.text);
    case 'add_task':
      return addTaskStep(deps, step);
    case 'done':
      return doneStep(deps, step.words, openTasks);
    case 'show': {
      const shown = lookedUp(step);
      return ready(stepText(shown), false, async () => ({
        list: await showList(shown, {
          store: deps.write.store,
          today: deps.today(),
          timeZone: deps.timeZone(),
        }),
      }));
    }
    case 'find':
      return ready(stepText(step), false, async () => {
        await deps.openSearch(step.words);
        return { message: 'Opened Search' };
      });
    case 'open':
      return openStep(deps, step.page);
    case 'brief':
      return staying(
        stepText(step),
        async () => BRIEF_MESSAGES[await deps.makeBrief(deps.today())],
      );
    case 'sync':
      return staying(stepText(step), async () => syncMessage(await deps.syncNow(), deps.words));
    case 'lock':
      return ready(stepText(step), false, async () => ({ message: await deps.lockNow() }));
  }
}
