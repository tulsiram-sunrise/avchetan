import { z } from 'zod';
import { type ContextRuleInput, matchRules, ruleOutcome } from '../context/rules';
import { displayAppName, isBrowser, isDenied } from '../context/window-context';
import { contextNameOf } from './title-names';
import { workSiteOf } from './work-sites';

/**
 * Screen time, step 1 and 2 (docs/product/screen-time.md §3): what the PC's collector hands over,
 * filtered and given its project. Window titles are used for rules here and then dropped; nothing
 * after this step sees them.
 */

/** One session as `screen_take_sessions` returns it (src-tauri/src/screen_time/). */
export const screenSessionSchema = z
  .object({
    seq: z.int().nonnegative(),
    startedAtMs: z.int(),
    endedAtMs: z.int(),
    app: z.string().min(1),
    appName: z.string(),
    title: z.string(),
    /** Counted without input (an app that counts while you watch). */
    watching: z.boolean(),
    /** The same app going on (a new title, or a save cut it): not another visit. */
    continues: z.boolean(),
  })
  .refine((session) => session.endedAtMs > session.startedAtMs, 'A session ends after it starts');
export type ScreenSession = z.infer<typeof screenSessionSchema>;

export const takenSessionsSchema = z.object({
  sessions: z.array(screenSessionSchema),
  upTo: z.int().nonnegative(),
  dropped: z.int().nonnegative(),
});
export type TakenSessions = z.infer<typeof takenSessionsSchema>;

/** A session ready to be counted: no title, with what the rules gave it. */
export type PreparedSession = {
  /** The collector's number, for acknowledging only what was written. */
  seq: number;
  startMs: number;
  endMs: number;
  app: string;
  appName: string;
  projectId: string | null;
  /** The folder, solution or design file an editor's title named (ADR-0039); never the title. */
  contextName: string | null;
  /** The listed work site a browser's title named (work-sites.ts); never in the hours. */
  site?: string | null;
  tagPaths: string[];
  watching: boolean;
  continues: boolean;
};

export type PrepareOptions = {
  /** Window context's deny-list, shared with screen time: never recorded, not even the name. */
  denyList: readonly string[];
  /** The synced ignore list (`screen_ignored_apps`), by file name. */
  ignoredApps: readonly string[];
  /** Enabled rules, oldest first. */
  rules: readonly ContextRuleInput[];
  /** *Never keep names for these apps* (file names): their hours keep no context name. */
  neverNameApps?: readonly string[];
  /** *Suggest projects for browser time* is on: browsers' titles are checked for work sites. */
  findSites?: boolean;
};

/**
 * Drops denied and ignored apps and matches rules (the most specific rule with a project gives it;
 * all matching rules give their tags). A browser's title is matched too: it is never
 * kept, so the browser-titles setting, which is about keeping, doesn't apply. Editors, IDEs and
 * design tools also give the project part of their title (title-names.ts), unless the app is on
 * *Never keep names*; the title itself is dropped here.
 */
export function prepareSessions(
  sessions: readonly ScreenSession[],
  options: PrepareOptions,
): PreparedSession[] {
  return [...sessions]
    .sort((a, b) => a.startedAtMs - b.startedAtMs || a.seq - b.seq)
    .flatMap((session) => {
      if (isDenied(session.app, options.denyList) || isDenied(session.app, options.ignoredApps)) {
        return [];
      }
      const matches = matchRules(
        { app: session.app, app_name: session.appName, window_title: session.title },
        options.rules,
      );
      const { projectId, tagPaths } = ruleOutcome(matches);
      const named = !isDenied(session.app, options.neverNameApps ?? []);
      return [
        {
          seq: session.seq,
          startMs: session.startedAtMs,
          endMs: session.endedAtMs,
          app: session.app,
          appName: displayAppName(session.app, session.appName),
          projectId,
          contextName: named ? contextNameOf(session.app, session.title) : null,
          ...(options.findSites && isBrowser(session.app)
            ? { site: workSiteOf(session.title) }
            : {}),
          tagPaths,
          watching: session.watching,
          continues: session.continues,
        },
      ];
    });
}

/** Windows file names ignore case: `code.exe` and `Code.exe` are one app. */
export const appKey = (app: string) => app.trim().toLowerCase();
