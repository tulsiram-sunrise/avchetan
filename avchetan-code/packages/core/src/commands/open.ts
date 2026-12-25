import type { CommandOutcome, CommandPlan } from './handlers';
import { type AppPlatformName, type PageId, type Place, rankPlaces } from './pages';

/**
 * `/open <page>` and the short commands (docs/product/new-look.md §3): the same plan on both
 * apps, from the shared page list and the app's own Settings tabs. Opening writes nothing, so
 * nothing is undone and an AI reading of it runs without the second Enter (decided 2026-12-25).
 */

export type OpenDeps = {
  platform: AppPlatformName;
  /** PAGES and the app's Settings tabs or screens. */
  places: readonly Place[];
  /** Opens a place; `text` is the words for Search. */
  open(id: string, text: string): Promise<void>;
};

const MAX_CHOICES = 5;
const OTHER_APP: Record<AppPlatformName, string> = { pc: 'phone', phone: 'PC' };

function openRun(deps: OpenDeps, place: Place, text = ''): () => Promise<CommandOutcome> {
  return async () => {
    await deps.open(place.id, text);
    return { message: `Opened ${place.name}`, undo: null };
  };
}

function elsewhere(deps: OpenDeps, place: Place): CommandPlan | null {
  if (!place.on || place.on.includes(deps.platform)) return null;
  return {
    kind: 'error',
    code: 'command_no_match',
    message: `${place.name} is on the ${OTHER_APP[deps.platform]} only for now`,
  };
}

/** What `/open <words>` does: the page that fits best, or a pick among equally good ones. */
export function planOpen(deps: OpenDeps, text: string): CommandPlan {
  if (!text.trim()) return { kind: 'hint', text: 'Type a page: today, tasks, trends, settings…' };
  const ranked = rankPlaces(text, deps.places);
  const [best, second] = ranked;
  if (!best) {
    return {
      kind: 'error',
      code: 'command_no_match',
      message: `No page called “${text.trim()}”. Try today, tasks, people, trends or settings`,
    };
  }
  if (!second || second.score < best.score) {
    return (
      elsewhere(deps, best.place) ?? {
        kind: 'run',
        label: `Open ${best.place.name}`,
        run: openRun(deps, best.place),
      }
    );
  }
  const ties = ranked
    .filter((each) => each.score === best.score && !elsewhere(deps, each.place))
    .slice(0, MAX_CHOICES);
  return {
    kind: 'choose',
    pick: 'page',
    label: 'Several pages fit. ↑↓ to pick, Enter to open it',
    options: ties.map(({ place }) => ({
      key: place.id,
      label: place.name,
      run: openRun(deps, place),
    })),
  };
}

/**
 * A command word that is none, such as `/setting appearance`: when every word fits a page's
 * name, it is that page, as `/open` would find it. Null when they don't, so the words go on to
 * the AI (PC) or a "Not a command" (phone).
 */
export function planPageWords(deps: OpenDeps, input: string): CommandPlan | null {
  return rankPlaces(input, deps.places).length > 0 ? planOpen(deps, input) : null;
}

/** A short command such as `/trends`: that page at once; `/search` takes words to look for. */
export function planPage(deps: OpenDeps, page: PageId, text: string): CommandPlan {
  const place = deps.places.find((each) => each.id === page);
  if (!place) return { kind: 'error', code: 'command_no_match', message: `No page “${page}”` };
  const label = page === 'search' && text ? `Search for “${text}”` : `Open ${place.name}`;
  return elsewhere(deps, place) ?? { kind: 'run', label, run: openRun(deps, place, text) };
}
