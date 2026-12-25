# New look (v0.9.0 and v0.9.1)

**Status:** v0.9.0 released 2026-12-25 ([v0.9.0](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.9.0)); v0.9.1 to be planned in detail. Planned 2026-12-25 ([R42](../open-questions.md#resolved)), building on [R37](../open-questions.md#resolved), [R38](../open-questions.md#resolved) and [R39](../open-questions.md#resolved). Built in two releases: [v0.9.0](../roadmap.md#v090--new-look) (the look itself) and [v0.9.1](../roadmap.md#v091--your-own-colours-and-appearance-extras) (your own colours and the extras). Architecture: [ADR-0040](../decisions/0040-themes-as-tokens-and-synced-preferences.md).

## Why

Every page was built in one style, with colours named by role (`surface`, `ink`, `accent`, …) in both apps: 9 CSS variables on the PC (`apps/desktop/src/styles.css`) and the same 9 in the phone's `src/theme/tokens.json`. The design proposals of 2026-12-23 (five new directions plus today's design) were liked enough that all six ship, chosen in Settings. Because the pages already use role names, a theme mostly swaps values. The pages stay shared, so every later feature works in every theme.

## 1. Themes and layouts

Settings → **Appearance** (a new tab on both apps) has three choices:

| Choice | Values | Scope |
|---|---|---|
| **Theme** | Classic, Calm, Focus, Journal, Bento, Mica | **synced** to your other devices; *Use a different theme here* keeps a device's own |
| **Layout** | Flat sidebar, Grouped sidebar, Icon rail, Top tabs (phone: the matching tab bars) | this device only |
| **Mode** | System, Light, Dark | this device only |

Each theme comes with its own layout. Picking a theme moves the layout to that theme's own layout, unless you picked a layout yourself since, then yours stays.

| Theme | Feel | Fonts (both apps) | PC layout | Phone tab bar | Today shows |
|---|---|---|---|---|---|
| **Classic** | today's design | the system font, as now | flat sidebar | Today · Tasks · Ask · More | list |
| **A · Calm** | airy, rounded | Inter | grouped sidebar | Today · Plan · ✎ · Insights · More | list with cards |
| **B · Focus** | dense, numbers first | Inter, JetBrains Mono for numbers | icon rail + command palette | Today · Tasks · Find · Ask · All | summary row of numbers + compact list |
| **C · Journal** | warm, one reading column | Literata headings, Inter text | top tabs | floating: Today · Plan · ✎ · People · Library | timeline |
| **D · Bento** | bold coloured tiles | Space Grotesk | icon rail (as Focus) | floating (as Journal) | tiles |
| **E · Mica** | Windows 11 | Segoe UI Variable on the PC, Inter on the phone | grouped sidebar (as Calm) | as Calm | list with cards |

- **Fonts** are bundled under the SIL Open Font Licence (Inter, Space Grotesk, Literata, JetBrains Mono, about 1 MB per app), since Android has none of the Windows fonts the proposals were drawn with. Mica keeps Windows' own font on the PC because looking like Windows 11 is its point (decided 2026-12-25).
- **Real Mica on the PC** (decided 2026-12-25): with Mica as the theme, the main window gets Windows 11's Mica material through `window-vibrancy` (already used by the capture box), and loses it again for any other theme. Windows 10, Windows high contrast and battery saver fall back to the drawn soft glow.
- **What a theme may change on a page:** colours, fonts, corner radius, padding, borders, shadows, the icon set's weight, Today's presentation (list, list with cards, timeline, tiles), the reading column's width and whether a summary row of numbers shows. Nothing else: a page's content, order and actions are the same in every theme.
- **Built on Day 4** (PC): a theme's shapes are CSS variables like its colours: the panel corner, the control corner (Tailwind's `rounded-lg`, which every button and field uses), the panel padding (`p-panel`), border and shadow, through one `panel` class; headings (and settings' group names) use the heading font, times and counts the numbers font. Today's entries are drawn as a list, a card each, a timeline or coloured tiles (`day-entries.tsx`); Focus and Bento show the day in four numbers above the brief (entries, activities, tasks done, still due); Journal keeps every page to a reading column. Classic's shapes are the ones the app had (panel corner 14 px, controls 8 px), so Classic looks as before. With **Mica**, Windows 11 puts its material behind the main window and the panels are see-through over it; on Windows 10, with high contrast or with transparency effects off (battery saver turns them off) the page draws its soft glow instead. With every other theme the **title bar takes the theme's page colour** (Windows 11), so it matches the page. The capture box keeps Windows' acrylic as before and takes the theme's colours, corners and fonts.
- **Built on Day 5** (phone): the phone takes its colours from the same token set (`apps/mobile/src/theme/`; `tokens.json` is left only for the widget until Day 6) and draws every text through `src/ui/text.tsx`, which sets the theme's font (a test fails on a screen that takes Text from react-native). The fonts come from the `@expo-google-fonts` packages (MIT and OFL-1.1) and are put into the app by the `expo-font` plugin as Android font families in a regular and a semibold file each, so the weight classes still work: about 1.6 MB, more than the 1 MB first guessed. **More → Appearance** has Theme (synced, with *Use a different theme on this phone*), **Tabs** and Light or dark. The four tab bars are one list of tabs (`src/navigation/tab-bars.ts`); **Plan** and **Insights** hold two pages each, switched by chips at the top; **✎** opens the capture sheet; Focus's **Find** is Search as a tab, and the last tab is called More, All or Library. The phone has no Review or Categories page yet, so its Insights holds Trends and Screen time and its Library Projects and Tags. More is regrouped as the menus are, and Days is now Today on the phone too.
- **Built on Day 6** (phone): a theme's shapes on the phone come through one `Panel` (`src/ui/panel.tsx`, `src/theme/shape.ts`): its corner, padding, line and shadow, as `panel` is on the PC; `rounded-lg` is the control corner. Today's entries are a list, a card each, a point on a timeline (time on the left) or a coloured tile, one across; Focus and Bento show the four numbers two by two above the brief. The heading font reaches the bar at the top and the tab labels through React Navigation's theme, and section names; times use the numbers font. The task swipe actions use the accent (Done) and ink (Tomorrow) instead of fixed green and amber, which were not tested for contrast. **The widget follows the theme:** the app hands the theme's solid panel, muted text and accent colours, light and dark, to a small native module (`modules/widget-look`), which keeps them for the widget and redraws it; with System, Android 12+ switches with its dark theme. Before the app has run, the widget keeps Classic's colours or the wallpaper's. A test fails on any fixed colour in the phone's screen code (`src/theme/no-fixed-colours.test.ts`; the one exception is the black dim behind a sheet), and `tokens.json` is gone. The 14 emulator pictures were taken for the PR, not kept in the repo.
- **The capture box** (dock) and the phone's capture screen follow the theme's colours and fonts; the dock keeps its See-through setting.
- **No more than these four layouts**, no theme files to share, no dark mode on a schedule (R39).

## 2. Menus, regrouped in every layout

One menu structure for all four layouts, **Classic included** (decided 2026-12-25: updating to v0.9.0 changes the menus at once, so What's new and the guide say so):

**Today** · **Plan** (Tasks, Routines) · **People** · **Insights** (Review, Trends, Screen time) · **Library** (Projects, Tags, Categories) · **Settings**

- **Days becomes Today**: the same page (Today opens on today; the calendar still goes back through every day).
- **Search** moves out of the menu into the search box at the top of the window (**Ctrl+K**, Ctrl+F still works) in every layout; on the phone it stays the search icon (Focus has a Find tab).
- **Classic's flat sidebar** lists the same items in that order without group headings; the grouped sidebar shows the headings; the icon rail shows the groups as icons with the palette for the rest; top tabs show the groups, with the group's pages as a second row.
- **Built on Day 3** (`apps/desktop/src/main-window/frame/`): the menus are one list (`navigation.ts`) that the four layouts draw; a group in the icon rail or top tabs opens its first page, and its other pages show as tabs above the page (the top bar holds those tabs and the search box, not the page's name, since every page has its own heading). The search box and **Ctrl+K** open one palette in every layout: pages and Settings tabs whose names start with or contain what you type, then *Search for “…”*, which opens Search with the words. The icons are drawn for Avchetan and kept in `packages/shared/src/appearance/icons.ts`, so the phone draws the same ones.
- **Screen time gets a page** (decided 2026-12-25) on both apps: the day's Screen time card at full width with a day picker back through earlier days, built from the card's own code. The card stays on Today. v0.10.0's goals, app icons and the phone's own screen time land on this page.

## 3. Open any page from the capture box

- **`/open <page>`**: typo-tolerant, with suggestions as you type, over every page and every Settings tab: `/open trends`, `/open settings screen time`, `/open apperance`. On the PC it opens the main window there; on the phone it navigates.
- **Short commands** for the most used pages: `/today` (and `/days`, the old page name), `/tasks`, `/people`, `/search`, `/trends`. `/settings <tab>` and `/find <words>` stay as they are.
- **In plain words through the AI**: an unknown command such as `/show me my tasks` already goes to the model, limited to the registry's names (`device/read-command.ts`); `open` joins those names with the same page list. Opening a page writes nothing, so it opens **without the confirmation** other commands read by the AI need (a change to the registry's *always confirmed* rule, agreed 2026-12-25). Text without a `/` is still always a capture.

- **Built on Day 7:** the page list is `packages/core/src/commands/pages.ts` (each page's name, other names such as *days* for Today, and which apps have it), with one matcher (`rankPlaces`: the same word, its start, or a typo or two in longer words; every typed word must fit) and one plan (`commands/open.ts`). The PC adds its Settings tabs (`services/open-places.ts`), the phone the screens under More → Settings, and the Ctrl+K palette ranks with the same matcher. While the words fit several pages equally, the line under the box lists them to pick, as `/done` does with tasks. On the phone `/open` and the short commands navigate (a capture opened from the widget then stays in the app); the phone still asks no AI to read an unknown command, as before. Review and Categories, which the phone lacks, say they are on the PC.

## 4. New installs choose a look

Setup gets a short **Choose a look** step (decided 2026-12-25) on both apps: the six themes as small previews and System / Light / Dark, with **Classic already selected**, so Next keeps it. Updating keeps Classic and shows nothing new in setup.

- **Built on Day 7:** the step is the theme and light-or-dark choices from Appearance, shared with it (`appearance-choices.tsx` on both apps), as the first screen of setup; a pick shows at once and the theme syncs.

## 5. Built so it stays right

- **One token set** in `packages/shared/src/appearance/`: each theme's light and dark values (colours, fonts, radius, spacing, shadow, presentation choices) as data, checked with Zod when loaded; the PC turns it into CSS variables, the phone into NativeWind variables, and the phone's widget gets the current theme's colours written for it by the app.
- **Colours moved to pass** (decided 2026-12-25): five of the proposals' colours by a small step (Calm's accent and warning, Focus's muted text and warning, Journal's accent), and six of **Classic's**, which failed as the app is today: in light the warning text (#d48e00 → #996600), success and accent text; in dark the error text (#cc3336 → #db6e70), success text, and the labels on blue buttons (white → dark navy). Classic looks the same at a glance.
- **A contrast test** fails on any theme whose text, muted text or accent text is hard to read on its background or panels (WCAG AA: 4.5:1 for text, 3:1 for large text and controls), light and dark.
- **Screenshots** (decided 2026-12-25, a change to R39 for the phone): on the PC, Playwright opens the Vite build with made-up data and compares 14 images in CI (each theme in its own layout, light and dark, plus one mixed pair: Journal in the icon rail). Built on Day 4 in `apps/desktop/looks/`: Microsoft Edge (WebView2's engine) runs the real pages with a stand-in for the Rust shell that answers the database from an in-memory SQLite holding a made-up day, so the job runs on Windows (`desktop-looks` in CI). On the phone, a test fails on any fixed colour in screen code (only theme tokens), and the 14 matching screenshots are taken on the emulator for each test build to be looked at.
- **No new runtime dependency** except the font files (`@fontsource-variable/*` on the PC; `expo-font`, already part of Expo, on the phone); Playwright is a dev dependency (Apache-2.0). The fonts are OFL-1.1, added to `pnpm licenses:check` for fonts only: they ship as separate font files, never combined with code.

## 6. v0.9.1: your own colours and the extras

From [R39](../open-questions.md#resolved), moved to [v0.9.1](../roadmap.md#v091--your-own-colours-and-appearance-extras) (decided 2026-12-25), and **planned in detail 2026-12-25** ([R44](../open-questions.md#resolved)).

### Your own colours

- **Which colours:** for the theme you are on, its **accent**, **background** (the page), **panels**, **text**, **muted text** and the three **chart colours**, separately for light and dark. The rest is worked out from these, as the themes do now: insets and selected rows from the panel and accent, the label colour on accent buttons (dark or light, whichever reads), lines from the text. Success, warning and danger stay the theme's.
- **How you pick:** each colour shows about twelve swatches that suit the theme and a box for a `#hex` code; on the PC **More…** opens Windows' own colour picker. No new library on either app.
- **Make dark from light:** fills the dark colours from your light ones (darker page and panels, lighter text, the accent lifted until it reads), as a starting point you can change.
- **Reset to default**, per theme: the theme's own colours again.
- **Hard to read:** when a pairing a page uses falls below WCAG AA (the same pairs the theme test measures), a warning under the colour says which (*Text on this accent is hard to read*). It warns, it doesn't refuse.
- **Synced** like the theme (the `appearance.colours` preference, [ADR-0040](../decisions/0040-themes-as-tokens-and-synced-preferences.md)); **Use different colours on this PC** (or phone) keeps a device's own, as *Use a different theme here* does.
- **Follow the system's accent**, each device, off by default: on the PC **Follow Windows' accent colour**, on the phone **Follow Android's wallpaper colour** (Android 12 and later; hidden on older phones; read through the native module the widget already has). It replaces the accent only; the hard-to-read warning still applies.
- **Category colours** are set on each category, on the PC's Categories page (swatches + hex as above), and sync with the category. Today a category's colour comes from a built-in list; the categories table already has a colour column.

### Sample, density, motion, contrast

- **A sample card** at the top of Appearance on both apps: a small made-up Today (the date with the day's numbers, two entries, a task) drawn with your theme, colours and density, so a change shows before you leave the page. The app changes at once, as now.
- **Compact / Comfortable** density, each device (like Layout and Light or dark), on both apps; Comfortable is today's spacing and the default. Compact tightens rows, cards and the gaps between them; on the phone touch targets stay at least 48 dp.
- **Reduce motion** follows the system: Windows' *Animation effects* and Android's *Remove animations*. No switch in Avchetan. With it on: the dock appears without sliding, swipes and sheets don't animate, the phone's tabs change without a transition.
- **Windows high contrast** (forced colours): the theme steps aside and Windows' colours draw the PC's windows; Mica already turns off.

### Added by the user on 2026-12-25, after v0.9.0 shipped

- **A drawn mic icon.** The 🎤 emoji looks stuck on: it has its own colours and shape and can't take the theme's. Draw a microphone in the icon set (`packages/shared/src/appearance/icons.ts`, the same line style as the tab icons, following the theme's line width and colour) and use it everywhere the emoji is: the phone's capture box, the PC dock, the widget (as a vector drawable) and the help texts that say *Tap 🎤*.
- **The Quick capture widget as a card with today** (chosen from four designs: a cleaner bar, Write and Speak halves, this card, round buttons only). 4×2: the date, today's count of entries and tasks still due, and below them the write bar with the pen icon, the hint and the mic in an accent circle. It follows the theme as now, and refreshes after a capture, after a sync and at midnight. Tapping the top opens Today; the bar opens the capture box, the mic starts dictation.
- **Swipe sideways to change the day** on the phone's Today (the week row already swipes a week). Task rows already swipe right for Done and left for Tomorrow, so a swipe that starts on a task row keeps doing that; anywhere else on Today (heading, summary, entries, empty space) it goes to the day before or after ([R43](../open-questions.md#resolved)).

## Plan

v0.9.0, one PR per day, each merged before the next starts and tried in the demo copy when it changes what you see (decided 2026-12-25, as [R34](../open-questions.md#resolved)):

1. ✅ 2026-12-25. **Tokens:** [ADR-0040](../decisions/0040-themes-as-tokens-and-synced-preferences.md) finished; `packages/shared/src/appearance/` with the token schema and the six themes' light and dark values taken from the proposals; the contrast test.
2. ✅ 2026-12-25. **Synced preferences and the PC's Appearance:** the `preferences` table in both dialects with migrations, repository, sync and server; Settings → Appearance (Theme, Mode, *Use a different theme here*) on the PC; the PC applies tokens at runtime; fonts bundled.
3. ✅ 2026-12-25. **The PC's layouts and menus:** the four layouts and the Layout setting, the regrouped menus, Today's name, the search box and Ctrl+K palette, the Screen time page.
4. ✅ 2026-12-25. **The PC's themes on the pages:** Today's presentations, column width, summary row, shapes and shadows; the dock follows the theme; real Mica; the Playwright screenshot tests in CI.
5. ✅ 2026-12-25. **The phone's Appearance and tab bars:** tokens, fonts (`expo-font`), Settings → Appearance, theme sync, the four tab bars and the regrouped More, the Screen time page.
6. ✅ 2026-12-25. **The phone's themes on the pages:** Today's presentations and the rest, the widget follows the theme, the no-fixed-colours test, the emulator screenshots.
7. ✅ 2026-12-25. **`/open`, short commands and Choose a look:** the page list shared by both apps, typo-tolerant matching and suggestions, plain words through the AI; the setup step on both apps.
8. ✅ 2026-12-25. **Accessibility, the user guide and a review:** a new *Appearance* page, screenshots retaken where the menus changed, *Updating to v0.9.0* (the hub first: an older hub holds the theme until updated, as in [R40](../open-questions.md#resolved)), screen-reader names for every new control. *Built:* every new control already had a name; the review found that the phone's chips never said which was chosen and the Plan and Insights names weren't announced as tabs, so they now are, section names on the phone are headings, and `pnpm a11y:check` fails on a radio, tab, checkbox or option without its chosen state. The PC's pictures were retaken in the demo copy and the phone's on the emulator, with made-up entries; the four hub pictures (checklist, Hub & sync, Setup check, pairing code) are cropped to the page, because the demo copy can't run its hub beside an installed one.
9. ✅ 2026-12-25. **Test build and release.**

v0.9.1, one PR per day as before, the user's three first (decided 2026-12-25, [R44](../open-questions.md#resolved)):

1. ✅ 2026-12-25. **The mic icon:** drawn in the icon set; the phone's capture box, the PC dock, the help texts; the widget's mic as a vector drawable. *Built:* `mic` and `stop` in `icons.ts` (■ while listening is the stop square now); the widget's `capture_widget_mic.xml` is the same shape, coloured by the accent through `setColorFilter`; the plugin test refuses an emoji in the widget's layout.
2. ✅ 2026-12-25. **The widget card:** the 4×2 layout, today's numbers written for the widget after a capture, a sync and at midnight, the three tap targets. *Built:* the provider picks the card or, at one row tall, the old bar; the app writes the counts (`setToday` in the `widget-look` module) whenever Today's entries or tasks change while it runs, with tomorrow's line ready so the provider switches to it at midnight (an inexact alarm, no new permission). A sync in the background while the app is closed shows on the widget the next time the app runs. With the app lock on, the card shows only the date. *Still due* counts as Today's summary does (overdue tasks not included). The plugin is split into `plugins/capture-widget-parts/`. [android-widget.md](android-widget.md).
3. ✅ 2026-12-25. **The day swipe** on the phone's Today, anywhere but task rows. *Built:* `src/ui/day-swipe.tsx` wraps the day below the week strip in a gesture-handler pan that starts after 30 px sideways, later than a task row's Swipeable (10 px), so a row keeps its swipe; moving 15 px up or down first is a scroll. A swipe changes the day when it is 80 px long or a quick flick; while it moves, the day follows the finger a little (a quarter, at most 48 px) and springs back. The week strip keeps its own week swipe. No screen-reader action was added: TalkBack users pick the day in the week strip.
4. ✅ 2026-12-25. **Own colours, the data:** the `appearance.colours` preference and its per-device override, the colours worked out from the six you set, *Make dark from light*, the hard-to-read check, tests. *Built:* `packages/shared/src/appearance/own-colours.ts` (the schema, `withOwnColours`, `makeDarkFromLight`), `readability.ts` (every pairing a page uses, with the sentence to show and the colours it depends on; the theme test uses it too) and `packages/core/src/appearance/colours.ts` (the preference, `appearance.own_colours` and `appearance.system_accent`, `shownPalette`, the `appearance.setColours` action); `loadAppearance` now carries the colours. *Make dark from light* gives your hues the brightness of the theme's own dark page, panels and text, so its success, warning and danger colours still read, then lifts text, accent and chart until they do; a test checks it on all six themes. Nothing on screen changes yet: the apps draw with `shownPalette` from Day 5 and 6. Details in [ADR-0040](../decisions/0040-themes-as-tokens-and-synced-preferences.md).
5. ✅ 2026-12-25. **Colours on the PC:** Settings → Appearance → Colours (swatches, hex, Windows' picker), Reset, the warning, Follow Windows' accent colour; category colours on the Categories page. *Built:* `appearance-colours.tsx` with a **Light / Dark** switch for which colours you change (it starts on the one shown), a `ColourField` per colour (`colour-field.tsx`: the theme's own, eleven swatches from `swatchesFor` in shared, a hex box, **More…**), **Make dark from light** on Dark, **Reset to default** (both), and the two device switches. Each hard-to-read warning shows once, under a colour of the pair that you set. Both windows draw with `shownPalette`. Rust: `system_colour.rs` reads Windows' accent in the shades Windows uses for text (`AccentDark1` on light, `AccentLight2` on dark), again whenever a window comes to the front, and opens Windows' colour picker (`ChooseColorW`, a feature of the existing `windows-sys`, no new dependency). The category colour (`category.setColor`, one colour for light and dark) opens from the dot before its name, with the eight built-in colours as swatches. Tried in the demo copy: swatches and hex, the warning, Make dark from light, Windows' accent, a category's colour, and the picker opening and returning on Cancel.
6. **Colours on the phone:** More → Appearance → Colours, Reset, the warning, Follow Android's wallpaper colour.
7. **The sample card and density** on both apps.
8. **Reduce motion and high contrast, the guide and a review:** *Updating to v0.9.1* (a v0.9.0 hub already syncs the colours: they use the same preferences table; a device still on v0.9.0 ignores them), screen-reader names for every new control, screenshots.
9. **Test build and release.**

## Not planned

- More than four layouts, theme files to share, dark mode on a schedule (R39).
- Different page content per theme: themes change how a page looks, never what it holds.
- Every theme × layout combination in screenshot tests: each theme in its own layout plus one mixed pair.
- Phone screenshots compared in CI (an emulator job in every run): checked by hand per test build instead.
