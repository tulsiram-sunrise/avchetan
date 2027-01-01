import {
  planNoteText,
  readMinutes,
  type TypedItem,
  type TypedNote,
  timeInPlan,
} from '@avchetan/core';
import type { PlanHours } from '@avchetan/db';
import { useRef, useState } from 'react';
import { fieldClass, fieldLabelClass } from './ui';

/** One thing to do, by hand: its name, and a length and a time if you know them. */
export function PlanDayAdd(props: {
  freeHours: readonly PlanHours[];
  /** The days to choose from when the plan has several; none for a plan of one day. */
  days: readonly string[];
  onAdd: (item: TypedItem) => TypedNote | null;
}) {
  const [title, setTitle] = useState('');
  const [length, setLength] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState<TypedNote | null>(null);
  const [day, setDay] = useState('');
  const titleField = useRef<HTMLInputElement>(null);

  const add = () => {
    if (!title.trim()) return;
    const result = props.onAdd({
      title,
      lengthMin: readMinutes(length),
      aiGuess: null,
      startMin: time ? timeInPlan(time, props.freeHours) : null,
      part: null,
      kind: 'work',
      day: props.days.length === 0 ? 0 : day === '' ? null : Number(day),
    });
    setNote(result);
    setTitle('');
    setLength('');
    setTime('');
    titleField.current?.focus();
  };

  return (
    <form
      aria-label="Add to the plan"
      className="flex flex-col gap-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className={`${fieldLabelClass} min-w-48 flex-1`}>
          What do you want to do?
          <input
            ref={titleField}
            className={fieldClass}
            value={title}
            maxLength={500}
            placeholder="Finish the report"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className={fieldLabelClass}>
          Minutes (optional)
          <input
            type="number"
            min={1}
            max={1440}
            className={`${fieldClass} w-28`}
            value={length}
            onChange={(event) => setLength(event.target.value)}
          />
        </label>
        <label className={fieldLabelClass}>
          At (optional)
          <input
            type="time"
            className={fieldClass}
            value={time}
            onChange={(event) => setTime(event.target.value)}
          />
        </label>
        {props.days.length > 0 ? (
          <label className={fieldLabelClass}>
            Day
            <select
              className={fieldClass}
              value={day}
              onChange={(event) => setDay(event.target.value)}
            >
              <option value="">Any</option>
              {props.days.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="submit"
          disabled={!title.trim()}
          className="rounded-lg border border-line px-3 py-1 hover:bg-surface disabled:opacity-50"
        >
          Add
        </button>
      </div>
      <p role="status" className="text-ink-muted">
        {note
          ? planNoteText(note)
          : 'Leave the minutes empty and Avchetan uses what it usually takes you, or 30 minutes.'}
      </p>
    </form>
  );
}
