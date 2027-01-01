import { planDayText } from '@avchetan/core';
import { addDays, type LocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { useToday } from '../queries/days';
import { Button } from './parts';
import { PickSheet } from './pick-sheet';

/** How many days ahead the list goes. */
const DAYS = 60;

/** A button that opens a list of days, from `first` on, to pick one. */
export function DayButton(props: {
  label: string;
  title: string;
  first: LocalDate;
  selected: LocalDate | null;
  accessibilityLabel?: string;
  onPick: (day: LocalDate) => void;
}) {
  const today = useToday();
  const [open, setOpen] = useState(false);
  const options = () =>
    Array.from({ length: DAYS }, (_, ahead) => {
      const value: LocalDate | null = addDays(props.first, ahead);
      return { value, label: planDayText(value, today) };
    });
  return (
    <>
      <Button
        label={props.label}
        {...(props.accessibilityLabel ? { accessibilityLabel: props.accessibilityLabel } : {})}
        onPress={() => setOpen(true)}
      />
      <PickSheet<LocalDate | null>
        open={
          open ? { title: props.title, options: options(), selected: props.selected } : undefined
        }
        onPick={(day) => {
          setOpen(false);
          if (day) props.onPick(day);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
