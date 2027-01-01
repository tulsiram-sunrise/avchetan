# Commands in the capture box

Type `/` in the capture box on Windows to do something instead of logging it (the phone has `/done`, `/undo`, `/plan`, `/open` and the short commands for pages: see [On the phone](#on-the-phone)). The label above the box changes from **Capture** to **Command**, and a line under the box always says what **Enter** will do. Nothing happens until you press Enter.

You can also make [your own commands and shortcuts](teach-avchetan.md).

## The commands

| Type | What happens |
|---|---|
| `/done foam roll` | Marks the open task that best matches the words as done. The start of a word is enough: `/done plumb` finds "Call the plumber". If two tasks match equally, pick one with ↑ and ↓, then press Enter |
| `/find dentist` | Shows the first 5 entries with these words under the box, the words marked. ↓ and Enter open an entry's day; Enter in the box opens [Search](capture-on-windows.md#find-an-entry) with the words, for all the results and filters |
| `/brief` | Makes today's [daily brief](daily-brief.md) now and opens Today |
| `/sync` | Syncs with your hub or server now, and says how it went |
| `/undo` | Undoes the last thing you did in the capture box: deletes the entry you just saved (and what the AI made from it), or undoes the last command. The line under the box says which, for example *Undo: delete “Bought milk…”* |
| `/settings` | Opens Settings. Add a tab to go straight there: `/settings privacy`, `/settings ai`, `/settings voice`, `/settings sync`. The tab name as shown works too, in any case: `/settings Hub & sync`, `/settings daily brief` |
| `/lock` | Locks Avchetan now, if the [app lock](app-lock.md) is on |
| `/unlock` | Unlocks Avchetan with Windows Hello |
| `/open trends` | Opens a page or a Settings tab by name: `/open people`, `/open settings screen time`, `/open appearance`. Small typos are fine (`/open trnds`). While the words fit several pages, the line under the box lists them: pick one with ↑ and ↓, then press Enter. *Since v0.9.1* `/open` can be left out when every word names a page: `/setting appearance`, `/screen time` |
| `/today`, `/tasks`, `/people`, `/trends` | Open that page at once. `/days`, the old name, opens Today too |
| `/search plumber` | Opens Search with the words, or Search alone |
| `/teach when I type gym, log a workout` | The AI turns what you want into a [command or shortcut of your own](teach-avchetan.md) and opens it in Settings for you to check. `/teach` alone opens the place to type it |
| `/plan free 10 to 6: report 2h, gym, call the bank` | The AI reads this into a [day plan](capture-on-windows.md#see-what-was-organized) and opens it for you to check. Name a day (`/plan tomorrow: …`), or up to three, for another day than today. Ask for a routine (`/plan a daily routine: work 9 to 6, gym, sleep by 11`) to get [routines](capture-on-windows.md#see-what-was-organized) that repeat instead. `/plan` alone opens the page |

Type `/` alone to see this list in the box. You don't need to type a whole name: a few of its letters in order find it, such as `/ulk` for `/unlock`, `/stg` for `/settings` or `/dn` for `/done`. A word from a command's description works too (`/hub` finds `/sync`), and so do words Avchetan has learned for a command. The best match is first and lit; **Enter** runs it, **↑/↓** pick another and **Tab** fills it in. A command that needs words, such as `/done`, is filled in for you to finish. When nothing matches, the line under the box says *Enter asks the AI to read it as one*.

After a command that changed something, an **Undo** button shows for 10 seconds. `/undo` works for longer, until Avchetan restarts: it remembers your last 20 entries and commands from the capture box, and undoes the newest first. The **Undo** button takes back that command, even if you saved something since, and `/undo` takes back what its line names. An undo that fails stays on the list, so you can try again. An undo syncs to your other devices like any other change. **Ctrl+Z** in an empty capture box does the same as `/undo`.

To save an entry that starts with `/`, begin it with `//`. For example, `//etc/hosts edited` is saved as `/etc/hosts edited`.

While Avchetan is [locked](app-lock.md), `/lock`, `/unlock` and `/settings` work as usual. Other commands, `/undo` and Ctrl+Z included, ask for Windows Hello first.

## On the phone

The phone's capture box has `/done`, `/undo`, `/plan`, `/open` and the short commands `/today`, `/tasks`, `/people`, `/search` and `/trends`. Type `/` in the box and it shows them; tap one to fill it in. Instead of **Save**, the box then shows what the command will do, for example **Done: Call the plumber**. Tap it to run it. When several tasks match, tap the one you did.

- `/done plumb` marks the matching open task as done, as on the PC. **Undo** appears under the box until you type again.
- `/undo` takes back the newest of: the last entry you saved from the box, or the last `/done`. It remembers the last 20 while the app is open.
- `/plan free 10 to 6: report 2h, gym` opens [Plan my day](capture-on-android.md#plan-my-day), where the AI reads your words into a plan to check. `/plan` alone opens the page. *Since v0.12.0.*
- `/open` and the short commands open pages as on the PC, and the screens under **More → Settings** (`/open appearance`, `/open sync`). To look for one by hand, use the box at the top of **More** ([Find it by typing](capture-on-android.md#the-tabs-and-more)). Review and Categories are on the PC only, and the box says so. *Since v0.9.1* `/open` can be left out when every word names a page (`/setting appearance`).
- The commands you [taught on your PC](teach-avchetan.md#on-the-phone) are in the list too, marked *yours*. *Since v0.11.0.*
- The other commands (`/find`, `/brief`, `/sync`, `/settings`, `/teach`, `/lock`, `/unlock`) are on the PC only for now, and the phone doesn't ask the AI to read an unknown command.
- To save an entry that starts with `/`, begin it with `//`, as on the PC.
- While the app is [locked](app-lock.md), writing works but commands don't: the box shows **Unlock** first, so no task titles are shown to someone else.

A task done on the phone is done on your PC after the next sync, and an undo syncs back the same way.

## When you type something else

`/finish the plumber thing` isn't a command. Press **Enter** and the AI reads it as one:

> AI reads this as **/done plumber** → Done: Call the plumber
> Enter to run · Esc to cancel

It runs only when you press **Enter** again. **Esc** cancels. Opening a page is different: `/show me my tasks` read as **/open tasks** opens Tasks at once, since opening a page changes nothing.

The AI sees only what you typed after `/` and the list of commands. It never sees your tasks or entries; finding the task happens on your PC. It uses the model that answers your questions: your hub's, when **Who answers your questions?** is **My hub**, otherwise this PC's (or its model for organizing if you haven't chosen one) ([AI models](ai-models.md)). Your earlier confirmed readings go with it, but never your tasks or entries. Without a model, offline, or when the hub can't be reached, unknown commands don't work, but the commands above always do. A hub older than this version says *Your hub needs an update to do this* ([hub_outdated](troubleshooting.md#hub_outdated)).

## It learns what you mean

When you confirm what the AI read, Avchetan remembers it:

- **The first word becomes a shortcut.** After `/finish the plumber thing` → `/done plumber`, the word `finish` means `done`. Next time, `/finish the dentist call` runs as `/done` straight away, without asking the AI. The box shows "finish = done (learned)".
- **The phrase becomes an example** for the AI, so other ways of saying things get read better too. The last 20 are kept.

To see and remove what it learned, open **Settings → Capture box → Commands**. **Forget** removes one. Untick **Learn from commands I confirm** to stop learning. What's learned stays on this PC.

## Check it worked

1. Make sure you have an open task, for example by logging `Need to call the plumber tomorrow`.
2. Open the capture box and type `/done plumber`. The line under the box says **Done: Call the plumber**.
3. Press **Enter**. The task is done, and **Undo** appears for 10 seconds.
4. Type `/undo` and press Enter. The task is open again.

## Common problems

- **"No open task matches …"**: no open task has those words. Use a word from its title, or find it in **Tasks** ([Troubleshooting](troubleshooting.md#command_no_match)).
- **"Couldn't read this as a command"**: the AI couldn't map your text to a command. Type `/` alone to see the list ([Troubleshooting](troubleshooting.md#command_unknown)).
- **"Reading commands needs a model"**: choose a model in **Settings → AI → AI models**.
