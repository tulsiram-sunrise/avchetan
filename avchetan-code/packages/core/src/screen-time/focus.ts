import type { FocusBlockFields } from '@avchetan/db/sqlite';
import { localDate, type TimeZone, type UtcInstant } from '@avchetan/shared';
import { SHORT_VISIT_MS } from './hours';
import { appKey, type PreparedSession } from './sessions';

/**
 * Screen time, step 5 (docs/product/screen-time.md §3): focus blocks. A stretch on one project,
 * or one app when no rule gives a project, of at least 25 minutes. Visits to other apps of up to
 * 2 minutes in all don't end it and don't count toward it; nothing recorded for longer than the
 * idle cutoff (idle, lock, sleep, a pause) ends it. A block may cross hours and midnight and
 * belongs to the date it started.
 *
 * Blocks run across writes, so the search carries a small state from one write to the next (in
 * memory: after a restart a block starts again).
 */

export type FocusOptions = {
  minMs: number;
  breakMs: number;
  /** The idle cutoff: a longer stretch with nothing recorded ends a block. */
  gapMs: number;
};

export const DEFAULT_FOCUS_OPTIONS: FocusOptions = {
  minMs: 25 * 60_000,
  breakMs: 2 * 60_000,
  gapMs: 3 * 60_000,
};

type Block = {
  key: string;
  projectId: string | null;
  app: string | null;
  startMs: number;
  /** The end of its own last session. */
  endMs: number;
  activeMs: number;
};

export type FocusState = {
  block: Block | null;
  /** Other apps' sessions since the block's last own one: they may start the next block. */
  onBreak: PreparedSession[];
  lastEndMs: number | null;
};

export const EMPTY_FOCUS_STATE: FocusState = { block: null, onBreak: [], lastEndMs: null };

export type FoundFocusBlock = {
  startMs: number;
  endMs: number;
  activeMs: number;
  projectId: string | null;
  /** The app, when no rule gave a project. */
  app: string | null;
};

const keyOf = (session: PreparedSession) =>
  session.projectId ? `project:${session.projectId}` : `app:${appKey(session.app)}`;

function step(
  state: FocusState,
  session: PreparedSession,
  options: FocusOptions,
  found: (block: Block) => void,
): FocusState {
  const length = session.endMs - session.startMs;
  const gap = state.lastEndMs === null ? 0 : session.startMs - state.lastEndMs;
  if (gap > options.gapMs) {
    // Away: the block ends. What was on break before it can't make a block of its own.
    if (state.block) found(state.block);
    state = EMPTY_FOCUS_STATE;
  }
  const key = keyOf(session);
  const { block } = state;

  if (!block) {
    // A very short visit doesn't start one.
    if (!session.continues && length < SHORT_VISIT_MS) {
      return { ...state, lastEndMs: session.endMs };
    }
    return {
      block: {
        key,
        projectId: session.projectId,
        app: session.projectId ? null : session.app,
        startMs: session.startMs,
        endMs: session.endMs,
        activeMs: length,
      },
      onBreak: [],
      lastEndMs: session.endMs,
    };
  }

  if (key === block.key) {
    return {
      block: { ...block, endMs: session.endMs, activeMs: block.activeMs + length },
      onBreak: [],
      lastEndMs: session.endMs,
    };
  }

  const onBreak = [...state.onBreak, session];
  if (session.endMs - block.endMs <= options.breakMs) {
    return { block, onBreak, lastEndMs: session.endMs };
  }
  // The break was too long: the block ends where its own time ended, and the sessions on break
  // are looked at again, as the possible start of the next one.
  found(block);
  let next: FocusState = { ...EMPTY_FOCUS_STATE, lastEndMs: block.endMs };
  for (const each of onBreak) next = step(next, each, options, found);
  return next;
}

/**
 * Feeds one write's sessions (oldest first) into the search. Returns the blocks of 25 minutes or
 * more that ended, and the one still going if it is already that long (it grows at later writes:
 * the same start is the same block), with the state for the next write.
 */
export function findFocusBlocks(
  sessions: readonly PreparedSession[],
  state: FocusState = EMPTY_FOCUS_STATE,
  options: FocusOptions = DEFAULT_FOCUS_OPTIONS,
): { blocks: FoundFocusBlock[]; state: FocusState } {
  const byStart = new Map<number, FoundFocusBlock>();
  const found = (block: Block) => {
    if (block.activeMs < options.minMs) return;
    byStart.set(block.startMs, {
      startMs: block.startMs,
      endMs: block.endMs,
      activeMs: block.activeMs,
      projectId: block.projectId,
      app: block.app,
    });
  };
  let next = state;
  for (const session of sessions) next = step(next, session, options, found);
  if (next.block) found(next.block);
  return { blocks: [...byStart.values()].sort((a, b) => a.startMs - b.startMs), state: next };
}

const instantOf = (ms: number) => new Date(ms).toISOString() as UtcInstant;

/** What `screenTime.saveFocusBlock` takes; the date is the local date it started. */
export function focusBlockFields(block: FoundFocusBlock, timeZone: TimeZone): FocusBlockFields {
  const startedAt = instantOf(block.startMs);
  return {
    loggedDate: localDate(startedAt, timeZone),
    startedAt,
    endedAt: instantOf(block.endMs),
    activeSec: Math.round(block.activeMs / 1000),
    projectId: block.projectId,
    app: block.app,
  };
}
