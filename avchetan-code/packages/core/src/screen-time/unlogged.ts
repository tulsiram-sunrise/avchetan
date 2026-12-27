import type { Activity } from '@avchetan/db/sqlite';
import { durationText } from '../normalize/day-summary';
import type { DayScreenTime, ScreenFocusBlock } from './day';
import { screenDurationText } from './duration';

/**
 * Time on a project that was never written down, under *On screen* in the brief
 * (docs/product/screen-time-goals.md §2). Worked out from the device's own data each time: it is
 * not part of the saved brief, and no model sees it.
 */

/** How much more on screen than logged makes a project worth a line. */
export const UNLOGGED_FROM_MIN = 30;

export type UnloggedProject = {
  projectId: string;
  name: string;
  screenSec: number;
  /** The `duration_min` of the day's activities in the project. */
  loggedMin: number;
  /** Its focus blocks that aren't logged yet, each with a **Log** button. */
  blocks: ScreenFocusBlock[];
};

/** `activities` are the day's; `projects` the active ones, as an archived one has nothing to log. */
export function unloggedProjects(
  screen: Pick<DayScreenTime, 'projects' | 'focusBlocks'>,
  activities: readonly Pick<Activity, 'projectId' | 'metrics'>[],
  projects: readonly { id: string; name: string }[],
): UnloggedProject[] {
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const logged = new Map<string, number>();
  for (const { projectId, metrics } of activities) {
    const minutes = metrics.duration_min;
    if (!projectId || typeof minutes !== 'number' || minutes <= 0) continue;
    logged.set(projectId, (logged.get(projectId) ?? 0) + minutes);
  }
  return screen.projects.flatMap(({ projectId, activeSec }) => {
    const name = projectId === null ? undefined : names.get(projectId);
    if (projectId === null || name === undefined) return [];
    const loggedMin = logged.get(projectId) ?? 0;
    if (activeSec - loggedMin * 60 < UNLOGGED_FROM_MIN * 60) return [];
    const blocks = screen.focusBlocks.filter(
      (block) => block.projectId === projectId && !block.logged,
    );
    return [{ projectId, name, screenSec: activeSec, loggedMin, blocks }];
  });
}

/** *Engineering: 4 h on screen, 1 h logged*. */
export function unloggedText({ name, screenSec, loggedMin }: UnloggedProject): string {
  const logged = loggedMin > 0 ? `${durationText(loggedMin)} logged` : 'no time logged';
  return `${name}: ${screenDurationText(screenSec)} on screen, ${logged}`;
}
