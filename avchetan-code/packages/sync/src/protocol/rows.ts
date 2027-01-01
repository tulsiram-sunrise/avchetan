import {
  appIconPngSchema,
  type ColumnSpec,
  freeHoursWireSchema,
  MAX_PLAN_ITEM_MIN,
  MAX_PLAN_MIN,
  preferenceKeySchema,
  preferenceValueSchema,
  recipeBodyWireSchema,
  SYNCED_TABLE_NAMES,
  TABLES,
  type TableName,
} from '@avchetan/db';
import { isUtcInstant, isValidLocalDate, isValidLocalTime } from '@avchetan/shared';
import { z } from 'zod';

const camelCase = (column: string) =>
  column.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/**
 * An enum value from any version of the app: a newer one may send a value this one doesn't
 * know yet, which passes on and is narrowed where it is read (ADR-0032). Enum values are always
 * lowercase snake_case (docs/conventions/naming.md), so anything else is a bad row.
 */
export const wireEnumSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, 'Expected an enum value');

function baseSchema(spec: ColumnSpec): z.ZodType {
  if (spec.enum) return wireEnumSchema;
  switch (spec.type) {
    case 'uuid':
      return z.uuid();
    case 'text':
      return z.string();
    case 'instant':
      return z.string().refine(isUtcInstant, 'Expected a UTC instant');
    case 'local_date':
      return z.string().refine(isValidLocalDate, 'Expected YYYY-MM-DD');
    case 'bool':
      return z.boolean();
    case 'json':
      return z.json();
    case 'int':
    case 'bigint':
      return z.int();
    case 'real':
      return z.number();
    // Server-only tables never sync; listed so a vector column on a synced table would be checked.
    case 'vector':
      return z.array(z.number());
  }
}

/** Columns with a tighter check than their logical type, keyed `table.column`. */
const COLUMN_SCHEMAS: Record<string, z.ZodType> = {
  // Any object: a newer app's rule passes on, and a rule this app can't read makes no days
  // (routineRule, ADR-0032). Rules typed in are still checked strictly (ADR-0030).
  'routines.repeat_rule': z.record(z.string(), z.json()),
  'routines.window_start': z.string().refine(isValidLocalTime, 'Expected HH:MM'),
  'routines.window_end': z.string().refine(isValidLocalTime, 'Expected HH:MM'),
  'screen_buckets.hour': z.int().min(0).max(23),
  'screen_buckets.active_sec': z.int().nonnegative(),
  'screen_buckets.switch_count': z.int().nonnegative(),
  'screen_buckets.max_streak_sec': z.int().nonnegative(),
  // A folder, solution or design file name (ADR-0039); the writer keeps it to 60 characters.
  'screen_buckets.context_name': z.string().max(60),
  'screen_days.active_sec': z.int().nonnegative(),
  'screen_days.evening_sec': z.int().nonnegative(),
  'screen_days.morning_sec': z.int().nonnegative(),
  'screen_days.switch_count': z.int().nonnegative(),
  'screen_days.max_streak_sec': z.int().nonnegative(),
  'screen_days.context_name': z.string().max(60),
  'focus_blocks.active_sec': z.int().nonnegative(),
  // Any small JSON: each key's own schema reads it, so a newer device's value passes on (ADR-0040).
  'preferences.key': preferenceKeySchema,
  'preferences.value': preferenceValueSchema,
  // A small 48 px PNG, or nothing once deleted (ADR-0041).
  'app_icons.app': z.string().max(260),
  'app_icons.png': z.union([z.literal(''), appIconPngSchema]),
  'app_icons.content_hash': z.string().max(64),
  // Subject, devices and direction pass on unknown values like every enum (ADR-0042).
  'screen_goals.app': z.string().max(260),
  'screen_goals.app_name': z.string().max(260),
  'screen_goals.minutes': z.int().min(1).max(1440),
  // A name or step from a newer device passes on; this one doesn't run it (ADR-0044).
  'recipes.name': z.string().min(1).max(64),
  'recipes.body': recipeBodyWireSchema,
  // Minutes of a day plan (ADR-0046).
  'day_plans.free_hours': freeHoursWireSchema,
  'plan_items.start_min': z.int().min(0).max(MAX_PLAN_MIN),
  'plan_items.length_min': z.int().min(1).max(MAX_PLAN_ITEM_MIN),
  'plan_items.actual_min': z.int().min(1).max(MAX_PLAN_ITEM_MIN),
};

/**
 * A missing nullable field reads as null, so an older client that doesn't know a newly added
 * column can still push; one marked `keepWhenMissing` stays missing, so the stored value is kept.
 * Likewise a missing column with a default takes it.
 */
function fieldSchema(base: z.ZodType, spec: ColumnSpec): z.ZodType {
  if (spec.keepWhenMissing) return base.nullable().optional();
  if (spec.nullable) return base.nullable().default(null);
  return spec.default === undefined ? base : base.default(spec.default);
}

function rowSchema(table: TableName) {
  const fields = Object.entries(TABLES[table].columns as Record<string, ColumnSpec>).map(
    ([name, spec]) => {
      const base = COLUMN_SCHEMAS[`${table}.${name}`] ?? baseSchema(spec);
      return [camelCase(name), fieldSchema(base, spec)] as const;
    },
  );
  return z.object(Object.fromEntries(fields));
}

/**
 * One wire schema per synced table, built from the column spec so they can't drift from the
 * database. Unknown fields are dropped, so an older client tolerates a newer server, and missing
 * nullable fields become null (or stay out, see `fieldSchema`), so a newer server accepts an older
 * client.
 */
export const SYNCED_ROW_SCHEMAS = Object.fromEntries(
  SYNCED_TABLE_NAMES.map((table) => [table, rowSchema(table)]),
) as Record<string, ReturnType<typeof rowSchema>>;

export function isSyncedTable(table: string): boolean {
  return Object.hasOwn(SYNCED_ROW_SCHEMAS, table);
}
