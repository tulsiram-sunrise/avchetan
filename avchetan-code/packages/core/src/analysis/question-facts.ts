import { addDays, type LocalDate } from '@avchetan/shared';
import { formatMetricAmount, metricLabel } from '../normalize/metric-totals';
import { mondayOf } from './compute';

/**
 * Before the model answers, code works out the period a question names and the number it asks
 * about, and adds them up (v0.5.0 test build: a small model said 3 h for a 2 h sleep and took a
 * 19 Nov entry for "today"). The model then quotes the totals instead of calculating.
 */

export type QuestionPeriod = { label: string; from: LocalDate; to: LocalDate };

/** Words about sleep: the topic, and what "last night" means. */
const SLEEP_WORDS = /\b(?:sleep|slept|sleeping|soya|soyi)\b/;

const monthStart = (day: LocalDate): LocalDate => `${day.slice(0, 8)}01` as LocalDate;

/** The period a question names, or null when it names none this understands. */
export function periodOf(question: string, today: LocalDate): QuestionPeriod | null {
  const text = question.toLowerCase();
  const lastDays = /\b(?:last|past) (\d{1,3}) days\b/.exec(text);
  if (lastDays) {
    const days = Math.max(1, Number(lastDays[1]));
    return { label: `the last ${days} days`, from: addDays(today, -(days - 1)), to: today };
  }
  if (/\blast night\b/.test(text)) {
    // Sleep counts on the day you wake (sleep.ts): last night's is today's. Anything else done
    // last night was yesterday.
    const day = SLEEP_WORDS.test(text) ? today : addDays(today, -1);
    return { label: 'last night', from: day, to: day };
  }
  if (/\b(?:today|tonight|aaj)\b/.test(text)) return { label: 'today', from: today, to: today };
  if (/\byesterday\b/.test(text)) {
    const day = addDays(today, -1);
    return { label: 'yesterday', from: day, to: day };
  }
  const monday = mondayOf(today);
  if (/\bthis week\b/.test(text)) return { label: 'this week', from: monday, to: today };
  if (/\blast week\b/.test(text)) {
    return { label: 'last week', from: addDays(monday, -7), to: addDays(monday, -1) };
  }
  const thisMonth = monthStart(today);
  if (/\bthis month\b/.test(text)) return { label: 'this month', from: thisMonth, to: today };
  if (/\blast month\b/.test(text)) {
    const lastDay = addDays(thisMonth, -1);
    return { label: 'last month', from: monthStart(lastDay), to: lastDay };
  }
  if (/\bthis year\b/.test(text)) {
    return { label: 'this year', from: `${today.slice(0, 4)}-01-01` as LocalDate, to: today };
  }
  return null;
}

/**
 * A metric to add up, optionally in one category; or, with no metric, the activities of one of the
 * person's own categories to count (`counted`: it exists, so none recorded is an answer).
 */
export type QuestionTopic =
  | { metric: string; category?: string; counted?: undefined }
  | { metric?: undefined; category: string; counted: true };

/** A category as Ask reads it: slug and display name. */
export type CategoryName = { slug: string; name: string };

/** What a question counts, in order: the first that fits. */
const TOPICS: readonly [RegExp, QuestionTopic][] = [
  [SLEEP_WORDS, { metric: 'sleep_h' }],
  [
    /\b(?:spend|spent|spending|expenses?|money|cost|costs|paid|pay|kharch|kharcha)\b/,
    { metric: 'spent' },
  ],
  [/\bsteps\b/, { metric: 'steps' }],
  [/\b(?:distance|km|kilomet(?:er|re)s?|miles?|how far)\b/, { metric: 'distance_km' }],
  [/\bwater\b/, { metric: 'water_ml' }],
  [/\b(?:calories|kcal)\b/, { metric: 'calories_kcal' }],
  [/\b(?:weigh|weight)\b/, { metric: 'weight_body_kg' }],
  [/\b(?:work|worked|working)\b/, { metric: 'duration_min', category: 'work' }],
];

/** Questions that count: "how many workouts this week?", "how often did I meditate?" */
const COUNT_WORDS = /\b(?:how many|how often|number of|times|kitn[aei])\b/;

/** "workouts" → workout, "classes" → class: the forms a slug or name may take in a question. */
const singulars = (word: string) => [word, word.replace(/s$/, ''), word.replace(/es$/, '')];

/** The question word that names one of the person's categories, and that category's slug. */
function namedCategory(
  text: string,
  categories: readonly CategoryName[],
): { word: string; slug: string } | null {
  const words = text.replace(/['’]/g, '').split(/[^\p{L}\p{N}-]+/u);
  for (const word of words) {
    if (word.length < 3) continue;
    const forms = singulars(word);
    const found = categories.find(
      ({ slug, name }) =>
        // "other" holds whatever fits nowhere: it names nothing.
        slug !== 'other' && (forms.includes(slug) || forms.includes(name.toLowerCase())),
    );
    if (found) return { word, slug: found.slug };
  }
  return null;
}

/**
 * What a question adds up or counts: a known metric first, then (v0.7.0 Day 3) the activities of
 * a category it names, when it asks how many. A small model with two passes said "no workouts"
 * where there were three, and added distances up itself.
 */
export function topicOf(
  question: string,
  categories: readonly CategoryName[] = [],
): QuestionTopic | null {
  const text = question.toLowerCase();
  const known = TOPICS.find(([pattern]) => pattern.test(text))?.[1];
  if (known) return known;
  if (!COUNT_WORDS.test(text)) return null;
  const named = namedCategory(text, categories);
  return named ? { category: named.slug, counted: true } : null;
}

/** The words of a period: what `periodOf` reads. */
export const PERIOD_WORDS =
  /\b(?:(?:last|past) \d{1,3} days|last night|today|tonight|aaj|yesterday|this week|last week|this month|last month|this year)\b/g;
/** Every word `TOPICS` reads. */
const TOPIC_WORDS = new RegExp(TOPICS.map(([pattern]) => pattern.source).join('|'), 'g');
/** Words that only make it a question: "how much did I …", "what was my total …". */
const ASKING_WORDS = new Set(
  'how much many often number of times long what whats was were is are did do does have has had i ive im me my mine the total in so far till until now tell show all overall hours hour hrs h kitna kitni kitne maine mai mera meri'.split(
    ' ',
  ),
);

/**
 * A question that only asks a number for a period ("how much did I spend this month?", "how much
 * I have slept today"): the app's own total answers it fully, so no model is asked (chosen
 * 2026-11-25 after test build 3, where a small model set the total aside). Any other word, such
 * as "on groceries", "why" or "compared to", leaves it to the model.
 */
export function isPlainTotalsQuestion(
  question: string,
  categories: readonly CategoryName[] = [],
): boolean {
  const text = question.toLowerCase();
  const named = topicOf(question, categories)?.counted ? namedCategory(text, categories) : null;
  const rest = text
    .replace(PERIOD_WORDS, ' ')
    .replace(TOPIC_WORDS, ' ')
    .replace(/['’]/g, '')
    .split(/[^a-z0-9-]+/)
    .filter((word) => word && word !== named?.word);
  return rest.every((word) => ASKING_WORDS.has(word));
}

const rangeOf = (period: QuestionPeriod) =>
  period.from === period.to ? period.from : `${period.from} to ${period.to}`;
const refsOf = (totals: Totals) =>
  totals.sourceRefs.filter((ref) => ref !== null).map((ref) => `[${ref}]`);
const activities = (count: number) => `${count} ${count === 1 ? 'activity' : 'activities'}`;

/** The answer to a plain totals question, in the app's own words, citing its sources. */
export function plainAnswer(
  topic: QuestionTopic,
  period: QuestionPeriod,
  totals: { sum: Totals; average: Totals },
): string {
  if (topic.counted) {
    const heading = `${topic.category.charAt(0).toUpperCase()}${topic.category.slice(1)}, ${
      period.label
    } (${rangeOf(period)})`;
    if (totals.sum.rows === 0) return `${heading}: nothing recorded.`;
    return `${heading}: ${activities(totals.sum.rows)}. ${refsOf(totals.sum).join(' ')}`.trim();
  }
  const label = metricLabel(topic.metric);
  const what = topic.category ? `${label} in ${topic.category}` : label;
  const range = period.from === period.to ? period.from : `${period.from} to ${period.to}`;
  const heading = `${what.charAt(0).toUpperCase()}${what.slice(1)}, ${period.label} (${range})`;
  if (totals.sum.rows === 0) return `${heading}: nothing recorded.`;
  const total = formatMetricAmount(topic.metric, totals.sum.result);
  const average = formatMetricAmount(topic.metric, totals.average.result);
  const count = `${totals.sum.rows} ${totals.sum.rows === 1 ? 'activity' : 'activities'}`;
  const refs = totals.sum.sourceRefs.filter((ref) => ref !== null).map((ref) => `[${ref}]`);
  const each = totals.sum.rows > 1 ? `, ${average} on average` : '';
  return `${heading}: ${total} in total, from ${count}${each}. ${refs.join(' ')}`.trim();
}

/** What the totals tool returns, as Ask's tools give it. */
export type Totals = { result: number; rows: number; sourceRefs: (number | null)[] };

/** The line the model quotes. */
export function factLine(
  topic: QuestionTopic,
  period: QuestionPeriod,
  totals: { sum: Totals; average: Totals },
): string {
  if (topic.counted) {
    const what = `Activities in category ${topic.category}, ${period.label} (${rangeOf(period)})`;
    if (totals.sum.rows === 0) return `${what}: none recorded.`;
    return `${what}: ${activities(totals.sum.rows)}, counted by the app. Sources: ${refsOf(
      totals.sum,
    ).join(' ')}.`;
  }
  const label = metricLabel(topic.metric);
  const where = topic.category ? ` in category ${topic.category}` : '';
  const range = period.from === period.to ? period.from : `${period.from} to ${period.to}`;
  if (totals.sum.rows === 0) {
    return `${label}${where}, ${period.label} (${range}): nothing recorded.`;
  }
  const refs = totals.sum.sourceRefs.filter((ref) => ref !== null).map((ref) => `[${ref}]`);
  const total = formatMetricAmount(topic.metric, totals.sum.result);
  const average = formatMetricAmount(topic.metric, totals.average.result);
  const times = `${totals.sum.rows} ${totals.sum.rows === 1 ? 'activity' : 'activities'}`;
  return `${label}${where}, ${period.label} (${range}): total ${total} from ${times}${
    totals.sum.rows > 1 ? `, average ${average} each` : ''
  }. Sources: ${refs.join(' ')}.`;
}
