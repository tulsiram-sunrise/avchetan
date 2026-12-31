import { type TeachDraft, teach, teachDraft } from '@avchetan/core';
import { MAX_TEACH_CHARS } from '@avchetan/shared';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { PC_PLACES } from '../services/open-places';
import { useServices } from '../services-context';
import { useTeachRequest } from './teach-request';
import { ActionError, fieldClass, fieldLabelClass } from './ui';

/** Say it in your own words: the AI fills in the form to check (docs/product/teach-avchetan.md §3). */
export function TeachBox(props: {
  /** A wish is being read: a form still open makes way for it. */
  onAsk: () => void;
  /** A form opened while the AI reads wins: its answer is dropped, and the words stay. */
  formOpen: boolean;
  onDraft: (made: TeachDraft) => void;
}) {
  const { onAsk, formOpen, onDraft } = props;
  const { device, store } = useServices();
  const { wish, taken } = useTeachRequest();
  const [text, setText] = useState('');
  const box = useRef<HTMLFormElement>(null);
  const ask = useMutation({
    mutationFn: async (words: string) =>
      teachDraft(await teach(device, words), { store, places: PC_PLACES }),
  });
  // Given to `mutate`, not above: only the newest wish's answer counts, and none after `reset`.
  const read = (words: string) =>
    ask.mutate(words, {
      onSuccess: (made) => {
        setText('');
        onDraft(made);
      },
    });

  // biome-ignore lint/correctness/useExhaustiveDependencies: only when a form opens
  useEffect(() => {
    if (formOpen && ask.isPending) ask.reset();
  }, [formOpen]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each wish
  useEffect(() => {
    if (wish === null) return;
    taken();
    onAsk();
    setText(wish);
    box.current?.scrollIntoView({ block: 'center' });
    box.current?.querySelector('input')?.focus();
    if (wish.trim()) read(wish.trim());
  }, [wish]);

  return (
    <form
      ref={box}
      aria-label="Teach"
      className="flex flex-col gap-1"
      onSubmit={(event) => {
        event.preventDefault();
        onAsk();
        if (text.trim() && !ask.isPending) read(text.trim());
      }}
    >
      <div className="flex items-end gap-2 text-sm">
        <label className={`${fieldLabelClass} min-w-0 flex-1`}>
          Teach something new
          <input
            className={fieldClass}
            value={text}
            maxLength={MAX_TEACH_CHARS}
            placeholder="When I type gym, log a 60 minute workout under health"
            readOnly={ask.isPending}
            onChange={(event) => {
              setText(event.target.value);
              ask.reset();
            }}
          />
        </label>
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={ask.isPending || !text.trim()}
        >
          {ask.isPending ? 'Reading…' : 'Teach'}
        </button>
      </div>
      <p className="text-xs text-ink-muted" aria-live="polite">
        {ask.isPending
          ? 'The AI is reading this. A model on your own PC can take a minute.'
          : 'The AI fills in the form for you to check. It sees only these words. You can also type /teach in the capture box.'}
      </p>
      <ActionError errors={[ask.error]} />
    </form>
  );
}
