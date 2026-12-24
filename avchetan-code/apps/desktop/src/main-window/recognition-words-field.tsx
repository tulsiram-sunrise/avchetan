import { MIN_RECOGNITION_WORD, parseRecognitionWords, recognitionWordsOf } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../queries/organize';
import { useServices } from '../services-context';
import { ActionError, fieldClass, QuietButton } from './ui';

/**
 * **Recognised by** on a project's page (docs/product/screen-time-projects.md §2): words that,
 * in any window's title, give this project, to entries and to screen time.
 */
export function RecognitionWordsField(props: { projectId: string; projectName: string }) {
  const { store } = useServices();
  const rules = useQuery({
    queryKey: ['context_rules'],
    queryFn: () => store.repos.contextRules.list(store.db),
  });
  const save = useAction('project.setRecognitionWords');
  const [draft, setDraft] = useState<string | null>(null);
  const words = recognitionWordsOf(rules.data ?? [], props.projectId);
  const shown = draft ?? words.join(', ');
  const changed = draft !== null && parseRecognitionWords(draft).join('\n') !== words.join('\n');

  return (
    <form
      className="flex flex-col gap-1 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft === null) return;
        save.mutate(
          { projectId: props.projectId, words: parseRecognitionWords(draft) },
          { onSuccess: () => setDraft(null) },
        );
      }}
    >
      <label htmlFor="recognition-words" className="text-ink">
        Recognised by
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="recognition-words"
          className={`${fieldClass} min-w-64 flex-1`}
          placeholder="Words in a window title, separated by commas"
          value={shown}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1 text-sm text-on-accent disabled:opacity-50"
          disabled={!changed || save.isPending}
        >
          Save
        </button>
        {draft !== null ? <QuietButton onClick={() => setDraft(null)}>Cancel</QuietButton> : null}
      </div>
      <p className="text-xs text-ink-muted">
        A window whose title has one of these words counts for {props.projectName}, in any app: the
        editor's folder, a GitHub tab, a terminal. At least {MIN_RECOGNITION_WORD} characters, case
        ignored. They're also listed under Settings → Capture box → Window context → Rules.
      </p>
      <ActionError errors={[save.error]} />
    </form>
  );
}
