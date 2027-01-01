import { type SQL, sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  customType,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  type PgColumn,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import * as E from '../enums';

/**
 * Server (Postgres / PGlite) schema. Mirrors the SQLite schema for synced tables and adds
 * `server_seq` (pull cursor) and `created_on_server_at`. Enums are text (no pg enums: easier
 * migrations). Synced enum columns have no CHECK, so a hub stores and passes on a value from a
 * newer app (ADR-0032); server-only ones keep it. No UNIQUE constraints besides primary keys on synced tables
 * (docs/conventions/database.md); foreign keys are logical only (ADR-0011).
 *
 * `log_embeddings` (pgvector) is added in Phase 5, when the embedding dimension is
 * configured (ADR-0012).
 */

/** Global sequence for `server_seq`; every applied write takes the next value. */
export const syncSeq = pgSequence('sync_seq');

const instant = (name: string) =>
  timestamp(name, { precision: 3, withTimezone: true, mode: 'string' });

const localDate = (name: string) => date(name, { mode: 'string' });

const syncColumns = () => ({
  id: uuid('id').primaryKey(),
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
  updatedByDevice: text('updated_by_device').notNull(),
  deletedAt: instant('deleted_at'),
  serverSeq: bigint('server_seq', { mode: 'number' }).notNull().default(sql`nextval('sync_seq')`),
  createdOnServerAt: instant('created_on_server_at').notNull().defaultNow(),
});

const jsonObject = (name: string) =>
  jsonb(name).$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`);

const jsonArray = <T>(name: string) => jsonb(name).$type<T[]>().notNull().default(sql`'[]'::jsonb`);

/** CHECK (column IN (...)) for a closed value set. Values are code constants, not input. */
const enumCheck = (column: PgColumn, values: readonly string[]): SQL =>
  sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(', '))})`;

const seqIndex = (table: string, t: { serverSeq: PgColumn }) =>
  index(`${table}_server_seq_idx`).on(t.serverSeq);

// Every table has row level security on and no policies. The server connects as the tables'
// owner, which RLS doesn't apply to; any other role, such as a host's auto-generated REST API
// (Supabase's Data API), sees no rows.

// ---------------------------------------------------------------- synced tables

export const rawLogs = pgTable(
  'raw_logs',
  {
    ...syncColumns(),
    content: text('content').notNull(),
    capturedAt: instant('captured_at').notNull(),
    capturedTz: text('captured_tz').notNull(),
    source: text('source', { enum: E.RAW_LOG_SOURCES }).notNull(),
    context: jsonObject('context'),
    privacy: text('privacy', { enum: E.RAW_LOG_PRIVACY }).notNull().default('normal'),
    status: text('status', { enum: E.RAW_LOG_STATUSES }).notNull(),
    originDeviceId: text('origin_device_id').notNull(),
    processingAttempts: integer('processing_attempts').notNull().default(0),
    processingLeaseOwner: text('processing_lease_owner'),
    processingLeaseUntil: instant('processing_lease_until'),
    nextAttemptAt: instant('next_attempt_at'),
    processedBy: text('processed_by'),
    processedAt: instant('processed_at'),
    extractionModel: text('extraction_model'),
    extractionVersion: integer('extraction_version'),
    lastError: text('last_error'),
    exampleForgottenAt: instant('example_forgotten_at'),
  },
  (t) => [
    seqIndex('raw_logs', t),
    index('raw_logs_status_captured_at_idx').on(t.status, t.capturedAt),
    index('raw_logs_captured_at_idx').on(t.capturedAt),
  ],
).enableRLS();

export const categories = pgTable(
  'categories',
  {
    ...syncColumns(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    color: text('color'),
    icon: text('icon'),
    origin: text('origin', { enum: E.CATEGORY_ORIGINS }).notNull(),
    needsReview: boolean('needs_review').notNull().default(false),
    mergedIntoId: uuid('merged_into_id'),
    archivedAt: instant('archived_at'),
  },
  (t) => [seqIndex('categories', t), index('categories_slug_idx').on(t.slug)],
).enableRLS();

export const projects = pgTable(
  'projects',
  {
    ...syncColumns(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    color: text('color'),
    archivedAt: instant('archived_at'),
  },
  (t) => [seqIndex('projects', t), index('projects_slug_idx').on(t.slug)],
).enableRLS();

export const activities = pgTable(
  'activities',
  {
    ...syncColumns(),
    rawLogId: uuid('raw_log_id'),
    projectId: uuid('project_id'),
    categoryId: uuid('category_id').notNull(),
    title: text('title').notNull(),
    notes: text('notes'),
    metrics: jsonObject('metrics'),
    loggedDate: localDate('logged_date').notNull(),
    occurredAt: instant('occurred_at'),
    origin: text('origin', { enum: E.ROW_ORIGINS }).notNull(),
    isUserEdited: boolean('is_user_edited').notNull().default(false),
    ordinal: integer('ordinal'),
  },
  (t) => [
    seqIndex('activities', t),
    index('activities_logged_date_idx').on(t.loggedDate),
    index('activities_category_id_logged_date_idx').on(t.categoryId, t.loggedDate),
    index('activities_raw_log_id_idx').on(t.rawLogId),
    index('activities_project_id_idx').on(t.projectId),
  ],
).enableRLS();

export const tasks = pgTable(
  'tasks',
  {
    ...syncColumns(),
    rawLogId: uuid('raw_log_id'),
    projectId: uuid('project_id'),
    categoryId: uuid('category_id'),
    title: text('title').notNull(),
    notes: text('notes'),
    dueDate: localDate('due_date'),
    completedAt: instant('completed_at'),
    origin: text('origin', { enum: E.ROW_ORIGINS }).notNull(),
    isUserEdited: boolean('is_user_edited').notNull().default(false),
    ordinal: integer('ordinal'),
    completionNote: text('completion_note'),
    progressPct: integer('progress_pct'),
    cancelledAt: instant('cancelled_at'),
    /** A repeating task: its routine (kind `task`) and the occurrence it stands for (§6). */
    routineId: uuid('routine_id'),
    routineDate: localDate('routine_date'),
    remindAt: instant('remind_at'),
  },
  (t) => [
    seqIndex('tasks', t),
    index('tasks_completed_at_due_date_idx').on(t.completedAt, t.dueDate),
    index('tasks_raw_log_id_idx').on(t.rawLogId),
  ],
).enableRLS();

export const tags = pgTable(
  'tags',
  {
    ...syncColumns(),
    name: text('name').notNull(),
    path: text('path').notNull(),
    parentId: uuid('parent_id'),
    color: text('color'),
    mergedIntoId: uuid('merged_into_id'),
    /** Entries with this tag, or one under it, are private (docs/product/private-entries.md). */
    makesPrivate: boolean('makes_private').notNull().default(false),
  },
  (t) => [
    seqIndex('tags', t),
    index('tags_path_idx').on(t.path),
    index('tags_parent_id_idx').on(t.parentId),
  ],
).enableRLS();

export const entityTags = pgTable(
  'entity_tags',
  {
    ...syncColumns(),
    tagId: uuid('tag_id').notNull(),
    targetType: text('target_type', { enum: E.LINK_TARGET_TYPES }).notNull(),
    targetId: uuid('target_id').notNull(),
    isInferred: boolean('is_inferred').notNull(),
    confidence: doublePrecision('confidence'),
  },
  (t) => [
    seqIndex('entity_tags', t),
    index('entity_tags_target_idx').on(t.targetType, t.targetId),
    index('entity_tags_tag_id_idx').on(t.tagId),
  ],
).enableRLS();

export const entities = pgTable(
  'entities',
  {
    ...syncColumns(),
    kind: text('kind', { enum: E.ENTITY_KINDS }).notNull(),
    name: text('name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    aliases: jsonArray<string>('aliases'),
    needsReview: boolean('needs_review').notNull().default(false),
  },
  (t) => [
    seqIndex('entities', t),
    index('entities_kind_normalized_name_idx').on(t.kind, t.normalizedName),
  ],
).enableRLS();

export const entityMentions = pgTable(
  'entity_mentions',
  {
    ...syncColumns(),
    entityId: uuid('entity_id').notNull(),
    targetType: text('target_type', { enum: E.LINK_TARGET_TYPES }).notNull(),
    targetId: uuid('target_id').notNull(),
    role: text('role', { enum: E.MENTION_ROLES }).notNull(),
  },
  (t) => [
    seqIndex('entity_mentions', t),
    index('entity_mentions_entity_id_idx').on(t.entityId),
    index('entity_mentions_target_idx').on(t.targetType, t.targetId),
  ],
).enableRLS();

export const contextRules = pgTable(
  'context_rules',
  {
    ...syncColumns(),
    appPattern: text('app_pattern').notNull(),
    titlePattern: text('title_pattern'),
    projectId: uuid('project_id'),
    tagPaths: jsonArray<string>('tag_paths'),
    enabled: boolean('enabled').notNull().default(true),
  },
  (t) => [seqIndex('context_rules', t)],
).enableRLS();

export const routines = pgTable(
  'routines',
  {
    ...syncColumns(),
    title: text('title').notNull(),
    kind: text('kind', { enum: E.ROUTINE_KINDS }).notNull(),
    /** Checked with `repeatRuleSchema` by the repository and on sync (ADR-0030). */
    repeatRule: jsonb('repeat_rule').$type<unknown>().notNull(),
    windowStart: text('window_start'),
    windowEnd: text('window_end'),
    categoryId: uuid('category_id'),
    tagId: uuid('tag_id'),
    pausedAt: instant('paused_at'),
    /** *Tasks can go here* (ADR-0046); null is the default. */
    holdsTasks: boolean('holds_tasks'),
  },
  (t) => [seqIndex('routines', t)],
).enableRLS();

export const routineDays = pgTable(
  'routine_days',
  {
    ...syncColumns(),
    routineId: uuid('routine_id').notNull(),
    scheduledDate: localDate('scheduled_date').notNull(),
    status: text('status', { enum: E.ROUTINE_DAY_STATUSES }).notNull(),
    statusAt: instant('status_at'),
    rawLogId: uuid('raw_log_id'),
  },
  (t) => [
    seqIndex('routine_days', t),
    index('routine_days_scheduled_date_idx').on(t.scheduledDate),
    index('routine_days_routine_id_idx').on(t.routineId),
  ],
).enableRLS();

/** ADR-0038: hourly totals; a write adds to `active_sec` and `switch_count`. */
export const screenBuckets = pgTable(
  'screen_buckets',
  {
    ...syncColumns(),
    deviceId: text('device_id').notNull(),
    loggedDate: localDate('logged_date').notNull(),
    hour: integer('hour').notNull(),
    app: text('app').notNull(),
    appName: text('app_name').notNull(),
    projectId: uuid('project_id'),
    /** ADR-0039: the folder, solution or design file an editor's title named. */
    contextName: text('context_name'),
    tagPaths: jsonArray<string>('tag_paths'),
    activeSec: integer('active_sec').notNull(),
    switchCount: integer('switch_count').notNull(),
    maxStreakSec: integer('max_streak_sec').notNull(),
  },
  (t) => [seqIndex('screen_buckets', t), index('screen_buckets_logged_date_idx').on(t.loggedDate)],
).enableRLS();

/** An old day of one app, its hours folded into one row (ADR-0043). */
export const screenDays = pgTable(
  'screen_days',
  {
    ...syncColumns(),
    deviceId: text('device_id').notNull(),
    loggedDate: localDate('logged_date').notNull(),
    app: text('app').notNull(),
    appName: text('app_name').notNull(),
    projectId: uuid('project_id'),
    contextName: text('context_name'),
    tagPaths: jsonArray<string>('tag_paths'),
    activeSec: integer('active_sec').notNull(),
    eveningSec: integer('evening_sec').notNull(),
    morningSec: integer('morning_sec').notNull(),
    switchCount: integer('switch_count').notNull(),
    maxStreakSec: integer('max_streak_sec').notNull(),
  },
  (t) => [seqIndex('screen_days', t), index('screen_days_logged_date_idx').on(t.loggedDate)],
).enableRLS();

export const focusBlocks = pgTable(
  'focus_blocks',
  {
    ...syncColumns(),
    deviceId: text('device_id').notNull(),
    loggedDate: localDate('logged_date').notNull(),
    startedAt: instant('started_at').notNull(),
    endedAt: instant('ended_at').notNull(),
    activeSec: integer('active_sec').notNull(),
    projectId: uuid('project_id'),
    app: text('app'),
    activityId: uuid('activity_id'),
  },
  (t) => [seqIndex('focus_blocks', t), index('focus_blocks_logged_date_idx').on(t.loggedDate)],
).enableRLS();

export const screenIgnoredApps = pgTable(
  'screen_ignored_apps',
  {
    ...syncColumns(),
    app: text('app').notNull(),
    appName: text('app_name').notNull(),
  },
  (t) => [seqIndex('screen_ignored_apps', t)],
).enableRLS();

/** Choices that follow you to every device (ADR-0040). */
export const preferences = pgTable(
  'preferences',
  {
    ...syncColumns(),
    key: text('key').notNull(),
    value: jsonb('value').$type<unknown>().notNull(),
  },
  (t) => [seqIndex('preferences', t)],
).enableRLS();

/** Each app's icon, saved by a device that has the app (ADR-0041). */
export const appIcons = pgTable(
  'app_icons',
  {
    ...syncColumns(),
    app: text('app').notNull(),
    png: text('png').notNull(),
    contentHash: text('content_hash').notNull(),
  },
  (t) => [seqIndex('app_icons', t)],
).enableRLS();

/** Screen time goals and soft limits, for each calendar day (ADR-0042). */
export const screenGoals = pgTable(
  'screen_goals',
  {
    ...syncColumns(),
    subject: text('subject', { enum: E.SCREEN_GOAL_SUBJECTS }).notNull(),
    app: text('app'),
    appName: text('app_name'),
    projectId: uuid('project_id'),
    devices: text('devices', { enum: E.SCREEN_GOAL_DEVICES }).notNull(),
    direction: text('direction', { enum: E.SCREEN_GOAL_DIRECTIONS }).notNull(),
    minutes: integer('minutes').notNull(),
    onCard: boolean('on_card').notNull().default(true),
    onWidget: boolean('on_widget').notNull().default(true),
    notify: boolean('notify').notNull().default(false),
  },
  (t) => [seqIndex('screen_goals', t)],
).enableRLS();

/** Commands and capture shortcuts the user taught (ADR-0044). */
export const recipes = pgTable(
  'recipes',
  {
    ...syncColumns(),
    kind: text('kind', { enum: E.RECIPE_KINDS }).notNull(),
    name: text('name').notNull(),
    body: jsonb('body').$type<unknown>().notNull(),
    enabled: boolean('enabled').notNull().default(true),
  },
  (t) => [seqIndex('recipes', t)],
).enableRLS();

/** The plan for one date (ADR-0046). */
export const dayPlans = pgTable(
  'day_plans',
  {
    ...syncColumns(),
    planDate: localDate('plan_date').notNull(),
    freeHours: jsonb('free_hours').$type<unknown>().notNull(),
    notify: boolean('notify').notNull().default(false),
  },
  (t) => [seqIndex('day_plans', t)],
).enableRLS();

/** One thing in a day plan (ADR-0046). */
export const planItems = pgTable(
  'plan_items',
  {
    ...syncColumns(),
    planId: uuid('plan_id').notNull(),
    taskId: uuid('task_id'),
    title: text('title'),
    kind: text('kind', { enum: E.PLAN_ITEM_KINDS }).notNull(),
    startMin: integer('start_min').notNull(),
    lengthMin: integer('length_min').notNull(),
    fixed: boolean('fixed').notNull(),
    lengthSource: text('length_source', { enum: E.PLAN_LENGTH_SOURCES }).notNull(),
    part: text('part', { enum: E.DAY_PARTS }),
    doneAt: instant('done_at'),
    actualMin: integer('actual_min'),
  },
  (t) => [seqIndex('plan_items', t), index('plan_items_plan_id_idx').on(t.planId)],
).enableRLS();

// ------------------------------------------------------------ server-only tables

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey(),
    name: text('name').notNull(),
    platform: text('platform', { enum: E.DEVICE_PLATFORMS }).notNull(),
    extractionMode: text('extraction_mode', { enum: E.EXTRACTION_MODES }).notNull().default('self'),
    createdAt: instant('created_at').notNull().defaultNow(),
    lastSeenAt: instant('last_seen_at'),
    lastPullCursor: bigint('last_pull_cursor', { mode: 'number' }).notNull().default(0),
    /** The device's IANA zone and daily brief time (`HH:MM`, null = off), for the brief fallback. */
    timeZone: text('time_zone'),
    briefTime: text('brief_time'),
    /**
     * The device's X25519 public key from pairing (ADR-0035), base64url. Null for a device that
     * registered with protocol 1 and hasn't paired again.
     */
    publicKey: text('public_key'),
    /**
     * Set when a paired PC removed the device (security spec §5). Its key is kept, so the hub can
     * still tell that device, and only it, that it was removed; pairing again clears it.
     */
    removedAt: instant('removed_at'),
  },
  (t) => [
    check('devices_platform_check', enumCheck(t.platform, E.DEVICE_PLATFORMS)),
    check('devices_extraction_mode_check', enumCheck(t.extractionMode, E.EXTRACTION_MODES)),
  ],
).enableRLS();

/**
 * One-time pairing codes a paired PC makes for a new device (security spec §2). Only a SHA-256
 * hash of each code is kept; a code works once and for 10 minutes.
 */
export const pairingCodes = pgTable('pairing_codes', {
  codeHash: text('code_hash').primaryKey(),
  createdByDevice: uuid('created_by_device').notNull(),
  createdAt: instant('created_at').notNull().defaultNow(),
  expiresAt: instant('expires_at').notNull(),
  usedAt: instant('used_at'),
  usedByDevice: uuid('used_by_device'),
  /**
   * The recovery key sealed by the PC for the device that uses this code (ADR-0036). The hub
   * can't open it; it hands it out once with the pairing answer and clears it.
   */
  sealedRecoveryKey: text('sealed_recovery_key'),
}).enableRLS();

export const serverMeta = pgTable('server_meta', {
  serverId: uuid('server_id').primaryKey(),
  /** Protocol 1's sync token; from v0.6.0 the setup secret that pairs a PC (security spec §2). */
  syncTokenHash: text('sync_token_hash'),
  /** Replaced when the data is restored or moved in, so devices sync everything again. */
  dataEpoch: uuid('data_epoch'),
  /** The hub's X25519 public key (ADR-0035), so a start with another key is noticed. */
  hubPublicKey: text('hub_public_key'),
  /** The recovery key's public half (`age1pq1…`, ADR-0036), set by the first device that has one. */
  recoveryRecipient: text('recovery_recipient'),
  /** The purge of deleted screen time (ADR-0043): its last run left no deletion older than this. */
  screenPurgedBefore: instant('screen_purged_before'),
  /** The highest `server_seq` ever purged: a device whose cursor is below it may have missed one. */
  screenPurgedThrough: bigint('screen_purged_through', { mode: 'number' }),
  createdAt: instant('created_at').notNull().defaultNow(),
}).enableRLS();

/**
 * A new recovery key sealed to one device's own key (ADR-0037), waiting for that device to take
 * it. The hub can't open it. Replaced when a PC makes another key; deleted when the device says
 * it took it, is removed, or pairs again with a new key.
 */
export const recoveryKeyCopies = pgTable('recovery_key_copies', {
  deviceId: uuid('device_id').primaryKey(),
  copy: text('copy').notNull(),
  /** The new key's public half the copy was sealed for. */
  recipient: text('recipient').notNull(),
  createdAt: instant('created_at').notNull().defaultNow(),
}).enableRLS();

/**
 * pgvector with no fixed length, so a new embedding model needs no migration; each row records
 * its `dims`, and the server builds the index for the configured length (ADR-0012).
 */
const vector = customType<{ data: number[]; driverData: string }>({
  dataType: () => 'vector',
  toDriver: (value) => `[${value.join(',')}]`,
  fromDriver: (value) => JSON.parse(value) as number[],
});

/** One per raw log; written and read only by the server (docs/architecture/retrieval.md). */
export const logEmbeddings = pgTable('log_embeddings', {
  rawLogId: uuid('raw_log_id').primaryKey(),
  model: text('model').notNull(),
  dims: integer('dims').notNull(),
  contentHash: text('content_hash').notNull(),
  embedding: vector('embedding').notNull(),
  createdAt: instant('created_at').notNull().defaultNow(),
  updatedAt: instant('updated_at').notNull().defaultNow(),
}).enableRLS();

export const serverJobs = pgTable(
  'server_jobs',
  {
    id: uuid('id').primaryKey(),
    kind: text('kind').notNull(),
    targetId: uuid('target_id'),
    status: text('status', { enum: E.SERVER_JOB_STATUSES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    runAfter: instant('run_after').notNull().defaultNow(),
    lastError: text('last_error'),
    createdAt: instant('created_at').notNull().defaultNow(),
    updatedAt: instant('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('server_jobs_status_run_after_idx').on(t.status, t.runAfter),
    check('server_jobs_status_check', enumCheck(t.status, E.SERVER_JOB_STATUSES)),
  ],
).enableRLS();
