# Teach Avchetan (v0.11.0)

**Status:** planned in detail 2026-12-29 ([R47](../open-questions.md#resolved)); released 2026-12-31 as [v0.11.0](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.11.0). Builds on [command mode](command-mode.md) and [R37](../open-questions.md#resolved). Roadmap: [v0.11.0](../roadmap.md#v0110--teach-avchetan). Architecture: [ADR-0044](../decisions/0044-taught-recipes-synced-table.md).

## Why

Small wishes (*log my usual workout in one word*, *show me yesterday and today for standup*) each needed a new version of the app. With this release you describe the wish in plain words, the AI turns it into a short list of things the app already does, you check it, and from then on it runs without a model.

It never runs code a model wrote, never makes new screens or kinds of data, and has no timed triggers.

## Two kinds

| Kind | Example | Typed as |
|---|---|---|
| **Your own command** | `/standup` shows yesterday's done tasks and today's due ones | `/` and its name |
| **Capture shortcut** | `gym` logs a 60-minute workout under Health | the word alone, as an entry |

Both are saved as a **recipe**: a name, the kind, and checked steps or values.

## 1. Your own commands

### Steps

A command has 1 to 8 steps, run in order, each from this fixed list:

| Step | Does | Changes something | Undo |
|---|---|---|---|
| `log` | Saves an entry with this text, organized later like any other | Yes | Deletes the entry |
| `add_task` | Adds a task, with a due day if given | Yes | Deletes the task |
| `done` | Marks the open task that best matches the words as done | Yes | Reopens it |
| `show` | Lists tasks done, due or overdue, what you wait on, or entries (with words or a tag), for a day or range | No | – |
| `find` | Opens Search with the words | No | – |
| `open` | Opens a page or Settings tab | No | – |
| `brief` | Makes today's brief | As `/brief` | None, as `/brief` |
| `sync` | Syncs now | No | – |
| `lock` | Locks the app | No | – |

- **Days are relative:** `today`, `yesterday`, `tomorrow`, a weekday (the next one for a due day, the last one for `show`) or the last 7 days. They are worked out from the user's local date at each run.
- **One blank:** `{words}` in a step is filled with what is typed after the name. `/bug login page is slow` with the step *add task "Fix: {words}"* adds *Fix: login page is slow*. A command with a blank and no words says what to type.
- `find`, `open` and `lock` leave the box, so at most one of them is allowed, as the last step.
- A command can't run another taught command.

### Running

The line under the box says what Enter will do, as for every command.

- **No change or one change** runs on the first Enter.
- **Two or more changes** list every change and wait for a second Enter (decided 2026-12-29; the rule command mode already set).
- `show` results appear under the box, up to 10 lines a step with *and 4 more*. On the phone they appear in the same place.
- Everything is checked before the first change: if `done` matches no task, nothing runs. If a change then fails, the ones before it are undone and the message says so.
- **One Undo** takes back all of the command's changes, newest first, from the button, `/undo` or Ctrl+Z. A sync or brief isn't undone, and the preview says so.
- `done` with several equal matches asks which task, as `/done` does. Two such steps in one command can't run: the line asks for more of a task's words.
- The second Enter runs exactly what the first one showed. If a sync finishes a listed task in between, the box shows the new steps and asks again.
- A sync or brief that fails doesn't take the changes back; the result says so. A `brief` step makes the brief without opening Today.
- A weekday means the **next** one for a due date and the **last** one for `show`, never today.
- Your commands are in the `/` list, marked *yours*. A name you taught wins over a word command mode learned.
- **While the app is locked**, taught commands ask to unlock first, and their names aren't listed.
- **On the phone** buttons take the place of Enter: **Run /leaving** shows under the list of steps, and a command with several changes then asks **Yes, make 3 changes**. **Cancel** takes the first button's place, so a double tap changes nothing. After a `lock` step the box stays open and shows nothing written before.
- A Settings page saved on the PC opens the phone's closest one (*Hub & sync* opens *Sync*). A page the phone doesn't have stops the command before any change, and the line says so.

## 2. Capture shortcuts

A shortcut holds the values of one activity: title, category, metrics from the [registry](../architecture/data-model.md#metric-key-registry), and optionally a project and tags. One metric can be marked as the one a typed number replaces.

| Typed | Result |
|---|---|
| `gym` | Workout, 60 min, Health |
| `gym 45` | Workout, 45 min, Health |
| `gym was closed today` | A normal entry for the AI |

- **Whole entry, plus a number** (decided 2026-12-29). Capitals and spaces around it don't matter. A number needs a metric to replace; without one, `gym 45` is a normal entry. A number the metric's checks refuse is a normal entry too.
- **The box shows it before Enter:** *Workout · Duration: 1 h · Health*. While the app is locked, the shortcut still works but the line isn't shown. **Esc** drops the shortcut: Enter then saves the text as a normal entry, and a second Esc closes the box. On the phone, **Make it a normal entry** does the same. (Esc alone never saves, so closing the box can't log something by accident.)
- **Still one local transaction** (non-negotiable rule 1): the entry is saved with the typed text, and its activity is written with it, through the code that applies an AI answer. The entry is marked organized, so no model reads it, and it works offline.
- Undo deletes the entry and its activity. The activity can be edited like any other. Those edits don't become correction examples, since no model made a mistake.
- A shortcut without a project gets the one a [window rule](window-context.md) gives, as an AI entry does. One with a private tag makes the entry private.
- If the shortcut's activity can't be saved, the words are saved as a normal entry.
- A newer version's one-time re-organizing of older entries skips these.
- **Organize again** on such an entry sends it to the AI, as for any entry.
- Changing a shortcut changes later entries only.
- A shortcut works in the capture box on both apps. Dictated text, text with a copy attached and Share to Avchetan don't use it, since a stray word there is more likely.

## 3. Teaching (PC)

**`/teach <what you want>`** in the capture box, or **Settings → Capture box → Taught → Teach something new**.

1. Type it: *when I type gym, log a 60 minute workout under health*.
2. The AI answers with a recipe. The app checks it and fills in the form in the main window, the same one as by hand, with what it couldn't match or save said beside it. *Try it* shows what would happen now, with what you'd type if it needs words, and changes nothing.
3. Change any part, then **Save**. Nothing is saved before that.

- **The AI sees** the words typed, the list of steps and the metric names. Never entries, tasks, category names or project names: it returns *health* as written, and the PC matches it to a category. No match leaves the field empty for the user to pick; teaching never creates a category.
- **Which model:** as for unknown commands: the hub's answers model when the hub answers, through `POST /v2/teach`, else this PC's. A hub without the route gives `hub_outdated`.
- **While it reads,** opening a form by hand wins: the answer is dropped and the wish stays in the box.
- **A bad answer** (an unknown step or day, no steps or more than 8) gets one more try, then is refused with `llm_invalid_output`. A name Avchetan uses itself is shown in the form to change.
- **When it can't be done** with these steps, the AI says so in one line and nothing is made: *Avchetan can't send email*.
- **Without a model,** **Make one by hand** opens the same form empty. So the whole feature works with no AI at all.
- **Names:** one word, 2 to 24 letters, digits or dashes, with at least one letter, in any language. A built-in command's name or alias is refused, and so is a name already taught for that kind. If a later version adds a built-in command with that name, the built-in one wins and the list says *Rename it to use it*. A taught name wins over a word learned from a confirmed reading.
- A shortcut's word may be common, so the preview counts how many past entries were exactly this word (*You wrote just "gym" 12 times*). The count is made on the PC.

## 4. The list

**Settings → Capture box → Taught** on the PC, and **More → Settings → Taught** on the phone: each recipe with its kind, what it does in one line, and a switch.

- **PC:** teach, edit, turn off, delete (with Undo).
- A row that can't run says why and what to do: a name Avchetan now uses itself, or a shortcut whose category or project was archived or deleted.
- **Phone:** runs everything; turn off and delete (with Undo) only (decided 2026-12-29: the PC teaches, the phone runs).
- A recipe from a newer version with a step this device doesn't know is listed as *Update Avchetan to use this* and never runs in part.
- Taught commands join the `/` suggestions on both apps, marked *yours*.

## Errors

New codes, each with a fix and a [troubleshooting](../user-guide/troubleshooting.md) section: `teach_not_possible`, `teach_needs_model`, `recipe_name_taken`, `recipe_needs_update`, `recipe_failed`.

## Privacy

Recipes are your words, so they are treated like entries: synced only to your own hub or server, included in exports, never logged. Logs hold the kind, the number of steps and the outcome.

## Plan

One PR per step, merged before the next. Each visible step is tried in the demo copy first.

| Step | What |
|---|---|
| 1 | The `recipes` table in both dialects, the recipe schema, repository and write actions, sync tests ✅ 2026-12-31 |
| 2 | Running commands: all steps, the preview, the second Enter, one Undo; on the PC ✅ 2026-12-31 |
| 3 | Capture shortcuts on the PC ✅ 2026-12-31 |
| 4 | Taught in the PC's Settings: the list and the form by hand ✅ 2026-12-31 |
| 5 | Teaching with the AI: the prompt, `/teach`, `POST /v2/teach`, the live test with a free model ✅ 2026-12-31 (7 of 7 wishes with granite4.2:8b in Ollama) |
| 6 | The phone: running both kinds, the list ✅ 2026-12-31 |
| 7 | The guide (a new page), privacy, troubleshooting; a review ✅ 2026-12-31 (found and fixed: a form opened while the AI read was cleared; saving on the PC waited for a network) |
| 8 | Test build, release v0.11.0 ✅ 2026-12-31 (test build tried on a real PC and phone) |

## Done when

- *gym* and *gym 45* log the right activity offline, with a test that counts zero model calls; *gym was closed today* goes to the AI.
- A command taught on the PC runs on the phone after a sync, and one Undo there takes back all its changes on both.
- A model answer with an unknown step, a bad day, too many steps or a built-in name is refused (tests with the mock model).
- The teaching request holds no entry, task, category or project name (fetch spy test).
- Everything except step 3's AI reading works with no model set.
- The guide has a page with examples to copy.

## Not in this version

- Teaching on the phone.
- Timed or automatic triggers, conditions, and commands that call commands.
- Changing many rows at once (*move all overdue tasks*).
- Shortcuts that make a task, or more than one activity: a command does that.
