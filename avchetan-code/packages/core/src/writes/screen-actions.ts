import { screenGoalFieldsSchema, seedCategoryId } from '@avchetan/db/sqlite';
import { AppError, addDays, isValidTimeZone } from '@avchetan/shared';
import { z } from 'zod';
import { displayAppName } from '../context/window-context';
import { focusTimesText } from '../screen-time/day';
import { appKey } from '../screen-time/sessions';
import { dropSiteTime } from '../screen-time/site-time';
import { hideRuleSuggestion } from '../screen-time/suggestions';
import { ALL_DAYS, contextNameArg, idArgs, localDateSchema, screenAppArgs } from './args';
import { action } from './define';

/** A browser's minutes per work site go with the days they are from. */
const daysBetween = (from: string, to: string) => (row: { loggedDate: string }) =>
  row.loggedDate >= from && row.loggedDate <= to;

/** Writes from the Screen time card and Settings → Screen time (docs/product/screen-time.md). */
export const SCREEN_ACTIONS = {
  // The Screen time card (docs/product/screen-time.md#4-the-screen-time-card).
  /**
   * **Log as activity**: a normal activity with the project, `duration_min` and the block's times,
   * in the project's usual category or Work, with no model call. Logging a block whose activity
   * is still there returns that activity, so a block is never logged twice.
   */
  'screen.logFocusBlock': action(
    idArgs.extend({ timeZone: z.string().refine(isValidTimeZone, 'Invalid time zone') }),
    ({ store }, { id, timeZone }) =>
      store.write(async (tx) => {
        const { activities, categories, projects, screenTime } = store.repos;
        const block = await screenTime.focusBlockById(tx, id);
        if (!block || block.deletedAt) {
          throw new AppError('not_found', 'That focus block was deleted');
        }
        if (block.activityId) {
          const logged = await store.queries.activityById(tx, block.activityId);
          if (logged && !logged.deletedAt) return logged;
        }
        const project = block.projectId ? await projects.getById(tx, block.projectId) : undefined;
        const usual = project ? await activities.usualCategoryOf(tx, project.id) : null;
        const work = (await categories.findBySlug(tx, 'work'))?.id ?? seedCategoryId('work');
        const subject = project
          ? project.name
          : block.app
            ? displayAppName(block.app, block.app)
            : null;
        const times = focusTimesText(block, timeZone);
        const activity = await activities.create(tx, {
          categoryId: usual ?? work,
          title: subject ? `Focused on ${subject}, ${times}` : `Focused work, ${times}`,
          loggedDate: block.loggedDate,
          metrics: { duration_min: Math.max(1, Math.round(block.activeSec / 60)) },
          projectId: project?.id ?? null,
          occurredAt: block.startedAt,
          origin: 'user',
        });
        await screenTime.setFocusBlockActivity(tx, block.id, activity.id);
        return activity;
      }),
  ),
  /** **Ignore app**: it is no longer recorded; its past time and goals go on every device. */
  'screen.ignoreApp': action(screenAppArgs, ({ store }, { app, appName }) =>
    store.write(async (tx) => {
      await store.repos.screenTime.ignoreApp(tx, app, appName);
      await store.repos.screenGoals.removeApp(tx, app);
      await dropSiteTime(store, tx, (row) => row.app === appKey(app));
      return store.repos.screenTime.deleteApp(tx, app);
    }),
  ),
  /** **Assign to project**: an app-only rule; time recorded from now on gets the project. */
  'screen.assignApp': action(
    z.object({ app: screenAppArgs.shape.app, projectId: z.uuid() }),
    ({ store }, { app, projectId }) =>
      store.write((tx) =>
        store.repos.contextRules.create(tx, {
          appPattern: app,
          titlePattern: null,
          projectId,
          tagPaths: [],
          enabled: true,
        }),
      ),
  ),
  /** *Also give the last 7 days…?* Moves only unassigned time in finished hours. */
  'screen.moveRecent': action(
    z.object({
      app: screenAppArgs.shape.app,
      contextName: contextNameArg,
      projectId: z.uuid(),
      today: localDateSchema,
      currentHour: z.int().min(0).max(23),
    }),
    ({ store }, { app, contextName, projectId, today, currentHour }) =>
      store.write((tx) =>
        store.repos.screenTime.moveToProject(
          tx,
          {
            app,
            contextName: contextName ?? null,
            from: addDays(today, -6),
            to: today,
            before: { loggedDate: today, hour: currentHour },
          },
          projectId,
        ),
      ),
  ),
  /** Settings → Screen time → Ignored apps: **Take off** records the app again from now on. */
  'screen.unignoreApp': action(z.object({ app: screenAppArgs.shape.app }), ({ store }, { app }) =>
    store.write((tx) => store.repos.screenTime.unignoreApp(tx, app)),
  ),
  /** Settings → Screen time → **Delete screen time…**: dates, both included, or everything. */
  'screen.deleteRange': action(
    z.union([
      z
        .object({ from: localDateSchema, to: localDateSchema })
        .refine(({ from, to }) => from <= to, 'The first date is after the last'),
      z.object({ everything: z.literal(true) }),
    ]),
    ({ store }, range) =>
      store.write(async (tx) => {
        if (!('everything' in range)) {
          await dropSiteTime(store, tx, daysBetween(range.from, range.to));
          return store.repos.screenTime.deleteDays(tx, range.from, range.to);
        }
        // The icons name the apps too; each comes back when its app is next recorded (ADR-0041).
        await store.repos.appIcons.deleteAll(tx);
        await dropSiteTime(store, tx, () => true);
        return store.repos.screenTime.deleteDays(tx, ALL_DAYS.from, ALL_DAYS.to);
      }),
  ),
  /**
   * **Set a goal** and **Change goal** (screen-time-goals.md §1). `replaces` is the goal being
   * changed: with another direction it is another row, which takes over its switches.
   */
  'screen.saveGoal': action(
    z.object({ goal: screenGoalFieldsSchema, replaces: z.string().min(1).optional() }),
    ({ store }, { goal, replaces }) =>
      store.write(async (tx) => {
        const { screenGoals } = store.repos;
        const old = replaces
          ? (await screenGoals.list(tx)).find((each) => each.id === replaces)
          : undefined;
        const saved = await screenGoals.save(tx, {
          ...(old ? { onCard: old.onCard, onWidget: old.onWidget, notify: old.notify } : {}),
          ...goal,
        });
        if (old && old.id !== saved.id) await screenGoals.remove(tx, old.id);
        return saved;
      }),
  ),
  'screen.removeGoal': action(idArgs, ({ store }, { id }) =>
    store.write((tx) => store.repos.screenGoals.remove(tx, id)),
  ),
  /** A rule suggestion's **Not this app**: never suggested again on this device. */
  'screen.hideSuggestion': action(
    z.object({ app: screenAppArgs.shape.app, contextName: contextNameArg }),
    ({ store }, { app, contextName }) => hideRuleSuggestion(store, app, contextName ?? null),
  ),
  /** **Delete this day's screen time**, on every device. */
  'screen.deleteDay': action(z.object({ day: localDateSchema }), ({ store }, { day }) =>
    store.write(async (tx) => {
      await dropSiteTime(store, tx, daysBetween(day, day));
      return store.repos.screenTime.deleteDays(tx, day, day);
    }),
  ),
};
