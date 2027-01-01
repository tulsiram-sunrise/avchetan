import * as S from './tables';

/** Synced tables by name on the server, for code that handles any of them. */
export const PG_SYNCED_TABLES = {
  raw_logs: S.rawLogs,
  categories: S.categories,
  projects: S.projects,
  activities: S.activities,
  tasks: S.tasks,
  tags: S.tags,
  entity_tags: S.entityTags,
  entities: S.entities,
  entity_mentions: S.entityMentions,
  context_rules: S.contextRules,
  routines: S.routines,
  routine_days: S.routineDays,
  screen_buckets: S.screenBuckets,
  screen_days: S.screenDays,
  focus_blocks: S.focusBlocks,
  screen_ignored_apps: S.screenIgnoredApps,
  preferences: S.preferences,
  app_icons: S.appIcons,
  screen_goals: S.screenGoals,
  recipes: S.recipes,
  day_plans: S.dayPlans,
  plan_items: S.planItems,
} as const;

export type PgSyncedTableName = keyof typeof PG_SYNCED_TABLES;
