# 0040 — Themes are design tokens in one shared set; the theme syncs through a small preferences table

- **Status:** Accepted (decided 2026-12-25, [R42](../open-questions.md#resolved); the tokens built on Day 1 of [v0.9.0](../roadmap.md#v090--new-look), the `preferences` table on Day 2)
- **Date:** 2026-12-25
- **Builds on:** [new look](../product/new-look.md), [R38](../open-questions.md#resolved), [R39](../open-questions.md#resolved), non-negotiable rules 2, 3, 4, 8, 9, 10 and 13

## Context
v0.9.0 ships six themes and four layouts on the PC and the phone ([new look](../product/new-look.md)). Both apps already colour every page by role (`surface`, `ink`, `accent`, …), in two separate copies: CSS variables in the PC's `styles.css` and the phone's `tokens.json`. The chosen theme follows you to your other devices (decided 2026-12-25), and v0.9.1's own colours will too, but nothing in `settings` syncs: that table is local to each device.

## Decision
- **One token set in `packages/shared/src/appearance/`** (`schema.ts`, one file per theme in `themes/`, `themes.ts` checks them all when loaded), as data: for each theme, light and dark colours (the 9 roles of today, plus `surfaceSubtle`, `accentSoft`, `onAccent`, `onDanger`, three chart colours, Bento's four `tiles`, Mica's two `glow` colours and a shadow colour; `#rrggbb`, or `rgba()` for Mica's see-through panels), fonts (text, headings, numbers), radius, spacing, border and shadow, and the page presentation choices (Today as list, cards, timeline or tiles; column width; summary row). A Zod schema checks it when loaded, and the TypeScript types come from the schema. `shared` holds no platform code: the PC turns tokens into CSS variables on `:root`, the phone into NativeWind `vars()`, and the phone writes the current colours for its native widget.
- **Readable by test:** `themes.test.ts` measures every pairing a page uses (text, muted text, accent, danger, warning and success text on the page, cards, insets and selected rows; labels on accent and danger buttons; text on Bento's tiles) against WCAG AA, with see-through colours laid over what is behind them (`contrast.ts`). A theme that fails doesn't merge. Taking the proposals' colours in, five failed by a little and were moved the smallest step that passes (Calm's accent and warning, Focus's muted text and warning, Journal's accent), and so did six of Classic's (decided 2026-12-25: light warning, success and accent; dark error and success; dark labels on blue buttons now dark navy instead of white).
- **A stored theme name nobody knows** (from a newer device, or damaged) gives Classic (`themeFor`), never an error.
- **Layouts are not tokens.** The four layouts are components in each app; a theme only names its default layout.
- **A new synced table `preferences`** (both dialects, migrations, the parity test): `id`, `key`, `value` (JSON), plus the usual `updated_at`, `updated_by_device` and `deleted_at`. The ID is `derivedId('preference', key)`, so two devices setting the theme write the same row and the last write wins, like any synced row. Writes go through a repository with the outbox (`client/repos/preferences.ts`, `definePreference`), which checks the value with the key's own Zod schema. Sync checks only the key's form and the size (`schema/preferences.ts`: at most 4,096 characters of JSON); each key's schema reads the value, so a value from a newer device passes on and reads as the default here (as ADR-0032 does for enums). v0.9.0 has one key, `appearance.theme`; v0.9.1 adds `appearance.colours`.
- **Per-device choices stay in `settings`**: the layout, the mode (System, Light, Dark) and *Use a different theme here* with that device's theme (`appearance.layout`, `appearance.mode`, `appearance.own_theme`; a setting can't hold null, so *the theme's own layout* and *follow the shared theme* are stored as the words `theme` and `follow`).
- **The server stores `preferences` like any synced table** (Postgres and PGlite); it never reads them.

### v0.9.1: own colours (planned 2026-12-25)

- `appearance.colours` holds, for each theme you changed, the light and dark values of the six colours you set (accent, background, panels, text, muted text) plus the three chart colours; a colour you didn't change is left out, so the theme's own shows. The other roles are worked out from these in `packages/shared/src/appearance/` by one function both apps use, and the result passes through the same palette schema.
- *Use different colours on this device* and *Follow the system's accent* are device settings in `settings`, as *Use a different theme here* is; a followed accent is never synced.
- *Added when built (v0.9.1 Day 4, 2026-12-25):* the keys are `appearance.own_colours` (that device's colours, or the word `follow`) and `appearance.system_accent` (true or false). The synced value is read colour by colour, so one broken colour drops alone, not the set, and a theme only a newer device knows passes through when this one saves. Worked out from yours (`withOwnColours`): the inset and line from the panel and text, the selected row from the panel and accent, the label on the accent (whichever of the theme's, white or near-black reads); each only when a colour it comes from was changed, so a theme keeps its own until then. Success, warning and danger stay the theme's. The hard-to-read pairs the theme test measures are now one list (`readability.ts`) that Appearance warns with.

## Alternatives considered
- **Syncing chosen keys of `settings`.** `settings` has no `updated_by_device`, `deleted_at` or outbox, and most keys must not sync (time zone, reminders, paths). Making some keys sync would mix two rules in one table. Rejected.
- **A column on an existing synced table** (e.g. the device row). The theme belongs to the person, not to a device. Rejected.
- **Separate theme files per app** (CSS for the PC, JSON for the phone). Two copies drift, and the contrast test would have to read both. Rejected for one shared set.
- **A theming library.** The apps already use Tailwind (PC) and NativeWind (phone) variables; a library would add a dependency for what a few variables do. Rejected.

## Consequences
- **Update order:** the hub before the devices. A hub on v0.8.x refuses the unknown table; since [R40](../open-questions.md#resolved) the rows wait and are sent again once the hub is updated, so the theme reaches the other devices late, never lost.
- Every new page has to use tokens, never fixed colours or fonts; the phone's no-fixed-colours test and the PC's screenshot tests catch slips.
- The token set grows with each theme option; the schema keeps it checked.
