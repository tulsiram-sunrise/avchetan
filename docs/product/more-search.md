# Search in the phone's More tab (v0.11.1)

**Status:** planned and built 2026-12-31 ([R49](../open-questions.md#resolved)); released 2027-01-01 as [v0.11.1](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.11.1). Roadmap: [v0.11.1](../roadmap.md#v0111--the-hubs-data-encrypted), as its own PR beside the encryption steps.

## Why

**More** lists 26 items, 14 of them settings, in one long scroll. A setting inside a page is harder still: you have to know that the evening reminder is under *Daily brief*. The PC has a box for this at the top of its window ([new look](new-look.md)); the phone has only `/open` in the capture box.

## What it does

A search box stays at the top of **More** while the list scrolls. The keyboard opens only when you tap the box.

| You type | You see |
|---|---|
| nothing | The groups as today |
| `backup` | *Your data*, with *Backups* under it |
| `evening` | *Daily brief*, with *Evening reminder* under it |
| `apearance` | *Appearance*: small typos are fine, as in `/open` |
| `dentist` | *Nothing in the menu matches*, and **Search your entries for "dentist"**, which opens Search with the words |

- **It finds** every item in More by its name, its hint and other words for it, and **single settings inside a page** (decided 2026-12-31). A setting's result names its page, and tapping it opens that page.
- **It doesn't find** entries, tasks or people: Search does that, and is one tap away when nothing matches.
- Results are one list, best first, without the group titles. An item with several matching settings shows once, with those settings under it.
- **✕** or Android's Back clears the box; Back again leaves the tab. Coming back from a page keeps the words, so the next result is one tap away. Leaving the tab clears them.
- Everything is on the phone, with no AI and no network. What you type is never logged.

## How

- Matching reuses `rankPlaces` from core, the code behind `/open`, so both find the same pages for the same words. The box also looks in the hints and group titles, which `/open` doesn't. A word in a hint counts less than one in a name, and must be spelled right.
- The brief's switch *Remind me* is now called *Evening reminder*, so that it is found by the name its page shows.
- One list per page holds the names of the settings on it, as the page shows them. The menu's names, hints and words are in one list (`src/navigation/menu.ts`) that the menu, the box and `/open` use, so a new page can't be in one and missing from the other.
- **Tests:** every screen under `app/settings/` is in the list; every setting named in the list is on its page, so a renamed one can't leave a dead result; the table above.
- The box and each result have names for a screen reader, and the number of results is announced.

## Done when

- Each row of the table works on a real phone, in light and dark and with large text.
- Every page in More and every setting with its own title can be found by its name.
- The guide's [Android page](../user-guide/capture-on-android.md) describes it.

## Not in this version

- Scrolling to the setting or marking it on its page.
- The PC: its top box already opens pages and Settings tabs. Finding single settings there can follow if this works well.
