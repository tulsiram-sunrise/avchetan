import type { Category } from '@avchetan/db/sqlite';
import { CATEGORY_PALETTE, categoryColor } from '@avchetan/shared';
import { useState } from 'react';
import { useColorScheme } from '../queries/appearance';
import {
  useAction,
  useActiveCategories,
  useArchivedCategories,
  useCategoryUsage,
} from '../queries/organize';
import { ArchiveButton, ArchivedList } from './archived-list';
import { MergeSelect } from './buttons';
import { ColourField } from './colour-field';
import { ActionError, EditableText, fieldClass, panelClass, QuietButton } from './ui';
import { useUndo } from './undo-bar';

/** The dot before a category's name; it opens its colour below the line. */
function ColourDot(props: { category: Category; open: boolean; onToggle: () => void }) {
  const scheme = useColorScheme();
  return (
    <button
      type="button"
      aria-label={`${props.category.name}'s colour`}
      aria-expanded={props.open}
      title="Colour"
      onClick={props.onToggle}
      className="size-4 shrink-0 rounded-full border border-line"
      style={{ background: categoryColor(props.category, scheme) }}
    />
  );
}

/**
 * A category's colour (docs/product/new-look.md §6), as the calendar's dots show it on both apps.
 * One colour for light and dark; the built-in one again with the first swatch.
 */
function CategoryColour({ category }: { category: Category }) {
  const scheme = useColorScheme();
  const setColor = useAction('category.setColor');
  const builtIn = categoryColor({ slug: category.slug }, scheme);
  return (
    <div className="pt-1">
      <ColourField
        label={`${category.name}'s colour`}
        defaultName="built in"
        defaultColour={builtIn}
        chosen={category.color ?? undefined}
        swatches={CATEGORY_PALETTE.map((swatch) => swatch[scheme]).filter((c) => c !== builtIn)}
        disabled={setColor.isPending}
        onChange={(color) => setColor.mutate({ id: category.id, color })}
      />
      <ActionError errors={[setColor.error]} />
    </div>
  );
}

function CategoryLine(props: { category: Category; others: Category[]; uses: number }) {
  const { category, others, uses } = props;
  const rename = useAction('category.rename');
  const keep = useAction('category.keep');
  const merge = useAction('category.merge');
  const [colourOpen, setColourOpen] = useState(false);

  return (
    <li className="flex flex-col gap-1 px-4 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ColourDot
            category={category}
            open={colourOpen}
            onToggle={() => setColourOpen(!colourOpen)}
          />
          <EditableText
            value={category.name}
            label="category name"
            onSave={(name) => rename.mutate({ id: category.id, name })}
          />
          <span className="text-xs text-ink-muted">{uses}</span>
          {category.needsReview ? (
            <span className="rounded-full bg-warn/15 px-2 py-0.5 text-[11px] font-medium text-warn">
              New
            </span>
          ) : null}
        </div>
        {category.needsReview ? (
          <QuietButton onClick={() => keep.mutate({ id: category.id })}>Keep</QuietButton>
        ) : null}
        {category.origin === 'seed' ? null : (
          <>
            <MergeSelect
              name={category.name}
              disabled={merge.isPending}
              options={others.map((other) => ({ id: other.id, label: other.name }))}
              onMerge={(intoId) => merge.mutate({ id: category.id, intoId })}
            />
            <ArchiveButton item={category} action="category.archive" />
          </>
        )}
      </div>
      {colourOpen ? <CategoryColour category={category} /> : null}
      {category.description ? (
        <p className="text-xs text-ink-muted">{category.description}</p>
      ) : null}
      <ActionError errors={[rename.error, keep.error, merge.error]} />
    </li>
  );
}

export function CategoriesPage() {
  const categories = useActiveCategories();
  const usage = useCategoryUsage();
  const create = useAction('category.create');
  const [name, setName] = useState('');
  const archived = useArchivedCategories();
  const undo = useUndo();
  const all = (categories.data ?? []).filter((category) => !undo.isHidden(category.id));

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <p className="text-sm text-ink-muted">
        The AI sorts entries into these. It adds a new one, marked New, only when nothing fits.
      </p>
      <ul className={panelClass}>
        {all.map((category) => (
          <CategoryLine
            key={category.id}
            category={category}
            others={all.filter((other) => other.id !== category.id)}
            uses={usage.data?.get(category.id) ?? 0}
          />
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({ name: name.trim(), description: null }, { onSuccess: () => setName('') });
        }}
      >
        <input
          aria-label="New category name"
          className={fieldClass}
          placeholder="New category"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1 text-sm text-on-accent disabled:opacity-50"
          disabled={!name.trim() || create.isPending}
        >
          Add
        </button>
      </form>
      <ActionError errors={[create.error]} />
      <ArchivedList
        archived={archived}
        action="category.restore"
        about="The AI isn't offered these for new entries. Entries already in them stay."
      />
    </div>
  );
}
