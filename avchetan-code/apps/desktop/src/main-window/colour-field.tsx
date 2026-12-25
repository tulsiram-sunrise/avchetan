import { createLogger, toAppError } from '@avchetan/shared';
import { useEffect, useState } from 'react';
import { useServices } from '../services-context';
import { fieldClass, QuietButton } from './ui';

const log = createLogger('appearance');
const HEX = /^#[0-9a-f]{6}$/i;

function Swatch(props: {
  color: string;
  label: string;
  chosen: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      aria-pressed={props.chosen}
      title={props.label}
      disabled={props.disabled}
      onClick={props.onPick}
      className={`size-6 rounded-full border border-line disabled:opacity-50 ${
        props.chosen ? 'outline-2 outline-offset-2 outline-accent' : ''
      }`}
      style={{ background: props.color }}
    />
  );
}

/**
 * One colour to pick (docs/product/new-look.md §6): the default first, then swatches that suit
 * it, a box for a `#hex` code and **More…** for Windows' own colour picker. `chosen` is the
 * colour you set, or undefined while the default shows; `onChange(null)` goes back to it.
 */
export function ColourField(props: {
  label: string;
  /** What the default is called: *the theme's own*, *built-in*. */
  defaultName: string;
  defaultColour: string;
  chosen: string | undefined;
  swatches: readonly string[];
  /** Hard-to-read warnings for this colour, as sentences. */
  problems?: readonly string[];
  disabled?: boolean;
  onChange: (colour: string | null) => void;
}) {
  const { label, chosen } = props;
  const disabled = props.disabled ?? false;
  const shown = chosen ?? props.defaultColour;
  const { platform } = useServices();
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);

  const pick = () => {
    platform.shell
      .pickColour(HEX.test(shown) ? shown : '#808080')
      .then((colour) => {
        if (colour) props.onChange(colour);
      })
      .catch((error) => log.warn('colour picker failed', { code: toAppError(error).code }));
  };

  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="pb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap items-center gap-1.5">
        <Swatch
          color={props.defaultColour}
          label={`${label}: ${props.defaultName}`}
          chosen={chosen === undefined}
          disabled={disabled}
          onPick={() => props.onChange(null)}
        />
        <span aria-hidden="true" className="mx-1 h-5 border-l border-line" />
        {props.swatches.map((colour) => (
          <Swatch
            key={colour}
            color={colour}
            label={`${label}: ${colour}`}
            chosen={chosen === colour}
            disabled={disabled}
            onPick={() => props.onChange(colour)}
          />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <input
          aria-label={`${label} as a hex code`}
          className={`${fieldClass} w-28 font-mono`}
          value={draft}
          disabled={disabled}
          spellCheck={false}
          onChange={(event) => {
            const value = event.target.value.trim();
            setDraft(value);
            if (HEX.test(value) && value.toLowerCase() !== shown)
              props.onChange(value.toLowerCase());
          }}
        />
        <QuietButton
          label={`${label}: more colours in Windows' picker`}
          disabled={disabled}
          onClick={pick}
        >
          More…
        </QuietButton>
      </div>
      {props.problems?.map((problem) => (
        <p key={problem} role="status" className="text-sm text-warn">
          {problem}
        </p>
      ))}
    </fieldset>
  );
}
