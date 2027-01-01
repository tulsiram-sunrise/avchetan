# UI: buttons and deleting

How both apps make an action look like what it does. The reasons are in [a simpler Avchetan](../product/simpler-avchetan.md#2-buttons-and-screens).

## Buttons

| Kind | For | Desktop | Phone |
|---|---|---|---|
| **Main** | The one thing a form or card is for. At most one in each | `MainButton` in `main-window/buttons.tsx` | `<Button primary>` in `src/ui/parts.tsx` |
| **Normal** | Every other action | `QuietButton` in `main-window/ui.tsx` | `<Button>` |
| **Danger** | Deletes, disconnects, or can't be undone | `DangerButton` | `<Button danger="plain">` |
| **Danger, last step** | The button inside the question that asks first. Nowhere else | `<DangerButton solid>`, or `Question` / `AskFirst` | `<Button danger="solid">`, or `AskFirst` |

- **Never colour alone.** A danger button always has the bin icon and a verb, for people who can't tell red from green and for those who pick a red accent.
- **Danger comes last** in its row.
- **Red is for danger and for errors.** News that needs nothing from the person isn't red.

`pnpm standards:check` (`danger-button`) refuses a solid red button made by hand.

## Deleting

1. **Can it be taken back?** Do it at once and offer Undo for 10 seconds: `useUndo().later(…)` on the desktop, `useUndo().offer(…)` on the phone. The row hides with `isHidden(key)`, and the delete is written when the time is over.
2. **Can't it?** Ask first with `AskFirst` (`Question` when the question needs its own state). Say what is lost, and name the action on the button (*Delete rule*, not *Yes*). On the desktop, Cancel has the focus.
3. **Merging can't be undone**, so picking a name in the list only asks; `MergeSelect` does this.
