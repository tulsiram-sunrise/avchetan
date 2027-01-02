import * as E from './enums';

/**
 * Dialect-neutral description of every table (ADR-0007). The SQLite and Postgres
 * Drizzle schemas implement it; `schema-parity.test.ts` fails if either drifts.
 * Source of truth for humans: docs/architecture/data-model.md.
 */

export type LogicalType =
  | 'uuid'
  | 'text'
  | 'instant'
  | 'local_date'
  | 'bool'
  | 'json'
  | 'int'
  | 'real'
  | 'bigint'
  /** pgvector, server only. No fixed length: each row records its `dims` (ADR-0012). */
  | 'vector';

export type ColumnSpec = {
  type: LogicalType;
  nullable: boolean;
  enum?: readonly string[];
  /** For a column added later: what an older client that doesn't send it means. */
  default?: boolean;
  /**
   * For a nullable column added later to a table people edit: a row without it, from an older app,
   * leaves the stored value as it is instead of clearing it.
   */
  keepWhenMissing?: boolean;
};

/** synced = both dialects; local = SQLite clients only; server = Postgres only. */
export type TableScope = 'synced' | 'local' | 'server';

export type TableSpec = { scope: TableScope; columns: Record<string, ColumnSpec> };

const req = (type: LogicalType, values?: readonly string[]): ColumnSpec =>
  values ? { type, nullable: false, enum: values } : { type, nullable: false };
const opt = (type: LogicalType): ColumnSpec => ({ type, nullable: true });
/** Not null, with a default an older client's rows take on (columns added after release). */
const flag = (fallback: boolean): ColumnSpec => ({
  type: 'bool',
  nullable: false,
  default: fallback,
});

/** Present on every synced table (docs/architecture/data-model.md#common-sync-columns). */
export const SYNC_COLUMNS = {
  id: req('uuid'),
  created_at: req('instant'),
  updated_at: req('instant'),
  updated_by_device: req('text'),
  deleted_at: opt('instant'),
} satisfies Record<string, ColumnSpec>;

/** Added to every synced table on Postgres only. */
export const SERVER_SYNC_COLUMNS = {
  server_seq: req('bigint'),
  created_on_server_at: req('instant'),
} satisfies Record<string, ColumnSpec>;

const synced = (columns: Record<string, ColumnSpec>): TableSpec => ({
  scope: 'synced',
  columns: { ...SYNC_COLUMNS, ...columns },
});

export const TABLES = {
  raw_logs: synced({
    content: req('text'),
    captured_at: req('instant'),
    captured_tz: req('text'),
    source: req('text', E.RAW_LOG_SOURCES),
    context: req('json'),
    privacy: req('text', E.RAW_LOG_PRIVACY),
    status: req('text', E.RAW_LOG_STATUSES),
    origin_device_id: req('text'),
    processing_attempts: req('int'),
    processing_lease_owner: opt('text'),
    processing_lease_until: opt('instant'),
    next_attempt_at: opt('instant'),
    processed_by: opt('text'),
    processed_at: opt('instant'),
    extraction_model: opt('text'),
    extraction_version: opt('int'),
    last_error: opt('text'),
    example_forgotten_at: opt('instant'),
  }),
  categories: synced({
    name: req('text'),
    slug: req('text'),
    description: opt('text'),
    color: opt('text'),
    icon: opt('text'),
    origin: req('text', E.CATEGORY_ORIGINS),
    needs_review: req('bool'),
    merged_into_id: opt('uuid'),
    archived_at: opt('instant'),
  }),
  projects: synced({
    name: req('text'),
    slug: req('text'),
    description: opt('text'),
    color: opt('text'),
    archived_at: opt('instant'),
  }),
  activities: synced({
    raw_log_id: opt('uuid'),
    project_id: opt('uuid'),
    category_id: req('uuid'),
    title: req('text'),
    notes: opt('text'),
    metrics: req('json'),
    logged_date: req('local_date'),
    occurred_at: opt('instant'),
    origin: req('text', E.ROW_ORIGINS),
    is_user_edited: req('bool'),
    ordinal: opt('int'),
  }),
  tasks: synced({
    raw_log_id: opt('uuid'),
    project_id: opt('uuid'),
    category_id: opt('uuid'),
    title: req('text'),
    notes: opt('text'),
    due_date: opt('local_date'),
    completed_at: opt('instant'),
    origin: req('text', E.ROW_ORIGINS),
    is_user_edited: req('bool'),
    ordinal: opt('int'),
    /** How it went, given when it was marked done (product/tasks-routines-reminders.md §1). */
    completion_note: opt('text'),
    /** Partly done: 1–99. The task stays open. */
    progress_pct: opt('int'),
    /** Cancelled: not done, never counted as missed. */
    cancelled_at: opt('instant'),
    /** A repeating task: its `task` routine and the occurrence it stands for (§6). */
    routine_id: opt('uuid'),
    routine_date: opt('local_date'),
    remind_at: opt('instant'),
  }),
  tags: synced({
    name: req('text'),
    path: req('text'),
    parent_id: opt('uuid'),
    color: opt('text'),
    merged_into_id: opt('uuid'),
    makes_private: flag(false),
  }),
  entity_tags: synced({
    tag_id: req('uuid'),
    target_type: req('text', E.LINK_TARGET_TYPES),
    target_id: req('uuid'),
    is_inferred: req('bool'),
    confidence: opt('real'),
  }),
  entities: synced({
    kind: req('text', E.ENTITY_KINDS),
    name: req('text'),
    normalized_name: req('text'),
    aliases: req('json'),
    needs_review: req('bool'),
  }),
  entity_mentions: synced({
    entity_id: req('uuid'),
    target_type: req('text', E.LINK_TARGET_TYPES),
    target_id: req('uuid'),
    role: req('text', E.MENTION_ROLES),
  }),
  context_rules: synced({
    app_pattern: req('text'),
    title_pattern: opt('text'),
    project_id: opt('uuid'),
    tag_paths: req('json'),
    enabled: req('bool'),
  }),
  /** Regular schedule and chores (product/tasks-routines-reminders.md §3). */
  routines: synced({
    title: req('text'),
    kind: req('text', E.ROUTINE_KINDS),
    /** A repeat rule (ADR-0030), checked with `repeatRuleSchema`. */
    repeat_rule: req('json'),
    /** Optional local time window, `HH:MM`; the end may be past midnight (22:30–06:00). */
    window_start: opt('text'),
    window_end: opt('text'),
    category_id: opt('uuid'),
    tag_id: opt('uuid'),
    /** Paused: no new days are made until it is resumed. */
    paused_at: opt('instant'),
    /** *Tasks can go here* (ADR-0046). Null is the default, read with `routineHoldsTasks`. */
    holds_tasks: { ...opt('bool'), keepWhenMissing: true },
  }),
  /** One day of a routine. ID = derivedId('routine_day', routine_id, scheduled_date). */
  routine_days: synced({
    routine_id: req('uuid'),
    scheduled_date: req('local_date'),
    status: req('text', E.ROUTINE_DAY_STATUSES),
    /** When it was ticked or marked skipped. */
    status_at: opt('instant'),
    /** The entry that ticked it or said it didn't happen (Day 7). */
    raw_log_id: opt('uuid'),
  }),
  /**
   * One device's time in one app, for one project, in one local hour (ADR-0038).
   * ID = derivedId('screen_bucket', device_id, logged_date, hour, app in lower case, project_id ?? 'none'),
   * then the context name in lower case when there is one (ADR-0039), so v0.8.0's rows keep their IDs.
   * Only the recording device adds time; a write adds to the stored seconds, never replaces them.
   */
  screen_buckets: synced({
    device_id: req('text'),
    logged_date: req('local_date'),
    /** Local hour, 0–23. */
    hour: req('int'),
    /** The program's file name (`Code.exe`). */
    app: req('text'),
    /** What Windows calls it (*Visual Studio Code*). */
    app_name: req('text'),
    project_id: opt('uuid'),
    /** The folder, solution or design file an editor's title named (ADR-0039); null for other apps. */
    context_name: opt('text'),
    tag_paths: req('json'),
    /** Seconds in front, with input or on an app that counts while you watch. */
    active_sec: req('int'),
    /** Visits of 15 s or more. */
    switch_count: req('int'),
    /** The longest unbroken visit inside this hour; a write keeps the larger value. */
    max_streak_sec: req('int'),
  }),
  /**
   * One app, project and name on a day more than 90 days ago, folded from its hours by the device
   * that recorded them (ADR-0043). ID = derivedId('screen_day', device_id, logged_date, app in
   * lower case, project_id or 'none', context_name in lower case if any).
   */
  screen_days: synced({
    device_id: req('text'),
    logged_date: req('local_date'),
    app: req('text'),
    app_name: req('text'),
    project_id: opt('uuid'),
    context_name: opt('text'),
    tag_paths: req('json'),
    active_sec: req('int'),
    /** Of `active_sec`: from 23:00, and before 04:00 (the night before's late time). */
    evening_sec: req('int'),
    morning_sec: req('int'),
    switch_count: req('int'),
    max_streak_sec: req('int'),
  }),
  /** A stretch of 25+ minutes on one project or app (ADR-0038). ID = derivedId('focus_block', device_id, started_at). */
  focus_blocks: synced({
    device_id: req('text'),
    /** The local date it started on. */
    logged_date: req('local_date'),
    started_at: req('instant'),
    ended_at: req('instant'),
    active_sec: req('int'),
    project_id: opt('uuid'),
    /** The main app, when no rule gave a project. */
    app: opt('text'),
    /** Set by **Log as activity**. */
    activity_id: opt('uuid'),
  }),
  /** Apps screen time doesn't record. ID = derivedId('screen_ignored_app', app in lower case). */
  screen_ignored_apps: synced({
    app: req('text'),
    app_name: req('text'),
  }),
  /**
   * Your choices that follow you to every device, such as the theme (ADR-0040). One row per key,
   * ID = derivedId('preference', key); the value is read through the key's own schema.
   */
  preferences: synced({
    key: req('text'),
    value: req('json'),
  }),
  /**
   * An app's icon, saved by a device that has the app (ADR-0041). One row per app,
   * ID = derivedId('app_icon', app in lower case). A deleted row keeps no app, picture or hash.
   */
  app_icons: synced({
    /** As screen time names it: `Code.exe`, or an Android package name (`com.slack`). */
    app: req('text'),
    /** Base64 PNG, 48 × 48 px, at most 8 KB. */
    png: req('text'),
    content_hash: req('text'),
  }),
  /**
   * What you want from your screen time, for each calendar day (ADR-0042). Progress is worked out
   * from the day's buckets, never stored. ID = derivedId('screen_goal', subject, app in lower
   * case or project_id or devices, direction).
   */
  screen_goals: synced({
    subject: req('text', E.SCREEN_GOAL_SUBJECTS),
    /** For `app`: as screen time names it (`Code.exe`, `com.slack`), and what it is called. */
    app: opt('text'),
    app_name: opt('text'),
    /** For `project`. */
    project_id: opt('uuid'),
    devices: req('text', E.SCREEN_GOAL_DEVICES),
    direction: req('text', E.SCREEN_GOAL_DIRECTIONS),
    /** 1 to 1,440. */
    minutes: req('int'),
    on_card: flag(true),
    on_widget: flag(true),
    notify: flag(false),
  }),
  /**
   * Commands and capture shortcuts the user taught (ADR-0044): checked data, never code.
   * ID = derivedId('recipe', kind, name).
   */
  recipes: synced({
    kind: req('text', E.RECIPE_KINDS),
    /** One word, in lower case. */
    name: req('text'),
    /** A command's steps or a shortcut's values, read with `readRecipe`; at most 4,096 characters. */
    body: req('json'),
    enabled: flag(true),
  }),
  /** The plan for one date (ADR-0046). ID = derivedId('day_plan', plan_date). */
  day_plans: synced({
    plan_date: req('local_date'),
    /** `[{from, to}]` in minutes from that day's midnight, read with `readFreeHours`. */
    free_hours: req('json'),
    /** *Notify me at each start*. */
    notify: flag(false),
  }),
  plan_items: synced({
    plan_id: req('uuid'),
    /** Its task, whose title and done state are never copied here. */
    task_id: opt('uuid'),
    /** Only without a task. */
    title: opt('text'),
    kind: req('text', E.PLAN_ITEM_KINDS),
    /** Minutes from the plan day's midnight, by the clock on the wall; may pass 24 hours. */
    start_min: req('int'),
    length_min: req('int'),
    /** The person set the time. */
    fixed: req('bool'),
    length_source: req('text', E.PLAN_LENGTH_SOURCES),
    /** Kept so **Replan from now** leaves an evening item in the evening. */
    part: { ...opt('text'), enum: E.DAY_PARTS },
    /** Only without a task. */
    done_at: opt('instant'),
    /** How long it took, only when the person corrected it. */
    actual_min: opt('int'),
  }),

  sync_outbox: {
    scope: 'local',
    columns: {
      table_name: req('text'),
      record_id: req('text'),
      enqueued_at: req('instant'),
      attempts: req('int'),
      last_error: opt('text'),
      /** The waiting change was made by hand, so losing it to another device is shown (ADR-0034). */
      by_user: flag(false),
    },
  },
  /** A hand edit that lost to another device's, until the person picks one (ADR-0034). */
  sync_conflicts: {
    scope: 'local',
    columns: {
      table_name: req('text'),
      record_id: req('text'),
      lost_row: req('json'),
      detected_at: req('instant'),
    },
  },
  /** Pulled rows this app couldn't read, tried again on every sync (ADR-0032). */
  sync_set_aside: {
    scope: 'local',
    columns: {
      table_name: req('text'),
      record_id: req('text'),
      row: req('json'),
      set_aside_at: req('instant'),
    },
  },
  /** Screen time a device that missed purged deletions still has to hear of (ADR-0043). */
  screen_catch_up: {
    scope: 'local',
    columns: { table_name: req('text'), record_id: req('text') },
  },
  sync_state: {
    scope: 'local',
    columns: { key: req('text'), value: req('text') },
  },
  settings: {
    scope: 'local',
    columns: { key: req('text'), value: req('json'), updated_at: req('instant') },
  },
  llm_runs: {
    scope: 'local',
    columns: {
      id: req('uuid'),
      raw_log_id: opt('uuid'),
      purpose: req('text', E.LLM_PURPOSES),
      provider: req('text'),
      model: req('text'),
      latency_ms: opt('int'),
      input_tokens: opt('int'),
      output_tokens: opt('int'),
      ok: req('bool'),
      error_code: opt('text'),
      created_at: req('instant'),
    },
  },
  ask_history: {
    scope: 'local',
    columns: {
      id: req('uuid'),
      question: req('text'),
      answer: req('text'),
      cited_ids: req('json'),
      created_at: req('instant'),
    },
  },
  /** How often a page was opened or a command used here, per day (simpler-v0.13.0.md §9). */
  usage_counts: {
    scope: 'local',
    columns: { day: req('local_date'), name: req('text'), count: req('int') },
  },
  extraction_corrections: {
    scope: 'local',
    columns: {
      id: req('uuid'),
      raw_log_id: req('uuid'),
      target_type: req('text', E.CORRECTION_TARGET_TYPES),
      target_id: req('uuid'),
      field: req('text'),
      before: opt('json'),
      after: opt('json'),
      created_at: req('instant'),
    },
  },

  devices: {
    scope: 'server',
    columns: {
      id: req('uuid'),
      name: req('text'),
      platform: req('text', E.DEVICE_PLATFORMS),
      extraction_mode: req('text', E.EXTRACTION_MODES),
      created_at: req('instant'),
      last_seen_at: opt('instant'),
      last_pull_cursor: req('bigint'),
      time_zone: opt('text'),
      brief_time: opt('text'),
      public_key: opt('text'),
      removed_at: opt('instant'),
    },
  },
  pairing_codes: {
    scope: 'server',
    columns: {
      code_hash: req('text'),
      created_by_device: req('uuid'),
      created_at: req('instant'),
      expires_at: req('instant'),
      used_at: opt('instant'),
      used_by_device: opt('uuid'),
      sealed_recovery_key: opt('text'),
    },
  },
  server_meta: {
    scope: 'server',
    columns: {
      server_id: req('uuid'),
      sync_token_hash: opt('text'),
      data_epoch: opt('uuid'),
      hub_public_key: opt('text'),
      recovery_recipient: opt('text'),
      screen_purged_before: opt('instant'),
      screen_purged_through: opt('bigint'),
      created_at: req('instant'),
    },
  },
  recovery_key_copies: {
    scope: 'server',
    columns: {
      device_id: req('uuid'),
      copy: req('text'),
      recipient: req('text'),
      created_at: req('instant'),
    },
  },
  log_embeddings: {
    scope: 'server',
    columns: {
      raw_log_id: req('uuid'),
      model: req('text'),
      dims: req('int'),
      content_hash: req('text'),
      embedding: req('vector'),
      created_at: req('instant'),
      updated_at: req('instant'),
    },
  },
  server_jobs: {
    scope: 'server',
    columns: {
      id: req('uuid'),
      kind: req('text'),
      target_id: opt('uuid'),
      status: req('text', E.SERVER_JOB_STATUSES),
      attempts: req('int'),
      run_after: req('instant'),
      last_error: opt('text'),
      created_at: req('instant'),
      updated_at: req('instant'),
    },
  },
} satisfies Record<string, TableSpec>;

export type TableName = keyof typeof TABLES;

export const SYNCED_TABLE_NAMES = (Object.keys(TABLES) as TableName[]).filter(
  (name) => TABLES[name].scope === 'synced',
);

/**
 * Every synced table and its columns. A device stores the one it last pulled with; when an
 * update adds a column it pulls everything once more, so rows an older app pulled without that
 * column get it (docs/architecture/sync-protocol.md).
 */
export const SYNCED_COLUMNS_FINGERPRINT = SYNCED_TABLE_NAMES.map(
  (table) => `${table}:${Object.keys(TABLES[table].columns).sort().join(',')}`,
).join(';');
