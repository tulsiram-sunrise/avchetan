import { needsWords, type Tried, tryRecipe } from '@avchetan/core';
import { localDate, type RecipeBody } from '@avchetan/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PC_PLACES } from '../services/open-places';
import { useServices } from '../services-context';
import { ActionError, fieldClass, fieldLabelClass } from './ui';

/** What the recipe would do now, changing nothing (docs/product/teach-avchetan.md §3). */
export function TryIt({ recipe }: { recipe: RecipeBody & { name: string } }) {
  const { store, timeZone, device } = useServices();
  const shortcut = recipe.kind === 'shortcut';
  const [typed, setTyped] = useState(shortcut ? recipe.name : '');
  const tried = useQuery({
    queryKey: ['tasks', 'raw_logs', 'try', recipe, typed],
    queryFn: () =>
      tryRecipe(
        {
          store,
          today: () => localDate(store.clock.now(), timeZone.current()),
          timeZone: timeZone.current,
          device: device.words.device,
          places: PC_PLACES,
        },
        recipe,
        typed,
      ),
    placeholderData: (last) => last,
  });
  return (
    <section aria-label="Try it" className="flex flex-col gap-2 rounded-lg bg-surface-raised p-3">
      {shortcut || needsWords(recipe) ? (
        <label className={fieldLabelClass}>
          {shortcut ? 'Try typing' : `Try typing after /${recipe.name}`}
          <input
            className={`${fieldClass} w-56`}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
      ) : null}
      {tried.data ? <Outcome tried={tried.data} /> : null}
      <ActionError errors={[tried.error]} />
    </section>
  );
}

function Outcome({ tried: { lines, problem } }: { tried: Tried }) {
  if (problem) return <p aria-live="polite">{problem}. Nothing was changed.</p>;
  return (
    <div aria-live="polite" className="flex flex-col gap-1">
      <p className="text-ink-muted">This would happen now. Nothing was changed.</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {lines.map(({ text, list }, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ID and are only shown
          <li key={index}>
            {text}
            {list ? (
              <ul className="text-ink-muted">
                {list.lines.map((line) => (
                  <li key={line.id}>{line.text}</li>
                ))}
                {list.lines.length === 0 ? <li>Nothing</li> : null}
                {list.more > 0 ? <li>and {list.more} more</li> : null}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
