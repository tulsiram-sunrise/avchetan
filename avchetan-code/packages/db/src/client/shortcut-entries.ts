import { and, isNull, lt, notLike, or } from 'drizzle-orm';
import { rawLogs } from '../schema/sqlite/tables';

/**
 * `extraction_model` of an entry a capture shortcut filled in: this and the recipe's ID (ADR-0044).
 * No model read it, so edits to it teach nothing and a newer prompt has nothing to read better.
 */
export const SHORTCUT_MODEL_PREFIX = 'shortcut:';

const notFromShortcut = () =>
  or(
    isNull(rawLogs.extractionModel),
    notLike(rawLogs.extractionModel, `${SHORTCUT_MODEL_PREFIX}%`),
  );

/** Entries whose corrections may become examples: a model made them and none was forgotten. */
export const mayTeach = () => and(isNull(rawLogs.exampleForgottenAt), notFromShortcut());

/** Entries a model organized with a prompt older than `version`. */
export const organizedBefore = (version: number) =>
  and(
    notFromShortcut(),
    or(isNull(rawLogs.extractionVersion), lt(rawLogs.extractionVersion, version)),
  );
