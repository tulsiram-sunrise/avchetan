/** Client (SQLite) entry point: `@avchetan/db/sqlite`. */
export { type ApplyResult, applyRemoteChanges, type RemoteChange } from './client/apply-remote';
export {
  BACKUPS_KEPT,
  backupFileName,
  backupsToPrune,
  backupTag,
  type DailyBackupOptions,
  startDailyBackups,
} from './client/backup';
export {
  BACKUP_FOLDER,
  BACKUP_FOLDER_PROBLEM,
  BACKUP_FOLDER_PROBLEMS,
  type BackupFolder,
  type BackupFolderProblem,
  type BackupFolderState,
  backUpWithFolder,
  backupFolderSchema,
  loadBackupFolder,
  saveBackupFolder,
} from './client/backup-folder';
export type {
  Collection,
  CollectionMetric,
  CollectionSummary,
} from './client/collections';
export {
  CONFLICT_COLUMNS,
  type Conflict,
  type ConflictField,
  type ConflictTable,
  changedFields,
  type FieldChange,
  isConflictTable,
} from './client/conflicts';
export {
  type ClientDatabase,
  type ClientDb,
  type ClientSchema,
  createClientDatabase,
  type SqliteExecutor,
  type Tx,
} from './client/database';
export {
  collectExport,
  type DataExport,
  EXPORT_FORMAT,
  EXPORT_VERSION,
  type ExportFile,
  type ExportKind,
  exportFiles,
  exportFolderName,
  toCsv,
} from './client/export';
export {
  DAY_COVERAGE_SETTING,
  getSyncState,
  insertLlmRun,
  loadDayCoverage,
  loadOverdueOpen,
  type NewLlmRun,
  OVERDUE_OPEN_SETTING,
  type SyncStateKey,
  saveDayCoverage,
  saveOverdueOpen,
  setSyncState,
} from './client/local';
export { compareVersions, type RowVersion } from './client/lww';
export {
  ackOutbox,
  listOutbox,
  type OutboxEntry,
  type OutboxPosition,
  outboxKey,
} from './client/outbox';
export type {
  DuplicatePair,
  EntitySummary,
  PersonDetail,
  PersonSummary,
  PromiseDirection,
  PromiseItem,
  PromiseLink,
  PromiseStatus,
} from './client/people';
export * as people from './client/people';
export type { DataScope } from './client/privacy';
export type {
  CorrectedActivity,
  CorrectedEntry,
  CorrectedItem,
  CorrectedTask,
  DayTasks,
  MonthDay,
  RawLogCursor,
  RawLogDetail,
  TaskGroup,
} from './client/queries';
export * as queries from './client/queries';
export { LIST_PAGE, TASK_GROUPS } from './client/queries';
export type { Activity, ActivityEdit, NewActivity } from './client/repos/activities';
export { type AppIcon, appIconId } from './client/repos/app-icons';
export {
  type Category,
  SEED_CATEGORIES,
  type SeedCategorySlug,
  seedCategoryId,
} from './client/repos/categories';
export type { ContextRule, ContextRuleFields } from './client/repos/context-rules';
export {
  type DayPlan,
  dayPlanId,
  type PlanBefore,
  type PlanChange,
  type PlanItem,
  type PlanItemFields,
  type PlannedItem,
  type PlanOnDay,
  planBeforeSchema,
  planItemDone,
  planItemFieldsSchema,
  planItemTitle,
} from './client/repos/day-plans';
export {
  type Entity,
  type EntityMention,
  isUnnamedPerson,
  normalizeEntityName,
  PROMISE_ROLES,
  type PromiseRole,
} from './client/repos/entities';
export {
  CATEGORY_SUGGESTIONS_SETTING,
  type CategoryProposal,
  type ExtractionPlan,
  type MentionTarget,
  NEW_CATEGORY,
  type PlannedActivity,
  type PlannedChoreTick,
  type PlannedEntity,
  type PlannedTask,
} from './client/repos/extraction';
export {
  definePreference,
  type Preference,
  preferenceId,
} from './client/repos/preferences';
export type { Project } from './client/repos/projects';
export type { CaptureInput, RawLog } from './client/repos/raw-logs';
export {
  type Recipe,
  type RecipeFields,
  recipeFieldsSchema,
  recipeId,
} from './client/repos/recipes';
export {
  type RoutineFields,
  routineHoldsTasks,
  starterRoutineId,
} from './client/repos/routine-fields';
export {
  madeDayVersion,
  type Routine,
  type RoutineDay,
  type RoutineOnDay,
  routineDayId,
  routineRule,
} from './client/repos/routines';
export {
  type ScreenGoal,
  type ScreenGoalFields,
  screenGoalFieldsSchema,
  screenGoalId,
} from './client/repos/screen-goals';
export {
  type FocusBlock,
  type FocusBlockFields,
  focusBlockFieldsSchema,
  focusBlockId,
  isHourRow,
  latePartsOf,
  type ScreenBucket,
  type ScreenDay,
  type ScreenIgnoredApp,
  type ScreenTimeAdd,
  type ScreenTimeRow,
  screenBucketId,
  screenDayId,
  screenIgnoredAppId,
  screenTimeAddSchema,
} from './client/repos/screen-time';
export {
  MAX_NIGHT_H,
  MIN_NIGHT_H,
  SLEEP_EVENT_KEY,
  type SleepEvent,
} from './client/repos/sleep';
export type { Tag, TagLink } from './client/repos/tags';
export {
  finishedDaysLate,
  isOpenTask,
  type NewTask,
  PROGRESS_MAX,
  PROGRESS_MIN,
  TASK_STATE_LABELS,
  type Task,
  type TaskEdit,
  type TaskState,
  taskState,
} from './client/repos/tasks';
export { type RoutineDaysOptions, startRoutineDays } from './client/routine-days';
export {
  aroundInstants,
  type EntryHit,
  filterLogs,
  type HighlightPart,
  hasFilters,
  highlightParts,
  instantRange,
  matchQuery,
  type SearchFilters,
  type SearchOptions,
  searchEntries,
  searchTasks,
  type TaskHit,
} from './client/search';
export type { ReadRow, SetAsideRow } from './client/set-aside';
export {
  defineSetting,
  defineSettingGroup,
  type Setting,
  type SettingGroup,
} from './client/settings';
export { SHORTCUT_MODEL_PREFIX } from './client/shortcut-entries';
export { type ClientStore, type OpenClientStoreOptions, openClientStore } from './client/store';
export {
  getById,
  insertSynced,
  insertSyncedRow,
  live,
  type NewRow,
  type RepoDeps,
  type Row,
  type RowPatch,
  SYNCED_TABLES,
  type SyncedTable,
  type SyncedTableName,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from './client/synced';
export type { TrendFilter, TrendKey, TrendOptions } from './client/trends';
export type { RowUsage } from './client/usage-counts';
export { sqliteMigrations } from './migrations/sqlite.generated';
export * from './schema/sqlite/tables';
