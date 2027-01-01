import { addDays, daysBetween, type LocalDate, type Weekday, weekdayOf } from '@avchetan/shared';

/**
 * Checks the dates a model gave against the day words in the entry (feature audit bug 5):
 * "by Friday" written on a Sunday must be a Friday. Small models pick the wrong line of the
 * date table now and then; the app can tell. Conservative on purpose: a date the model left
 * out is never added, and a date is changed only when the words point to one day.
 */

/** A day the entry names: relative words, or a weekday ("next Friday" when `next`). */
export type DayWord =
  | { kind: 'today' | 'tomorrow' | 'day_after' | 'yesterday' }
  | { kind: 'weekday'; weekday: Weekday; next: boolean };

const WEEKDAY_NAMES: Record<string, Weekday> = {
  monday: 'monday',
  tuesday: 'tuesday',
  wednesday: 'wednesday',
  thursday: 'thursday',
  friday: 'friday',
  saturday: 'saturday',
  sunday: 'sunday',
  // Hindi in Latin letters and in Devanagari, as people write Hinglish.
  somvar: 'monday',
  mangalvar: 'tuesday',
  budhvar: 'wednesday',
  guruvar: 'thursday',
  shukravar: 'friday',
  shanivar: 'saturday',
  ravivar: 'sunday',
  सोमवार: 'monday',
  मंगलवार: 'tuesday',
  बुधवार: 'wednesday',
  गुरुवार: 'thursday',
  शुक्रवार: 'friday',
  शनिवार: 'saturday',
  रविवार: 'sunday',
};

const WORD = /[\p{L}\p{M}]+/gu;

/** The day words in a text, in order. "kal" is left out: it means yesterday or tomorrow. */
export function dayWords(text: string): DayWord[] {
  const words = (text.toLowerCase().match(WORD) ?? []) as string[];
  const found: DayWord[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] as string;
    const before = words[index - 1];
    if (word === 'tomorrow') {
      const dayAfter = before === 'after' && words[index - 2] === 'day';
      found.push({ kind: dayAfter ? 'day_after' : 'tomorrow' });
    } else if (word === 'today' || word === 'tonight') found.push({ kind: 'today' });
    else if (word === 'yesterday') found.push({ kind: 'yesterday' });
    else {
      const weekday = WEEKDAY_NAMES[word];
      if (weekday) found.push({ kind: 'weekday', weekday, next: before === 'next' });
    }
  }
  return found;
}

const sameWord = (a: DayWord, b: DayWord) => JSON.stringify(a) === JSON.stringify(b);

/** Where a word points for something still to do: the date it means, or null if not ahead. */
function futureDate(word: DayWord, today: LocalDate): LocalDate | null {
  switch (word.kind) {
    case 'today':
      return today;
    case 'tomorrow':
      return addDays(today, 1);
    case 'day_after':
      return addDays(today, 2);
    case 'yesterday':
      return null;
    case 'weekday': {
      for (let offset = word.next ? 1 : 0; offset < 14; offset += 1) {
        const date = addDays(today, offset);
        if (weekdayOf(date) === word.weekday) return date;
      }
      return null;
    }
  }
}

/** Where a word points for something done: the date it means, or null if not behind. */
function pastDate(word: DayWord, today: LocalDate): LocalDate | null {
  switch (word.kind) {
    case 'today':
      return today;
    case 'yesterday':
      return addDays(today, -1);
    case 'tomorrow':
    case 'day_after':
      return null;
    case 'weekday': {
      if (word.next) return null;
      for (let offset = 0; offset > -7; offset -= 1) {
        const date = addDays(today, offset);
        if (weekdayOf(date) === word.weekday) return date;
      }
      return null;
    }
  }
}

/** Whether the model's date fits the word ("next Friday" may be either of two Fridays). */
function fits(word: DayWord, date: LocalDate, today: LocalDate, ahead: boolean): boolean {
  if (word.kind !== 'weekday') {
    return date === (ahead ? futureDate(word, today) : pastDate(word, today));
  }
  const offset = daysBetween(today, date);
  return (
    weekdayOf(date) === word.weekday &&
    (ahead ? offset >= 0 && offset < 14 : offset <= 0 && offset > -7)
  );
}

/** Words of three letters or more, for matching an item to the part of the entry it came from. */
const contentWords = (text: string) =>
  new Set(((text.toLowerCase().match(WORD) ?? []) as string[]).filter((word) => word.length > 2));

const clausesOf = (entry: string) =>
  entry.split(/[,.;!?\n]+|\s(?:and|but|then|also)\s/i).filter((clause) => clause.trim() !== '');

/** Words that say nothing of their own beside a day: "last Thursday", "On Friday evening". */
const BESIDE_A_DAY = new Set(
  'the last this next past coming morning afternoon evening night'.split(' '),
);

/** A clause that only names a day, as in "On Thursday, I ran 5 km": it dates what follows. */
const isOnlyADay = (clause: string) =>
  dayWords(clause).length > 0 &&
  [...contentWords(clause)].every((word) => dayWords(word).length > 0 || BESIDE_A_DAY.has(word));

/**
 * The entry's words for an item whose own part names no day. A weekday said of something else
 * ("met Priya, slides by Monday") may lie ahead or behind, so it doesn't date this item.
 */
function wordsElsewhere(clause: string, entry: string): DayWord[] {
  // This part has a date of its own ("pay rent on the 12th"), which the model read.
  if (OTHER_DAY_HINTS.test(clause)) return [];
  const clauses = clausesOf(entry);
  if (clauses.length < 2) return dayWords(entry);
  const unclear = clauses.some(
    (each) => !isOnlyADay(each) && dayWords(each).some((word) => word.kind === 'weekday'),
  );
  return unclear ? [] : dayWords(entry);
}

/** A weekday still to come, whatever the sentence around it: "by Monday", "due on Friday". */
const WEEKDAY_AHEAD = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:by|before|until|till|due|for|coming)\\s+(?:on\\s+)?(?:${Object.keys(WEEKDAY_NAMES).join('|')})(?![\\p{L}\\p{M}])`,
  'giu',
);

/**
 * The part of the entry an item came from: the clause sharing the most words with its title
 * ("Send quarterly report to Meera" ← "Need to send the quarterly report to Meera by Friday"),
 * or '' when no clause clearly does. Lets "by Friday" and "tomorrow" in one entry each go to
 * their own task.
 */
function clauseFor(own: string, entry: string): string {
  const title = contentWords(own);
  if (title.size === 0) return '';
  const scored = clausesOf(entry)
    .map((clause) => {
      const words = contentWords(clause);
      return { clause, score: [...title].filter((word) => words.has(word)).length };
    })
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best || best.score < 2 || (next && next.score === best.score)) return '';
  return best.clause;
}

/**
 * The date to keep for an item. `own` is the item's title and notes; `entry` the whole entry.
 * Words in the item decide first; otherwise the entry's, when they point to a single day.
 */
export function checkDate(options: {
  date: LocalDate | null;
  own: string;
  entry: string;
  today: LocalDate;
  /** True for a task's due date, false for when an activity happened. */
  ahead: boolean;
}): LocalDate | null {
  const { date, today, ahead } = options;
  if (date === null) return null;
  const meaning = (word: DayWord) => (ahead ? futureDate(word, today) : pastDate(word, today));
  const relevant = (found: DayWord[]) =>
    found
      .filter((word) => meaning(word) !== null)
      .filter((word, index, all) => all.findIndex((other) => sameWord(other, word)) === index);
  const readable = (text: string) => (ahead ? text : text.replace(WEEKDAY_AHEAD, ' '));

  const entry = readable(options.entry);
  const clause = clauseFor(options.own, entry);
  const own = relevant(dayWords(readable(options.own)));
  const beside = own.length > 0 ? own : relevant(dayWords(clause));
  const words = beside.length > 0 ? beside : relevant(wordsElsewhere(clause, entry));
  if (words.length === 0) return date;
  if (words.some((word) => fits(word, date, today, ahead))) return date;
  // Several different days and none fits: the app can't tell which one the model meant.
  if (words.length > 1) return date;
  return meaning(words[0] as DayWord) ?? date;
}

/**
 * Whether an activity was probably moved to a past weekday by the check before v0.12.0, which
 * took a weekday from any part of the entry: it sits on that weekday, and nothing said of the
 * activity itself puts it there.
 */
export function movedByOldCheck(options: {
  loggedDate: LocalDate;
  own: string;
  entry: string;
  /** The day the entry was written. */
  today: LocalDate;
}): boolean {
  const { loggedDate, own, entry, today } = options;
  const named = dayWords(entry).some(
    (word) => word.kind === 'weekday' && pastDate(word, today) === loggedDate,
  );
  return (
    loggedDate !== today &&
    named &&
    checkDate({ date: today, own, entry, today, ahead: false }) === today
  );
}

/** A day word under the capture box, with the dates it can mean (capture-box-redesign.md §5). */
export type DayHint = {
  /** `tomorrow`, `next friday`, `friday`. */
  word: string;
  /** One date, or for a bare weekday the coming one and the last one (the tense decides). */
  dates: LocalDate[];
};

const dayWordName = (word: DayWord): string => {
  if (word.kind !== 'weekday') return word.kind === 'day_after' ? 'day after tomorrow' : word.kind;
  return word.next ? `next ${word.weekday}` : word.weekday;
};

/** The day words in what is being typed, each once, with their dates, by the same rules. */
export function dayHints(text: string, today: LocalDate): DayHint[] {
  const hints: DayHint[] = [];
  for (const word of dayWords(text)) {
    const name = dayWordName(word);
    if (hints.some((hint) => hint.word === name)) continue;
    const dates = [futureDate(word, today), pastDate(word, today)].filter(
      (date, index, all): date is LocalDate => date !== null && all.indexOf(date) === index,
    );
    if (dates.length > 0) hints.push({ word: name, dates });
  }
  return hints;
}

const OTHER_DAY_HINTS =
  /\b(kal|parso|parson|week|weekend|month|jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?|\d{1,2}(st|nd|rd|th))\b|\d{4}-\d{2}-\d{2}|\d{1,2}[/.]\d{1,2}|कल|परसों/iu;

/**
 * Whether a text names no day at all: no day word, weekday, date, month or "kal". A reminder
 * asked for in such an entry is for today (product/tasks-routines-reminders.md §8), whatever
 * date a small model copied from its examples.
 */
export function namesNoDay(text: string): boolean {
  return dayWords(text).length === 0 && !OTHER_DAY_HINTS.test(text);
}
