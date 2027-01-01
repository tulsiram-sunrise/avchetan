import type { ClientStore } from '@avchetan/db/sqlite';
import { AppError } from '@avchetan/shared';
import { z } from 'zod';
import { buildCaptureInput } from '../capture';
import { EXTRACTION_PROMPT_VERSION } from '../extraction/extract';
import { normalizeTagPath } from '../normalize/tags';
import { APPEARANCE_ACTIONS } from './appearance-actions';
import { conflictArgs, idArgs, mergeArgs, nameArgs } from './args';
import { action, type WriteAction, type WriteContext } from './define';
import { PLAN_ACTIONS } from './plan-actions';
import { PROJECT_WORD_ACTIONS } from './project-words';
import { RECIPE_ACTIONS } from './recipe-actions';
import { ROUTINE_ACTIONS } from './routine-actions';
import { SCHEDULE_ACTIONS } from './schedule-actions';
import { SCREEN_ACTIONS } from './screen-actions';
import { TASK_ACTIONS } from './task-actions';

export type { WriteContext } from './define';

/**
 * Every write a person makes by hand, shared by both apps: the PC's dock serves them to its
 * windows (ADR-0019), the phone calls them directly. Each goes through the repositories, so it
 * bumps `updated_at`, enqueues the outbox and syncs like any edit.
 */
export const WRITE_ACTIONS = {
  ...TASK_ACTIONS,

  // A delete by the user: an extracted item becomes a correction (ADR-0027).
  'task.delete': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.tasks.deleteByUser(tx, id)),
  ),

  'activity.edit': action(
    idArgs.extend({
      title: z.string().optional(),
      categoryId: z.string().optional(),
      // The whole new object (from applyMetricRows); the repository normalizes it like the model's.
      metrics: z.record(z.string(), z.unknown()).optional(),
    }),
    ({ store }, { id, title, categoryId, metrics }) =>
      store.write((tx) =>
        store.repos.activities.editByUser(tx, id, {
          ...(title === undefined ? {} : { title }),
          ...(categoryId === undefined ? {} : { categoryId }),
          ...(metrics === undefined ? {} : { metrics }),
        }),
      ),
  ),
  'activity.delete': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.activities.deleteByUser(tx, id)),
  ),

  'log.requeue': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.rawLogs.requeue(tx, id)),
  ),
  'log.editContent': action(
    idArgs.extend({ content: z.string() }),
    ({ store, textSource }, { id, content }) =>
      store.write((tx) =>
        store.repos.rawLogs.replace(
          tx,
          id,
          // The time zone is the original's: `replace` keeps it.
          buildCaptureInput(content, { source: textSource, capturedTz: 'UTC' }),
        ),
      ),
  ),
  'log.delete': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.rawLogs.softDelete(tx, id)),
  ),
  'log.forgetExample': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.rawLogs.forgetExample(tx, id)),
  ),
  /** Make private / Make normal (docs/product/private-entries.md). */
  'log.setPrivacy': action(
    idArgs.extend({ privacy: z.enum(['normal', 'local_only']) }),
    ({ store }, { id, privacy }) =>
      store.write((tx) => store.repos.rawLogs.setPrivacy(tx, id, privacy)),
  ),

  'category.create': action(
    z.object({ name: z.string(), description: z.string().nullable() }),
    ({ store }, input) =>
      store.write((tx) => store.repos.categories.create(tx, { ...input, origin: 'user' })),
  ),
  'category.rename': action(nameArgs, ({ store }, { id, name }) =>
    store.write((tx) => store.repos.categories.rename(tx, id, name)),
  ),
  /** The Categories page's colour (new-look.md §6); null for the built-in one. */
  'category.setColor': action(
    idArgs.extend({
      color: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i)
        .nullable(),
    }),
    ({ store }, { id, color }) =>
      store.write((tx) => store.repos.categories.setColor(tx, id, color)),
  ),
  'category.keep': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.categories.markReviewed(tx, id)),
  ),
  'category.merge': action(mergeArgs, ({ store }, { id, intoId }) =>
    store.write((tx) => store.repos.categories.merge(tx, id, intoId)),
  ),
  'category.archive': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.categories.archive(tx, id)),
  ),
  'category.restore': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.categories.restore(tx, id)),
  ),

  'tag.move': action(idArgs.extend({ path: z.string() }), ({ store }, { id, path }) =>
    store.write((tx) => store.repos.tags.move(tx, id, path)),
  ),
  'tag.merge': action(mergeArgs, ({ store }, { id, intoId }) =>
    store.write((tx) => store.repos.tags.merge(tx, id, intoId)),
  ),
  /** Settings → Private tags: add by typing, creating the tag if needed. */
  'tag.addPrivate': action(z.object({ path: z.string() }), ({ store }, { path }) =>
    store.write(async (tx) => {
      // Normalized like a typed #tag, so `#Health` and `health` are one tag.
      const tag = await store.repos.tags.ensurePath(tx, normalizeTagPath(path));
      return store.repos.tags.setMakesPrivate(tx, tag.id, true);
    }),
  ),
  'tag.setPrivate': action(
    idArgs.extend({ makesPrivate: z.boolean() }),
    ({ store }, { id, makesPrivate }) =>
      store.write((tx) => store.repos.tags.setMakesPrivate(tx, id, makesPrivate)),
  ),
  'tag.recolor': action(
    idArgs.extend({ color: z.string().nullable() }),
    ({ store }, { id, color }) => store.write((tx) => store.repos.tags.recolor(tx, id, color)),
  ),

  'project.create': action(
    z.object({ name: z.string(), description: z.string().nullable() }),
    ({ store }, input) => store.write((tx) => store.repos.projects.create(tx, input)),
  ),
  'project.rename': action(nameArgs, ({ store }, { id, name }) =>
    store.write((tx) => store.repos.projects.rename(tx, id, name)),
  ),
  'project.archive': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.projects.archive(tx, id)),
  ),
  'project.restore': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.projects.restore(tx, id)),
  ),
  ...PROJECT_WORD_ACTIONS,

  // Window context rules (docs/product/window-context.md#rules).
  'entity.rename': action(nameArgs, ({ store }, { id, name }) =>
    store.write((tx) => store.repos.entities.rename(tx, id, name)),
  ),
  'entity.merge': action(mergeArgs, ({ store }, { id, intoId }) =>
    store.write((tx) => store.repos.entities.merge(tx, id, intoId)),
  ),
  // "Promise to…" / "Waiting on…": a known person by ID, or a new name.
  'promise.link': action(
    z.object({
      taskId: z.string().min(1),
      role: z.enum(['owed_to', 'owed_by']),
      person: z.union([z.object({ id: z.string().min(1) }), z.object({ name: z.string() })]),
    }),
    ({ store }, { taskId, role, person }) =>
      store.write(async (tx) => {
        const entityId =
          'id' in person
            ? person.id
            : (await store.repos.entities.ensure(tx, { kind: 'person', name: person.name })).id;
        return store.repos.entities.linkPromise(tx, { taskId, entityId, role });
      }),
  ),
  // Organizes older entries again with the current prompt, which knows promise roles.
  'people.recheckPromises': action(z.object({}), ({ store }) =>
    store.write(async (tx) => {
      const ids = await store.people.entriesToRecheckForPromises(tx, {
        version: EXTRACTION_PROMPT_VERSION,
      });
      for (const id of ids) await store.repos.rawLogs.requeue(tx, id);
    }),
  ),
  // "Not a promise": the task stays.
  'promise.unlink': action(
    z.object({ taskId: z.string().min(1), entityId: z.string().min(1).optional() }),
    ({ store }, { taskId, entityId }) =>
      store.write((tx) =>
        store.repos.entities.unlinkPromise(tx, { taskId, ...(entityId ? { entityId } : {}) }),
      ),
  ),

  ...ROUTINE_ACTIONS,

  // Edits made on two devices (ADR-0034): this device's version again, or the other one.
  'conflict.keepMine': action(conflictArgs, ({ store }, { table, id }) =>
    store.write((tx) => store.repos.conflicts.keepMine(tx, table, id)),
  ),
  'conflict.keepTheirs': action(conflictArgs, ({ store }, { table, id }) =>
    store.write((tx) => store.repos.conflicts.keepTheirs(tx, table, id)),
  ),

  ...SCREEN_ACTIONS,
  ...APPEARANCE_ACTIONS,
  ...RECIPE_ACTIONS,
  ...PLAN_ACTIONS,
  ...SCHEDULE_ACTIONS,

  'contextRule.delete': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.contextRules.remove(tx, id)),
  ),
} as const;

export type WriteName = keyof typeof WRITE_ACTIONS;
export type WriteArgs<K extends WriteName> = z.input<(typeof WRITE_ACTIONS)[K]['args']>;
/** What the write returns, such as the new entry an edit saved. */
export type WriteResult<K extends WriteName> = Awaited<
  ReturnType<(typeof WRITE_ACTIONS)[K]['run']>
>;

export function isWriteName(name: string): name is WriteName {
  return Object.hasOwn(WRITE_ACTIONS, name);
}

/** Checks the arguments and runs the write. Arguments may come from another window (IPC). */
export async function runWrite<K extends WriteName>(
  context: WriteContext,
  name: K,
  args: WriteArgs<K>,
): Promise<WriteResult<K>>;
export async function runWrite(
  context: WriteContext,
  name: string,
  args: unknown,
): Promise<unknown>;
export async function runWrite(
  context: WriteContext,
  name: string,
  args: unknown,
): Promise<unknown> {
  if (!isWriteName(name)) throw new AppError('unknown_action', 'The app needs a restart');
  const definition = WRITE_ACTIONS[name] as WriteAction<z.ZodType<unknown>, unknown>;
  const parsed = definition.args.parse(args);
  // A person's own edit: if another device's wins over it, it is kept and shown (ADR-0034).
  const { store } = context;
  const write: ClientStore['write'] = (fn, options) =>
    store.write(fn, { ...options, byUser: true });
  return definition.run({ ...context, store: { ...store, write } }, parsed);
}
