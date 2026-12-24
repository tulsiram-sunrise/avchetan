import type { RawLog } from '@avchetan/db/sqlite';
import { localDate, localTime } from '@avchetan/shared';
import { z } from 'zod';

/** Limits, filters and citations the Ask tools share (tools.ts). */

export const MAX_ROWS = 5000;
/** Entries read for a dated word search, before each one's own date is checked. */
export const MAX_DATED_SEARCH = 500;
/** Search by meaning also looks this many days after the range: "last Tuesday I ran 5 km". */
export const WRITTEN_LATER_DAYS = 7;

/** Added to a result counted from the newest MAX_ROWS rows only, so the answer says so. */
export const cutNote = (cut: boolean) =>
  cut
    ? {
        onlyNewest: MAX_ROWS,
        note: `Only the newest ${MAX_ROWS} matching rows were read: say the real number may be higher.`,
      }
    : {};
export const DEFAULT_LIST = 30;
export const MAX_LIST = 100;
export const MAX_TEXT = 500;

export const date = z.string().describe('YYYY-MM-DD').optional();
export const filters = {
  category: z.string().optional().describe('Category slug from list_categories'),
  tag: z.string().optional().describe('Tag path; nested tags are included'),
  from: date,
  to: date,
};

export const clip = (text: string | null) => (text ? text.slice(0, MAX_TEXT) : null);

/**
 * When an entry was written, local to where it was written: `YYYY-MM-DD HH:MM`. Not when it
 * happened: the model decides that from the words ("now going to sleep", but not "ran this
 * morning"), as the prompt says. Stored times come with v0.5.0 (roadmap).
 */
export function savedAt(log: Pick<RawLog, 'capturedAt' | 'capturedTz'>): string {
  return `${localDate(log.capturedAt, log.capturedTz)} ${localTime(log.capturedAt, log.capturedTz)}`;
}

export const savedOf = (log: RawLog | undefined) => (log ? { saved: savedAt(log) } : {});

/**
 * Answers are shown as plain text. Models also write 【3】 and [1, 2], which become [3] [1] [2],
 * and **bold**, which would show its asterisks.
 */
export function normalizeCitations(text: string): string {
  return text
    .replaceAll('**', '')
    .replace(/[[【]\s*(\d+(?:\s*[,，]\s*\d+)*)\s*[\]】]/g, (_match, numbers: string) =>
      numbers
        .split(/\s*[,，]\s*/)
        .map((number) => `[${number}]`)
        .join(' '),
    );
}

/** Gives each source entry a short number for the model to cite as [3]. */
export function createCitations() {
  const numbers = new Map<string, number>();
  return {
    numberOf(rawLogId: string): number {
      const known = numbers.get(rawLogId);
      if (known) return known;
      numbers.set(rawLogId, numbers.size + 1);
      return numbers.size;
    },
    /** Removes citations nothing was ever numbered with: a model sometimes cites a total. */
    withoutInvented(answer: string): string {
      const known = new Set(numbers.values());
      return answer.replace(/\s*\[(\d+)\]/g, (citation, number) =>
        known.has(Number(number)) ? citation : '',
      );
    },
    /** Log IDs for the numbers really found in `answer`. */
    citedIn(answer: string): { number: number; rawLogId: string }[] {
      const used = new Set(
        [...normalizeCitations(answer).matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])),
      );
      return [...numbers]
        .filter(([, number]) => used.has(number))
        .map(([rawLogId, number]) => ({ number, rawLogId }));
    },
  };
}
export type Citations = ReturnType<typeof createCitations>;

/**
 * Search by meaning on the hub (`POST /v2/search`): raw log IDs, closest first, or `null` when
 * the hub can't be reached or has search off. Apps pass it; without it the tool isn't offered.
 */
export type SearchHistory = (input: {
  query: string;
  /** Bounds on when entries were saved (instants), when the question names dates. */
  from?: string | undefined;
  to?: string | undefined;
}) => Promise<{ rawLogId: string }[] | null>;
