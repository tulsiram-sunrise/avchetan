import type { RawLog } from '@avchetan/db/sqlite';
import { formatLocalDate, localDate } from '@avchetan/shared';
import { useMemo } from 'react';
import { useEntryTags } from '../queries/collections';
import { useExtracted } from '../queries/entries';
import { byRawLog } from '../services/grouping';
import { appTimeZone } from '../services/time-zone';
import { useTheme } from '../theme/theme';
import { EntryRow } from './entry-row';
import { SectionTitle } from './parts';

/**
 * A day's entries under their heading, drawn as the theme draws Today (a list, cards, a timeline
 * or tiles; docs/product/new-look.md §1). No wrapping view: each row's top is its place in the
 * list, which `scrollTo` needs to bring an entry opened from Search into view.
 */
export function DayEntryList(props: {
  day: string;
  entries: readonly RawLog[];
  entryInView: string | null;
  scrollTo: (y: number) => void;
}) {
  const look = useTheme().pages.today;
  const ids = useMemo(() => props.entries.map((log) => log.id), [props.entries]);
  const extracted = useExtracted(ids);
  const tagsOf = useEntryTags(ids);
  const activitiesOf = useMemo(() => byRawLog(extracted.data?.activities), [extracted.data]);
  const tasksOf = useMemo(() => byRawLog(extracted.data?.tasks), [extracted.data]);
  if (props.entries.length === 0) return null;
  return (
    <>
      <SectionTitle title="Entries" />
      {props.entries.map((rawLog, index) => {
        const typedOn = localDate(rawLog.capturedAt, appTimeZone());
        const inView = rawLog.id === props.entryInView;
        return (
          <EntryRow
            key={rawLog.id}
            look={look}
            index={index}
            rawLog={rawLog}
            outlined={inView}
            onLayoutY={inView ? props.scrollTo : undefined}
            activities={activitiesOf.get(rawLog.id) ?? []}
            tasks={tasksOf.get(rawLog.id) ?? []}
            tagPaths={tagsOf(rawLog.id)}
            addedOn={
              typedOn === props.day
                ? null
                : formatLocalDate(typedOn, { day: 'numeric', month: 'short' })
            }
          />
        );
      })}
    </>
  );
}
