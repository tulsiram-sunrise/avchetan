import type { RawLogSource } from '@avchetan/db';
import type { ClientStore } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';
import type { z } from 'zod';

/** What a write needs from the device it runs on. */
export type WriteContext = {
  store: ClientStore;
  /** The device's local date: finishing a repeating task makes the next one, never before it. */
  today: () => LocalDate | Promise<LocalDate>;
  /** How an edited entry is saved again: `desktop_text` or `mobile_text`. */
  textSource: RawLogSource;
};

export type WriteAction<S extends z.ZodType, R> = {
  args: S;
  run: (context: WriteContext, args: z.output<S>) => Promise<R>;
};

/** One write: its arguments' schema (checked first, they may come over IPC) and what it does. */
export const action = <S extends z.ZodType, R>(
  args: S,
  run: WriteAction<S, R>['run'],
): WriteAction<S, R> => ({ args, run });
