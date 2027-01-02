export {
  type Exercise,
  METRIC_ALIASES,
  METRICS,
  type MetricIssue,
  type MetricSpec,
  type NormalizedMetrics,
  normalizeMetrics,
  parseQuantity,
  toSnakeKey,
} from '@avchetan/db';
export {
  ANSWER_PART_HEADINGS,
  type AnswerPart,
  type AnswerPartKind,
  answerParts,
} from './analysis/answer-parts';
export {
  type AskRequest,
  type AskResult,
  type AskSource,
  type AskStep,
  type AskTiming,
  ask,
} from './analysis/ask';
export {
  type BriefText,
  briefNotes,
  briefTextSchema,
  ON_SCREEN_HEADING,
  ON_SCREEN_LABEL,
  type ParsedBrief,
  parseBriefNotes,
} from './analysis/brief-notes';
export {
  BRIEF_ENABLED_SETTING,
  BRIEF_FAILURE_SETTING,
  BRIEF_TIME_SETTING,
  type BriefFailure,
  type BriefMaker,
  type BriefRunner,
  type BriefRunnerDeps,
  type BriefSettings,
  briefFailureSchema,
  createBriefRunner,
  DEFAULT_BRIEF_TIME,
  dueBriefDays,
  loadBriefFailure,
  loadBriefSettings,
  localTimeSchema,
  saveBriefFailure,
  saveBriefSettings,
} from './analysis/brief-schedule';
export {
  collectBriefFacts,
  DAILY_BRIEF_KIND,
  DAILY_BRIEF_TITLE,
  dailyBriefId,
  entriesSinceBrief,
  findDailyBrief,
  isDailyBrief,
  type MakeBriefRequest,
  type MakeBriefResult,
  makeDailyBrief,
} from './analysis/daily-brief';
export type { Candidate, WeekChange, WeekTotals } from './analysis/patterns';
export { isFrictionTag, mayReadPrivate } from './analysis/review-rules';
export type { SearchHistory } from './analysis/tools';
export {
  bucketTrend,
  TREND_RANGE_LABELS,
  TREND_RANGES,
  type Trend,
  type TrendAxis,
  type TrendBar,
  type TrendBucket,
  type TrendPoint,
  type TrendRange,
  type TrendSlot,
  type TrendWindow,
  trendAxis,
  trendAxisFor,
  trendBarLabel,
  trendBarTitle,
  trendMax,
  trendSummaryText,
  trendValueText,
  trendWindow,
} from './analysis/trends';
export {
  findWeeklyReview,
  isSunday,
  isWeeklyReview,
  type MakeReviewResult,
  makeWeeklyReview,
  reviewFindings,
  reviewReading,
  sundayOf,
  WEEKLY_REVIEW_KIND,
  type WeekSummary,
  weekCandidates,
  weekChangesText,
  weeklyReviewId,
  weekSummary,
  weekTotalsText,
} from './analysis/weekly-review';
export {
  type Appearance,
  DEFAULT_DEVICE_APPEARANCE,
  type DeviceAppearance,
  loadAppearance,
  saveDeviceAppearance,
  shownLayout,
  shownScheme,
  shownTheme,
  THEME_PREFERENCE,
} from './appearance/appearance';
export { type ColourEditor, colourEditor } from './appearance/colour-editor';
export {
  COLOURS_PREFERENCE,
  type Colours,
  type DeviceColours,
  loadColours,
  saveDeviceColours,
  shownColours,
  shownPalette,
  withThemeColours,
} from './appearance/colours';
export { buildCaptureInput } from './capture';
export {
  ASK_PREFIX,
  CAPTURE_MODE_BADGES,
  CAPTURE_MODES,
  type CaptureMode,
  captureMode,
} from './commands/capture-mode';
export {
  type CommandOutcome,
  type CommandPlan,
  isSharedCommand,
  type PlannedRun,
  planSharedCommand,
  rememberCapture,
  SHARED_COMMANDS,
  type SharedCommandDeps,
  type SharedCommandName,
  type SyncOutcome,
} from './commands/handlers';
export { type CommandReading, interpretCommand } from './commands/interpret';
export {
  COMMANDS_ALIASES_SETTING,
  COMMANDS_EXAMPLES_SETTING,
  COMMANDS_LEARN_SETTING,
  type CommandLearning,
  forgetCommandAlias,
  forgetCommandExample,
  type LearnedCommandExample,
  learnFromReading,
  loadCommandLearning,
  MAX_COMMAND_EXAMPLES,
  saveCommandLearn,
} from './commands/learning';
export { matchOpenTask, type TaskMatch } from './commands/match';
export { type OpenDeps, planOpen, planPage, planPageWords } from './commands/open';
export {
  type AppPlatformName,
  editDistance,
  PAGES,
  type PageId,
  type Place,
  placeWords,
  rankPlaces,
} from './commands/pages';
export {
  type CommandAliases,
  captureText,
  isCommand,
  type ParsedCommand,
  parseCommand,
} from './commands/parse';
export { planDayCommand } from './commands/plan-day';
export { type CommandSuggestion, rankCommands, rankSuggestions } from './commands/rank';
export {
  BUILT_IN_ALIASES,
  COMMAND_NAMES,
  COMMANDS,
  type CommandName,
  isCommandName,
  LOCK_FREE_COMMANDS,
  opensPage,
} from './commands/registry';
export { confirmKey } from './commands/taught/confirm';
export { STEP_CHOICES, stepText } from './commands/taught/describe';
export {
  type CommandCheck,
  type CommandDraft,
  checkCommand,
  newShow,
  newStep,
} from './commands/taught/draft';
export { findTaught, planTaught } from './commands/taught/plan';
export { MAX_SHOWN, type ShownList } from './commands/taught/show';
export type { TaughtDeps } from './commands/taught/steps';
export { createUndoStack, MAX_UNDO, type UndoEntry, type UndoStack } from './commands/undo';
export {
  type ConflictLine,
  type ConflictNotice,
  describeConflict,
  loadConflictNotices,
} from './conflicts/describe';
export {
  type ClipboardRead,
  clipboardFields,
  clipboardForPrompt,
  clipboardOf,
  clipboardReadSchema,
  cutUtf8,
  type DockClipboard,
  filterClipboard,
  MAX_CLIPBOARD_BYTES,
  PROMPT_CLIPBOARD_BYTES,
} from './context/clipboard';
export {
  checkRecognitionWords,
  isRecognitionRule,
  MAX_RECOGNITION_WORD,
  MIN_RECOGNITION_WORD,
  parseRecognitionWords,
  planRecognitionWords,
  type RecognitionRuleInput,
  recognitionWordsOf,
} from './context/recognition-words';
export {
  appMatches,
  type ContextRuleInput,
  matchRules,
  parseTitlePattern,
  type RuleMatch,
  ruleMatchesOf,
  ruleMatchSchema,
  ruleOutcome,
  type TitlePattern,
} from './context/rules';
export {
  CONTEXT_PAUSE_MINUTES,
  CONTEXT_SETTINGS,
  loadContextSettings,
  pauseEnd,
  saveContextSettings,
} from './context/settings';
export {
  BROWSER_APPS,
  type ContextSettings,
  contextSettingsSchema,
  DEFAULT_CONTEXT_SETTINGS,
  DEFAULT_DENY_LIST,
  displayAppName,
  type EntryWindowContext,
  filterContext,
  isBrowser,
  isDenied,
  isPaused,
  MAX_WINDOW_TITLE,
  type WindowContext,
  windowContextOf,
  windowContextSchema,
} from './context/window-context';
export { askQuestion } from './device/ask-question';
export {
  type BriefMakerDeps,
  createDeviceBriefMaker,
  type DeviceBriefMaker,
} from './device/brief-maker';
export type { DeviceDeps } from './device/device-deps';
export type { DeviceWords, HubClient } from './device/hub-client';
export { readPlanWords } from './device/plan-words';
export { readCommand } from './device/read-command';
export { teach } from './device/teach';
export {
  createTimeZoneCache,
  loadTimeZone,
  localToday,
  saveTimeZone,
  type TimeZoneCache,
} from './device/time-zone';
export {
  DETAILED_LOG_SETTING,
  loadDetailedLogUntil,
  startDetailedLog,
  stopDetailedLog,
} from './diagnostics/detailed-log';
export {
  type EmbeddingModel,
  type EmbeddingSource,
  embeddingText,
  embedTexts,
} from './embeddings/embed';
export {
  chooseExamples,
  LEARN_FROM_CORRECTIONS_SETTING,
  loadLearnFromCorrections,
  MAX_EXAMPLES,
  renderExample,
  saveLearnFromCorrections,
} from './extraction/corrections';
export { type DayHint, dayHints } from './extraction/date-check';
export {
  EXTRACTION_PROMPT_VERSION,
  type ExtractionOptions,
  extractRawLog,
  processRawLog,
} from './extraction/extract';
export { MAX_ATTEMPTS } from './extraction/failure-policy';
export {
  buildExtractionInput,
  type ChoreChoice,
  type ExtractionInput,
  type ExtractionVocabulary,
  loadOpenChores,
  loadVocabulary,
} from './extraction/input';
export { keptOnReorganize, type OrganizedItem } from './extraction/kept-edits';
export {
  LLM_MAY_CREATE_SETTING,
  type LlmMayCreate,
  llmMayCreateSchema,
  normalizeExtraction,
} from './extraction/normalize';
export {
  type ClaimOptions,
  createPendingProcessor,
  type PendingProcessor,
  type PendingProcessorDeps,
} from './extraction/pending-processor';
export { waitsForLocalAi } from './extraction/private';
export { MOVED_DAYS_SETTING, recheckMovedDaysOnce } from './extraction/recheck-moved-days';
export { RECHECK_SETTING, recheckOlderEntriesOnce } from './extraction/recheck-older';
export { type ExtractionResult, extractionResultSchema } from './extraction/schema';
export {
  ANALYSIS_MODE_SETTING,
  ANALYSIS_MODES,
  type AnalysisMode,
  EXTRACTION_MODE_SETTING,
  type ExtractionSettings,
  loadAnalysisMode,
  loadAnalysisModel,
  loadExtractionMode,
  loadExtractionSettings,
  MODEL_SLOTS_SETTING,
  saveAnalysisMode,
  saveExtractionMode,
} from './extraction/settings';
export {
  generateStructured,
  type LlmDeps,
  type LlmRun,
  type StructuredRequest,
  type StructuredResult,
} from './llm/generate-structured';
export { llmDepsFor } from './llm/llm-deps';
export { testModel } from './llm/test-model';
export {
  checkDeviceModels,
  type DeviceModelUse,
  deviceModelRows,
} from './models/device-check';
export {
  findSpeechModel,
  MODEL_PRESETS,
  type ModelPreset,
  modelPresetSchema,
  SPEECH_MODELS,
  type SpeechModel,
  speechModelSchema,
} from './models/presets';
export {
  hasApiKey,
  loadSlotModel,
  type ModelSlot,
  removeApiKey,
  saveSlotModel,
  testDraftModel,
} from './models/slots';
export { type ParsedCapture, parseCaptureText } from './normalize/capture-text';
export type { DayCategory } from './normalize/day-summary';
export {
  calendarDots,
  dayCategories,
  dayCategoryText,
  durationText,
} from './normalize/day-summary';
export {
  applyMetricRows,
  METRIC_CHOICES,
  type MetricChoice,
  type MetricEditResult,
  type MetricRow,
  type MetricRowProblem,
  metricChoice,
  metricChoicesFor,
  metricRows,
  nextMetricKey,
} from './normalize/metric-edit';
export {
  formatMetricAmount,
  type MetricSums,
  type MetricTotal,
  type MetricTotalKind,
  metricLabel,
  metricTotalKind,
  metricTotalText,
  metricUnit,
  topMetricTotals,
} from './normalize/metric-totals';
export { exerciseLines, metricsText } from './normalize/metrics-display';
export { normalizeTagPath, normalizeTagSegment, singularize } from './normalize/tags';
export * from './planner/day-hours';
export * from './planner/draft';
export * from './planner/draft-view';
export { interpretPlan } from './planner/interpret';
export * from './planner/lengths';
export { planMinute, planTime } from './planner/minutes';
export { notInPlan } from './planner/not-in-plan';
export * from './planner/page';
export * from './planner/place';
export { planBriefText } from './planner/plan-brief';
export { replanDraft } from './planner/replan';
export * from './planner/request';
export {
  editLine,
  type ScheduleDraft,
  type ScheduleFields,
  type ScheduleSource,
  startSchedule,
  tickLine,
} from './planner/schedule';
export { type ScheduleRow, scheduleToSave, viewSchedule } from './planner/schedule-view';
export * from './planner/settings';
export * from './planner/texts';
export { planSpan, planTimetable, type TimetableRow } from './planner/timetable';
export { tookMinutes } from './planner/took';
export type { ModelContext, ProviderAdapter } from './providers/adapter';
export {
  extractionChain,
  LLM_PROVIDERS,
  type LlmProvider,
  type ModelConfig,
  type ModelSlots,
  modelConfigSchema,
  modelSlotsSchema,
} from './providers/config';
export { LLM_ERROR_CODES, type LlmErrorCode, toLlmError } from './providers/errors';
export { checkModels, type ModelCheckDeps } from './providers/model-check';
export {
  listOllamaModels,
  missingOllamaModels,
  type OllamaModels,
  ollamaRoot,
  type PullProgress,
  pullOllamaModel,
  someModelAnswers,
} from './providers/ollama-models';
export {
  apiKeySecretName,
  createEmbeddingModel,
  createModel,
  PROVIDER_ADAPTERS,
  type ProviderDeps,
} from './providers/registry';
// The screens' queries, shared by both apps (queries/days.ts).
export * from './queries/brief';
export * from './queries/collections';
export * from './queries/day-plan';
export * from './queries/days';
export * from './queries/people';
export * from './queries/screen-goals';
export * from './queries/screen-time';
export * from './queries/search';
export * from './queries/trends';
export {
  CHORE_EVENING_SETTING,
  type ChoreEveningNotice,
  type ChoreEveningSettings,
  type CoverageRoutine,
  coverageIsBare,
  coverageText,
  type DayCoverage,
  DEFAULT_CHORE_EVENING_TIME,
  dayChores,
  dayCoverage,
  describeReminder,
  describeRoutine,
  draftFromRule,
  dueRings,
  findStarter,
  instantAt,
  loadChoreEveningSettings,
  loadRingSetting,
  loadRings,
  newRuleDraft,
  openChores,
  PC_LATE_LIMIT_MS,
  PLAN_RING_PREFIX,
  parseChoreEveningSettings,
  planChoreEvening,
  planReminders,
  REMINDERS_AHEAD,
  type ReminderNotice,
  type ReminderRow,
  RING_SETTING,
  type Ring,
  ROUTINE_STARTERS,
  type RoutineStarter,
  type RuleDraft,
  type RuleFromDraft,
  reminderDraft,
  reminderInstant,
  reminderNotice,
  ruleFromDraft,
  SMALL_THINGS_SHARE,
  saveChoreEveningSettings,
  saveRingSetting,
  starterFields,
  TASK_RING_PREFIX,
} from './routines';
// Screen time: sessions from the PC's collector into hours and focus blocks (v0.8.0).
export * from './screen-time';
export {
  DATE_PRESET_LABELS,
  DATE_PRESETS,
  type DatePreset,
  type DateRange,
  presetRange,
} from './search/date-range';
export {
  choiceIsSet,
  type FilterChoice,
  NO_FILTERS,
  toSearchFilters,
} from './search/filters';
export { captureEntry } from './shortcuts/capture';
export {
  checkShortcut,
  type ShortcutCheck,
  type ShortcutDraft,
  type ShortcutProblems,
  shortcutDraft,
  withRows,
} from './shortcuts/draft';
export {
  loadShortcuts,
  matchShortcut,
  type Shortcut,
  type ShortcutMatch,
  shortcutText,
} from './shortcuts/match';
export { loadTaught, type TaughtItem } from './shortcuts/taught-list';
export { TASK_GROUP_TITLES } from './tasks/task-groups';
export { type TeachDraft, teachDraft } from './teach/draft';
export { interpretTeach } from './teach/interpret';
export { needsWords, type Tried, type TryDeps, tryRecipe } from './teach/try-recipe';
export {
  checkForNewVersion,
  hideNewVersion,
  loadNewVersion,
  NEW_VERSION_CHECK_SETTING,
  type NewVersion,
  setNewVersionCheck,
} from './updates/new-version';
export {
  clearUsageCounts,
  createUsageCounter,
  setUsageCounting,
  USAGE_COUNT_SETTING,
  USAGE_KEPT_DAYS,
  type UsageCounter,
} from './usage/counter';
export { type UsageCommand, type UsagePage, usedCommand } from './usage/names';
export { USAGE_SHOWN_DAYS, type UsageSection, whatYouUse } from './usage/what-you-use';
export {
  DEFAULT_VOICE_SETTINGS,
  insertDictation,
  loadVoiceSettings,
  SPEECH_LOCALES,
  type SpeechLocale,
  saveVoiceSettings,
  VOICE_SETTINGS,
  type VoiceSettings,
  voiceSettingsSchema,
  WHISPER_LANGUAGES,
  type WhisperLanguage,
} from './voice/settings';
export {
  isWriteName,
  runWrite,
  WRITE_ACTIONS,
  type WriteArgs,
  type WriteContext,
  type WriteName,
  type WriteResult,
} from './writes/actions';
export { type PlanUndo, planUndoSchema } from './writes/plan-actions';
export { type ScheduleUndo, scheduleUndoSchema } from './writes/schedule-actions';
