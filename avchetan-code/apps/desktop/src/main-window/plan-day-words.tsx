import { type PlanRequest, readPlanWords } from '@avchetan/core';
import { MAX_PLAN_CHARS } from '@avchetan/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { GUIDE_URL, openExternal } from '../help';
import { useToday } from '../queries/days';
import { useServices } from '../services-context';
import { ActionError, fieldClass, fieldLabelClass } from './ui';

const GUIDE = `${GUIDE_URL}/day-planner#examples-to-copy`;

function ExamplesLink() {
  return (
    <a
      href={GUIDE}
      className="text-accent underline"
      onClick={(event) => {
        event.preventDefault();
        void openExternal(GUIDE);
      }}
    >
      Examples to copy
    </a>
  );
}

/**
 * Say it in your own words: the AI reads them into the plan below, which nothing saves yet
 * (docs/product/day-planner.md#5-what-the-ai-sees). Without a model the rest of the page works.
 */
export function PlanDayWords(props: {
  /** What `/plan` was typed with, to read at once; null when it is taken. */
  words: string | null;
  onWordsTaken: () => void;
  onRead: (request: PlanRequest) => void;
}) {
  const { words, onWordsTaken, onRead } = props;
  const { device } = useServices();
  const today = useToday();
  const [text, setText] = useState('');
  const ask = useMutation({
    mutationFn: (typed: string) => readPlanWords(device, typed, today),
  });
  // Given to `mutate`, not above: only the newest words' answer counts. An error keeps them.
  const read = (typed: string) =>
    ask.mutate(typed, {
      onSuccess: (request) => {
        setText('');
        onRead(request);
      },
    });

  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each `/plan`
  useEffect(() => {
    if (words === null) return;
    onWordsTaken();
    const typed = words.trim();
    if (!typed) return;
    setText(typed);
    read(typed);
  }, [words]);

  return (
    <form
      aria-label="Plan from your words"
      className="flex flex-col gap-1 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim() && !ask.isPending) read(text.trim());
      }}
    >
      <div className="flex items-end gap-3">
        <label className={`${fieldLabelClass} min-w-0 flex-1`}>
          Say what you have to do and when you are free
          <textarea
            className={fieldClass}
            rows={2}
            value={text}
            maxLength={MAX_PLAN_CHARS}
            placeholder="Free 10 to 6: report 2h, gym, call the bank"
            readOnly={ask.isPending}
            onChange={(event) => {
              setText(event.target.value);
              ask.reset();
            }}
          />
        </label>
        <button
          type="submit"
          className="rounded-lg border border-line px-3 py-1 hover:bg-surface disabled:opacity-50"
          disabled={ask.isPending || !text.trim()}
        >
          {ask.isPending ? 'Reading…' : 'Read it'}
        </button>
      </div>
      <p className="text-ink-muted" aria-live="polite">
        {ask.isPending
          ? 'The AI is reading this. A model on your own PC can take a minute.'
          : 'The AI sees only these words and today’s date. Or add things one by one, with no AI.'}{' '}
        <ExamplesLink />
      </p>
      <ActionError errors={[ask.error]} />
    </form>
  );
}
