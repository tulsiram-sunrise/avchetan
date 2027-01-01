/**
 * Closed value sets used by both dialects, Zod schemas and the parity test.
 * Values are lowercase snake_case (docs/conventions/naming.md). Synced columns have no CHECK on
 * Postgres, and sync passes on a value this app doesn't know (ADR-0032): a new value needs
 * every reader to handle it before any release writes it. Server-only columns keep a CHECK.
 */

export const RAW_LOG_SOURCES = [
  'desktop_text',
  'desktop_voice',
  'mobile_text',
  'mobile_voice',
  'mobile_widget',
  'mobile_share',
  'system',
] as const;
export type RawLogSource = (typeof RAW_LOG_SOURCES)[number];

export const RAW_LOG_PRIVACY = ['normal', 'local_only'] as const;
export type RawLogPrivacy = (typeof RAW_LOG_PRIVACY)[number];

export const RAW_LOG_STATUSES = ['pending_llm', 'processed', 'error', 'skipped'] as const;
export type RawLogStatus = (typeof RAW_LOG_STATUSES)[number];

export const CATEGORY_ORIGINS = ['seed', 'user', 'llm'] as const;
export type CategoryOrigin = (typeof CATEGORY_ORIGINS)[number];

/** Who produced an activity/task row. */
export const ROW_ORIGINS = ['extraction', 'user', 'system'] as const;
export type RowOrigin = (typeof ROW_ORIGINS)[number];

/** Targets of polymorphic links (tags, mentions). */
export const LINK_TARGET_TYPES = ['raw_log', 'activity', 'task'] as const;
export type LinkTargetType = (typeof LINK_TARGET_TYPES)[number];

export const ENTITY_KINDS = [
  'person',
  'place',
  'organization',
  'project_ref',
  'exercise',
  'food',
] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const MENTION_ROLES = ['with', 'about', 'at', 'owed_to', 'owed_by'] as const;
export type MentionRole = (typeof MENTION_ROLES)[number];

/**
 * `assumed`: counted as happening unless an entry says otherwise (sleep, work hours).
 * `confirm`: a chore ticked off. `task`: a repeating task (its days are tasks, from Day 8).
 */
export const ROUTINE_KINDS = ['assumed', 'confirm', 'task'] as const;
export type RoutineKind = (typeof ROUTINE_KINDS)[number];

/**
 * A day of a routine. `open`: not ticked yet (for an assumed routine, taken as happening).
 * `done`: ticked, by hand or from an entry. `skipped`: didn't happen, or an entry said so.
 */
export const ROUTINE_DAY_STATUSES = ['open', 'done', 'skipped'] as const;
export type RoutineDayStatus = (typeof ROUTINE_DAY_STATUSES)[number];

/** What a screen time goal is about (ADR-0042). */
export const SCREEN_GOAL_SUBJECTS = ['app', 'project', 'total'] as const;
export type ScreenGoalSubject = (typeof SCREEN_GOAL_SUBJECTS)[number];

/** Whose time a goal counts; only a `total` goal may be other than `all`. */
export const SCREEN_GOAL_DEVICES = ['all', 'pc', 'phone'] as const;
export type ScreenGoalDevices = (typeof SCREEN_GOAL_DEVICES)[number];

export const SCREEN_GOAL_DIRECTIONS = ['at_most', 'at_least'] as const;
export type ScreenGoalDirection = (typeof SCREEN_GOAL_DIRECTIONS)[number];

export { RECIPE_KINDS } from '@avchetan/shared';

/** An item of a day plan (ADR-0046): something to do, or time off. */
export const PLAN_ITEM_KINDS = ['work', 'break'] as const;
export type PlanItemKind = (typeof PLAN_ITEM_KINDS)[number];

/** The part of the day an item was asked for (*in the evening*). */
export const DAY_PARTS = ['morning', 'afternoon', 'evening'] as const;
export type DayPart = (typeof DAY_PARTS)[number];

/** Where an item's length came from; all but `given` are guesses, shown with `~`. */
export const PLAN_LENGTH_SOURCES = ['given', 'usual', 'ai', 'default'] as const;
export type PlanLengthSource = (typeof PLAN_LENGTH_SOURCES)[number];

export const CORRECTION_TARGET_TYPES = ['activity', 'task'] as const;
export type CorrectionTargetType = (typeof CORRECTION_TARGET_TYPES)[number];

export const LLM_PURPOSES = ['extraction', 'analysis', 'embedding', 'transcription'] as const;
export type LlmPurpose = (typeof LLM_PURPOSES)[number];

/** `server`: the server's own device, which organizes entries other devices left waiting. */
export const DEVICE_PLATFORMS = ['windows', 'macos', 'linux', 'android', 'ios', 'server'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const EXTRACTION_MODES = ['self', 'delegate'] as const;
export type ExtractionMode = (typeof EXTRACTION_MODES)[number];

export const SERVER_JOB_STATUSES = ['pending', 'running', 'done', 'failed'] as const;
export type ServerJobStatus = (typeof SERVER_JOB_STATUSES)[number];
