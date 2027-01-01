# Capture on Windows

**Goal:** write something down in two seconds, from any app.
**You need:** Avchetan running (its icon is in the system tray, near the clock).

## Write an entry

1. Press **Ctrl+Shift+Space**, from any app. A bar opens in the upper part of your screen. On Windows 11 the desktop shows through it, blurred; on Windows 10 it is a plain panel.
2. Type what happened or what you need to do, for example `Walked 30 minutes, remind me to buy milk tomorrow`.
3. Press **Enter** to save it. The box empties and says *✓ Saved · Ctrl+Z to take back* for a few seconds; the entry appears underneath, *Pending* until the AI has organized it, then *Organized*.
4. Press **Esc** (or click anywhere else) to close the box. Esc first steps back out of a list or an answer: see [Use the box with the keyboard](#use-the-box-with-the-keyboard).

![The capture box with a new entry typed in, and the latest entries underneath marked Organized](images/capture-on-windows-dock.png)

Need more than one line? Press **Shift+Enter** to start a new line; the bar grows with it.

The chip at the left of the box says what Enter will do, and changes as you type:

| Chip | When |
|---|---|
| ✎ **Entry** | Plain text: saved as an entry |
| 🔒 **Private** | The text has `!private` or a [private tag](#add-tags-and-keep-entries-private): saved as a private entry |
| ? **Ask** | The text starts with `?`: a [question](#ask-about-your-entries) |
| / **Command** | The text starts with `/`: a [command](commands.md) |
| 🔍 **Find** | The text starts with `/find`: a search |

The list under the box (your latest entries, a list of commands, an answer) shows only when there is something in it.

While you type, chips under the box show what Avchetan reads from your text, with no AI: the tags (with 🔒 when a tag makes the entry [private](#add-tags-and-keep-entries-private)) and the dates your day words mean, such as *tomorrow → Sun, 15 Nov*. A weekday on its own shows both its coming and its last date (*friday → Fri, 20 Nov or Fri, 13 Nov*): the AI picks by what you wrote (*will* or *did*). They are only hints; the AI still organizes the entry afterwards.

The line at the bottom of the box shows how things stand, from this PC alone: tasks **due today**, entries waiting **to organize** and, with a hub or server, entries waiting **to send** and a dot for the hub (green: synced; amber: syncing or offline; red: not synced, point at it for why and when it last synced). Click an item to open its page: due today opens **Tasks**, to organize opens **Today**, the dot and to send open **Settings → Hub & sync**.

Half-written text is kept, even if you close the box or restart your PC.

## Bigger text and the keyboard

Avchetan follows Windows' **Text size** (Settings → Accessibility → Text size): every window grows with it, from 100% to 225%. A change shows the next time you click into an Avchetan window. Everything can be reached with **Tab**, and the control you are on has a ring around it. Screen readers such as Narrator say each button's name, including icon buttons.

## Use the box with the keyboard

You can type as soon as the box opens, and after you click anything in it the keyboard goes back to the text box.

| Key | What it does |
|---|---|
| **↓** in an empty box | Moves into the list underneath: your latest entries, or the sources of an answer |
| **↓** while typing a command | Moves to the next command in the list (the first, the best match, is already lit) |
| **↑ / ↓** | Moves through the list; **↑** on the first row goes back to the box |
| **Enter** on an entry | Opens that entry's day in **Today** |
| **Enter** on a command | Runs it (a command that needs words, such as `/done`, is filled in for you to finish) |
| **Tab** | Fills in the lit command (`/ulk` → `/unlock `) |
| **Ctrl+Z** in an empty box | Takes back the entry you just saved, like `/undo`. With text in the box it undoes typing as usual |
| **Esc** | One step back: leaves the list, then closes an answer, then closes the box |

Typing a letter while a row is highlighted goes into the box as usual.

**Rather talk?** Hold the shortcut instead of pressing it, or press the mic in the box, and say it. The text appears in the box for you to check. It works offline once you've downloaded a speech model in **Settings → Voice**: see [Voice](voice.md#on-the-pc).

## Add tags and keep entries private

- Type `#` before a word to tag the entry: `#health`, or `#health/knee` for a tag inside another tag.
- Type `!private` anywhere in the entry to keep it from online AI: only an AI on your own PC or hub reads it. A 🔒 shows before it on **Today**. More in [Private entries](ai-models.md#private-entries).
- **Always private for some topics:** add tags such as `health` under **Settings → AI → Private tags**. Any entry you tag `#health`, or `#health/knee`, is then private without typing `!private`.
- **Change it later:** open the entry's **Options** on **Today** and click **Make private** or **Make normal**.

## Window context and rules

When you press the shortcut, Avchetan notes which app you were in and its window title, for example *Visual Studio Code · api.ts — my-project*. It shows under the box, and the entry keeps it: **Today** shows *from Visual Studio Code* under the entry, and the AI uses it as a hint.

- **Don't keep it for one entry:** click **×** at the end of that line before you save.
- **Pause it for an hour:** right-click the tray icon → **Pause window context for 1 hour** (with [screen time](screen-time.md) on, **Pause window context and screen time for 1 hour**: one pause for both). While paused, the same item says until when and resumes it early. It turns back on by itself.
- **Turn it off:** **Settings → Capture box → Window context → Note the window I was in**.
- **Browsers:** only the browser's name is kept, never the page you're on, unless you turn on **Keep page titles in browsers**.
- **Apps never noted:** password managers (1Password, Bitwarden, KeePass, KeePassXC, Dashlane, LastPass) are on the list under **Never note these apps**. Nothing at all is kept for them. Add any app by its file name, or from **Recent apps**, which lists the apps you used the shortcut over lately.
- Opening the box from the tray icon notes nothing: the window in front then is the taskbar.

**Rules** file entries for you. A rule says: in this app, with a title like this, the entry belongs to this project and gets these tags. For example *App* `Code.exe`, *Title contains* `my-project`, *Project* Engineering, *Tags* `my-project`.

1. Open an entry's **Options** on **Today** and click **Make a rule from this**. The app and the whole title are filled in.
2. Shorten the title to the part that matters, choose a project (or **New project…** to add one there) and add tags. The form says whether the rule still matches that entry.
3. Click **Add rule**.

From then on, an entry typed over a matching window gets the tags as if you had typed them, and everything found in it goes to that project, whatever the AI thinks. The line under the box says what a rule adds (*rule: Engineering · #my-project*). Rules are listed under **Settings → Capture box → Window context → Rules**, where you can turn one off, change it or delete it. Changing a rule doesn't change entries you've already saved.

**When several rules match**, all their tags apply, and the most specific rule gives the project: a rule with an app *and* a title first, then a title rule for any app (`*`), where the longest matching title text wins, and last a rule with only an app, which works as that app's default. So *Code.exe → Engineering* and *any app, title contains `client-site` → Client site* give Client site while that folder is open, and Engineering otherwise. When two equally specific rules name different projects, Avchetan doesn't pick one: the next kind of rule decides, or the entry gets no project. Screen time works the same way.

For one rule that covers all your projects, tick **Pattern** and name a part of the title: `— (?<project>[^—]+) — Visual Studio Code` with the tag `{project}` tags every entry with the folder you have open.

## Attach the clipboard

Copied an error message, a link or a few lines of code? Press **Ctrl+Shift+Alt+Space** instead of the usual shortcut. The box opens with what you copied attached, shown on a second line: *Clipboard · TypeError: Cannot read…*. Type your entry and save as usual.

- **See all of it:** click the line. At most 4 KB is kept; longer text is cut, and the entry says so.
- **Don't keep it:** click **×** at the end of that line before you save. The window line stays.
- **Box already open?** Press the same shortcut: the clipboard is attached, and what you typed stays.
- **Text only.** Images and files are never attached. If there is nothing to attach, the line says why for a moment (*Clipboard has no text*, *Clipboard is empty*).
- **Passwords:** password managers mark what they copy as private, and Avchetan never attaches it (*Not attached: the clipboard came from an app that marks it private*). Over an app under **Never note these apps**, nothing is attached either.
- **Pausing window context doesn't stop it:** this shortcut is something you press on purpose.
- **The AI sees the first 1 KB** as a hint, for example to name the error in a task. A `!private` entry's clipboard is never sent to any AI.
- **Later:** **Today** shows *with clipboard* under the entry; click it to see the text and **Copy** it. On the phone, open the entry and long-press the text to copy it.
- **Change or turn off the shortcut:** **Settings → Capture box → Clipboard snap**. It can't be the same as the capture box's own shortcut.

The clipboard is read only at the moment you press this shortcut, never otherwise.

## Change the keys

Open Avchetan (tray icon → **Open Avchetan**) → **Settings**. Settings has tabs across the top: **AI**, **Capture box**, **Voice**, **Daily brief**, **Privacy**, **Hub & sync**, **Your data** and **General**. It opens on the tab you used last. Typing `/settings voice` (or any tab's name) in the capture box opens a tab directly.

On **Capture box**:
- **Shortcut:** type a new one, for example `Ctrl+Alt+Space`, and click **Save**. If another app already uses it, Avchetan says so and keeps the old one.
- **Clipboard snap:** the shortcut that [attaches the clipboard](#attach-the-clipboard), changed the same way, or turned off.
- **Saving an entry:** choose whether **Enter** saves and **Shift+Enter** starts a new line (the default), or the other way round. Swap them if you often write entries longer than one line.
- **See-through:** how much of the blurred window behind shows through the box on Windows 11: **Solid**, **Light**, **Medium** (the default), **Strong** or, *since v0.9.1*, **Glass**, the clearest, like a sheet of acrylic with a light edge (the text gets a soft halo so it stays readable). Strong looks best on a dark background; choose Solid or Light if the text is hard to read over bright windows. It applies to this PC only. Windows 10 shows a plain box, so it changes nothing there.

On **General**:
- **Reminders:** **Ring for reminders on this device** shows a Windows notification for a task's reminder while Avchetan is running. It is off on a PC until you turn it on, and set for this PC only ([Reminders](reminders.md)).
- **Start with Windows:** leave this on so the shortcut works right after you sign in.
- **Time zone:** Avchetan follows Windows. Choose a zone here if your entries should use a different one. A day ends at midnight. Only this PC: the phone has its own ([Time zone](capture-on-android.md#time-zone)).
- **Check for new versions** (under About, on from the start): once a day, Avchetan asks GitHub for the latest version number, and says on Today when there is a newer one ([Update](install-and-update.md#update)).
- **Open log folder** (under About): the log of what Avchetan did, to attach to a problem report ([Send a log](troubleshooting.md#send-a-log)).
- **Detailed log for 1 hour** (under About): adds each request, sync step and entry organized to the log, for this PC and its built-in hub, when you are asked for a detailed log. It turns itself off after an hour.

## Ask about your entries

Start with `?` and press your save key:

```
? how many workouts did I do this week
? when did my knee hurt
? what tasks are overdue
```

A question is never saved as an entry. The answer appears in the box with the entries it came from, numbered like `[1]`. Avchetan does the counting itself, so totals come from your data, not from a guess.

**What you wrote, and what it looks like.** An answer from the AI comes in up to two parts. Under **You wrote** is only what your entries say, each with its number. Under **It looks like** is the AI's own reading, such as a pattern, a likely reason or a suggestion; it's left out when the AI has none. When your entries don't show enough to answer, it says so rather than guessing. A total Avchetan worked out itself has no headings: it all comes from your entries. If a model doesn't write the two parts, its answer is shown as it came.

**Times.** Ask knows what time each entry was saved. When your words say you are doing it now or just did it (`now going to sleep`, `just finished lunch`), that counts as when it happened, so you can ask `? when did I go to sleep`. Otherwise (`ran this morning`), write the time if it matters (`woke up at 6:05`): the answer reads it from the text. How long you slept is worked out from going to bed and waking up, or read straight from your words: `slept from 10 PM to 6 AM`, `slept at 1:50 AM and woke up at 6:50 AM` or `slept 7 hours` all give the hours.

**Totals for a period.** When a question names a period (*today*, *yesterday*, *this week*, *last week*, *this month*, *last month*, *this year*, *the last 7 days*) and something Avchetan keeps as a number (sleep, money spent, distance, steps, water, calories, body weight, or time worked), Avchetan adds it up itself before the AI answers, and the AI only quotes that total and its entries. So `? how much did I spend this month` or `? how much did I sleep today` gives the exact sum, and *nothing recorded* when that day or month has none, instead of an answer from another day. A question that asks only that (`how much did I spend this month`, `how much did I sleep yesterday`) is answered by Avchetan itself, at once, with the entries it counted; the AI isn't asked, so it can't get the number wrong and you don't wait for it. Add anything more (`on groceries`, `compared to last month`, `why`) and the AI answers, starting from that total.

**Money.** Write what you paid as you'd say it: `bought medicines for ₹850`, `paid Rs 500 advocate fee`. The amount is kept as **Spent** on that activity, in your own currency (Avchetan never converts between currencies, so use one). Money you still owe or have to pay is a task instead (`need to pay the plumber 1200`). If the AI leaves a clear amount out (`which cost ₹132`, `paid 640`), or gives less than your words add up to (`ticket took ₹80 and ₹2500 to the tailor` is 2580), Avchetan reads it from your words itself and puts it on the entry's activity. Money your words say you already paid never becomes a task; when an entry has several activities, add it with **Add numbers**. After this update, your older entries that mention money or sleep are organized again once, in the background, so their amounts and sleep hours count too. Fix a wrong amount with **Edit numbers**, like any other number.

**Dates and big totals.** A question about a period (`? when did my knee hurt in March 2025`) searches that period, however many newer entries use the same words. A total counts at most the newest 5,000 matching activities; past that, the answer says the real number may be higher.

**Search by meaning.** If your hub has a search model (see [Home Hub](setup-home-hub.md#search-by-meaning)), a question like `when did my knee hurt` also finds entries that say "stiff leg" or "physio". Without a hub, or when it can't be reached, Avchetan searches for the words you used.

Your question, and the entries needed to answer it, go to the model chosen under **Settings → AI → AI models**. Private entries are only read by a model on your own PC. They stay out of a cloud model's answers, so those answers can leave them out.

When you're offline with a cloud model, Avchetan shows a short count from your PC instead.

## Run a command

Start with `/` to act instead of log: `/done foam roll` marks a task done, `/brief` makes today's brief, `/sync` syncs, `/undo` takes back the last entry you saved or the last command, `/settings` opens Settings, `/open trends` (or `/today`, `/tasks`, `/people`, `/search`, `/trends`) opens a page, and `/lock` and `/unlock` work the [app lock](app-lock.md). See [Commands in the capture box](commands.md).

You can add your own: `/teach` and what you want makes a command such as `/leaving`, or a shortcut such as `gym 45`, which you type without the `/` ([Teach Avchetan](teach-avchetan.md)). *Since v0.11.0.*

## See what was organized

Open Avchetan (tray icon → **Open Avchetan**). The menu has **Today**, **Plan** (Tasks, Routines), **People**, **Insights** (Review, Trends, Screen time) and **Library** (Projects, Tags, Categories), then **Settings**. How the menu looks depends on your [layout](appearance.md#layout). The box at the top (or **Ctrl+K** anywhere in the window) opens any page or Settings tab by its name, or searches your entries for what you type.


- **Today** (called *Days* before v0.9.0): one day at a time, under its week, which stays at the top while you scroll. Click the month and year above the week (or press M) to see the whole month; pick a day or press Esc to close it. Each date has dots in its categories' colours (grey: not organized yet). The day shows its [daily brief](daily-brief.md) (on Sundays also the [Your week](daily-brief.md#your-week-sundays) card), or until there is one a summary such as *3 entries · Workout 45 min*, its tasks (due, done, and on today the overdue ones, folded into one red line such as **▸ 3 overdue** until you click it; Avchetan remembers whether you left it open), and its entries with the activities and tasks found in them. Use ← and → for the day before or after, ‹ and › for a week, Page Up and Page Down for a month, and T for today. An entry about another day ("yesterday I ran") shows on that day too, marked *added on*. Click a title to change it, change the category next to it, or click **Edit numbers** to fix its minutes, km and other numbers ([Fix the numbers](corrections.md#fix-the-numbers)). Avchetan never overwrites what you changed, and learns from it for similar entries ([Teach Avchetan with your fixes](corrections.md)). **Options** under an entry lets you organize it again (what you edited or added stays, and Options says so), edit its text, or delete it.
- **Plan my day** (a button next to the date on **Today**, and **Plan this day** on a day ahead): makes a timetable from what you want to do and when you are free.
  1. Say it all at once in the box at the top, such as *tomorrow, free 10 to 6: report 2h, gym, call the bank*, and click **Read it**: the AI fills in the page. You can also type it after `/plan` in the capture box. Name up to three days. Check what it read, since a small model can miss a length or a time. Or use no AI: type one thing at a time and click **Add**. Give its minutes and a time if you know them. Without minutes, Avchetan uses what similar things usually took you, or 30 minutes, and marks it `~`.
  2. Check **Free hours**. When today's are over, the page opens on tomorrow and says so; change the day to plan today.
      They come from your routines with *Tasks can go here* on, or are 09:00 to 17:00 until you change them. An end before the start means the next morning.
  3. Tick the tasks that are due by then and should go in. None is added for you, and a ticked one never pushes out something you typed.
  4. Look over **The plan**. Your other routines, such as lunch, keep their time. Change a name, a time or the minutes, move an item with ↑ and ↓, or remove it, and the rest is placed again. An item whose time you set stays there; **Any time** lets Avchetan choose again.
  5. Under **Didn't fit** is what has no room. Give it fewer minutes, add free hours, or click **Another day…**. For one of your tasks that changes its due day.
  6. Click **Save**. New things become tasks due that day, except those you set to **Only in the plan**, such as a walk. **Undo** at the bottom of the window takes back the plan and its tasks for 10 seconds.

  **A routine that repeats:** ask for one in the same box, such as *a daily routine: work 9 to 6, lunch at 1, exercise, read, sleep by 11*. Instead of a plan you get a list of [routines](#see-what-was-organized) to check:
  - Times you said are kept. For the rest Avchetan finds a time around them while you are awake, and keeps your work hours free of everything but meals and rest. You don't have to keep the times it picks: **Edit** changes a line's name, days and time, or takes its time away.
  - Work is taken as Monday to Friday and the rest as every day, unless you say the days.
  - If you already have a routine of that name, its line says what it is now and changes it instead of adding a second one. *Work* and *sleep* change your *Work hours* and *Sleep* routines. A paused one starts again.
  - Untick what you don't want, then click **Save**. **Undo** at the bottom of the window takes all of it back for 10 seconds.

  A line above says whether your words were read as a plan or as a routine that repeats. If it is the wrong one, the button next to it makes the other.

  **Today** then shows the plan with what is on now marked, and every day keeps its own. **Change the plan** opens it again: **Add to it** keeps what is there, **Replace it** starts over but keeps what is done, and the tasks stay either way. If you name something that is already one of your open tasks, the plan uses that task.

  **During the day:**
  - **Tick an item** when it is done; its task is done too. Finishing the task anywhere else ticks the item.
  - **took about 1 h** under a done item is a guess. Click it to put in the real minutes: Avchetan then uses them the next time it guesses. Guesses you leave alone teach it nothing. **Forget this** takes your number back.
  - **Replan from now** puts what is left into the hours that are left and shows you first. What is done, on now, or still to come at a time you set stays where it is. What has no room any more leaves the plan when you save; its task stays open.
  - **Notify me at each start** tells you when the next thing begins, on the devices you set to ring ([Reminders](reminders.md#be-told-when-something-in-your-day-plan-starts)). This PC is quiet until you turn that on.
  - **Remove plan** takes the plan away and leaves its tasks. **Undo** brings it back for 10 seconds.
- **Search** (**Ctrl+F** anywhere in the window, or type in the box at the top and choose *Search for…*): finds the words you typed in your entries, tasks and people, on this PC, with no AI. The start of a word is enough (*dent* finds *dentist*); with several words, all must be there. Matching words are marked. Click an entry to open its day with the entry outlined, a task to open **Tasks**, or a person to open their page. Your search stays when you come back, and **Show more** adds 50 results at a time. Esc clears the box. See [Find an entry](#find-an-entry).
- **Tasks:** tick things off and set due dates. **More** on a task (here, on **Today** and on a person's page) lets you mark it **Done with a note…** on how it went, save how much is **Partly done…** (1 to 99%; it stays open), **Move** it to **Tomorrow**, **Next week** (the Monday after this week) or a date you pick, **Cancel task** (struck through, never counted as missed), **Reopen** it, or **Delete** it. **Remind me…** picks a day and time for a reminder; the task shows it (*⏰ Today 16:00*), and **Change reminder…** or **No reminder** changes it. Which devices ring is set on each one ([Reminders](reminders.md)). **Repeat…** makes a task come back: every few days, on chosen weekdays, monthly or yearly, as for routines. The task shows how it repeats (*↻ Every week on Monday*). When you mark one done or cancel it, the next one appears with its date; finishing one late never adds the days you missed, the next is today at the earliest. Moving one doesn't change the others. **Change repeat…** edits the rule, **Stop repeating** ends it and leaves the tasks you have. Repeating tasks don't appear under Routines. A deleted task can be brought back with **Undo** at the bottom of the window for 10 seconds. A done task shows *Done on time*, *Done 2 days late* or *Done 1 day early*, and your note. **Person…** on a task marks it as a promise to someone, or something you're waiting on them for. Each group shows how many it holds and its first 50; **Show more** adds 50 more. People and a person's entries work the same way.
- **Routines:** your regular chores and schedule. **New routine** asks for a name, a kind and how often it repeats. **Tick it off** is for chores you do, such as watering the plants; **Assumed** is for things that happen unless an entry says otherwise, such as sleep or work hours. It can repeat every few days, on chosen weekdays, monthly on a day (the 31st falls back to a shorter month's last day) or on a weekday such as *the last Friday*, or yearly, and end on a date or after a number of times. **At a time** adds a time window, which may end the next morning (*23:00–07:00*). With a time, **Tasks can go here** lets the day planner put tasks in it, as in work hours; it is on for the *Work hours* idea and off for the rest, whose time is kept free. Turn it on for a routine whose time only says when you may do it (*take medicine, 08:00–12:00*). **Breaks in a day plan**, lower on the page, sets the pause the planner leaves after anything of an hour or more: 10 minutes until you change it, or none, on all your devices. The first time you open the page it offers **ideas** (drink water, walk or exercise, water plants, sleep, work hours and more): nothing is added until you tick one and click **Add**, and **Ideas** brings the list back later. **Pause** stops a routine without losing it; **Delete** can be undone for 10 seconds. A routine's day appears each day it falls on, from the day you add it; past days are never filled in. Each day's *Tick it off* routines show as one **Chores** list on **Today**, with how many are done (*Chores · 2 of 5*); tick the box when one is done. When an entry says you did one (*watered the plants*), it is ticked for you once the entry is organized and shows *from your entry*, with **Undo** if it was wrong; plans and other days tick nothing. The evening reminder about chores left is on the phone only. **Day coverage** (off unless you turn it on: **Show day coverage in Today** at the bottom of **Routines**, for this device only) adds a card on **Today** with how much of the day is accounted for, such as *19 h 30 min of 24 h accounted for · 4 h 30 min unaccounted*, a bar, and what it is made of: what you logged with a duration (*walked for 30 minutes*), the sleep you logged, your *Assumed* routines that have a time window (*Sleep 8 h*, *Work hours 8 h*; a day marked skipped doesn't count, and overlapping windows count once), and 15% of the day for small things nobody logs. Logged sleep replaces an assumed *Sleep* routine for that day. Today counts only the hours gone by (*of 10 h 30 min so far*); days ahead show nothing. The rest is *unaccounted*, never *wasted*: an hour you didn't log may well have been rest. A duration logged inside your work hours counts twice, but the day never goes past 24 h.
- **People:** everyone your entries name, with what you owe them and what they owe you ([People and promises](people.md)).
- **Review:** entries that couldn't be organized, and why. Press **Organize now** to try again.
- **Screen time:** a day's [screen time](screen-time.md), opened; ← and → or the date go back through earlier days.
- **Categories:** rename, merge or archive them. Merging asks first, since it can't be undone. **Archive** has **Undo** for 10 seconds, and later **Restore** under **Archived** at the bottom of the page (from v0.10.2). Entries keep an archived category. The AI adds a category, marked **New**, only when nothing fits; press **Keep** or merge it into another.
- **Tags:** merge (it asks first) or recolor them, or click one to open [its page](#tag-and-project-pages), where you can rename or nest it (`health/knee`). Tags also show under each entry on **Today**; click one to open its page.
- **Projects:** list what you're working on. Entries are linked to a project only if it's listed here. Click a project to open [its page](#tag-and-project-pages), where you can rename it. **Archive** puts away one you're done with; **Undo** at the bottom of the window takes it back for 10 seconds. Later, open **Archived** under the list and click **Restore** (from v0.10.1), or add a project with the same name. Its entries, screen time, goals and words are kept.

![The main window's Today page: the week pinned at the top with coloured dots under each date, the month and year above it, and today's summary, overdue, due and done tasks, and entries](images/capture-on-windows-today.png)

![The Tasks page listing two tasks with their due dates](images/capture-on-windows-tasks.png)

## Find an entry

Press **Ctrl+F** in the main window and type a word, or the start of one. Results come in three groups: **Entries** (with their date, category and tags), **Tasks** (open, done or cancelled, and when due) and **People**. Private entries are included, because the main window only opens while the app is unlocked.

**Narrow it down** with the lists under the box: when (*Any time*, *This week*, *This month*, *This year*, or *Pick dates*), a tag (its nested tags count too: `#health` takes `#health/knee`), a category, a project or a person. An entry counts when it, or something organized from it, has that tag, category, project or person; a task's date is its due date, or the day it was made. People aren't filtered, so they're hidden while a filter is on. **Clear filters** puts them all back.

Search looks for the words themselves, not their meaning: *ran* doesn't find *jogged*. When this PC syncs with a hub that has search on, a second group, **Similar entries**, adds entries the hub finds by meaning (*swimming* can find *went to the pool*), after the word results and with the same filters. It only lists close matches, so it's often empty, and it isn't shown offline or without a hub. To ask in your own words, use [Ask](#ask-about-your-entries).

Press **?** anywhere in the main window (outside a text field) for a list of its keys.

## Tag and project pages

Click a tag (on **Tags**, or under an entry on **Today**) or a project (on **Projects**) to see everything that carries it:

- **At the top:** how many entries and open tasks it has, when it was first and last used, and the totals of its three most used numbers, this month and in all, for example *distance: 42 km this month · 318 km in all*. Amounts such as distance, minutes or steps are added up; ratings and readings such as mood, pace or body weight show their average.
- **Open tasks** with that tag or project. Tick them off here.
- **Entries by day**, newest first, with the same rows as **Today**. Click a date to open that day. **Show more** adds 50 entries at a time.

A tag's page includes the tags nested under it: `#health` also shows entries tagged `#health/knee`. An entry counts when it, or something organized from it, has the tag or project. Click the name at the top to rename it.

**Recognised by** (on a project's page): words that, found in any window's title, give that project, for example *avchetan, avchetan-app*. One word covers the editor's folder, the GitHub tab, the terminal and the design file, for entries you type there and for [screen time](screen-time.md). Separate words with commas and click **Save**. A word needs at least 3 characters and case doesn't matter. A word can belong to only one project. The words are [rules](#window-context-and-rules) for any app, so they show under **Settings → Capture box → Window context → Rules** as *Any app · title contains avchetan*, where you can turn one off. A rule with an app and a title still wins over a word, and a word wins over a rule with only an app.

## Trends

**Trends** in the sidebar draws one of your numbers over time as bars.

- **Pick a number** from the ones in your entries (distance, sleep, body weight…), most used first. With [screen time](screen-time.md#trends-patterns-and-project-pages) on, **screen time** and **screen time after 23:00** come last; clicking their bar opens that day. **In** narrows it to one category or one tag (with the tags under it).
- **Pick a range:** **4 weeks** (a bar per day), **3 months** (a bar per week, from Monday) or **1 year** (a bar per month). The last bar is today, this week or this month so far.
- Amounts such as distance, minutes or steps are **added up** in each bar; ratings and readings such as mood, sleep hours or body weight are **averaged**. A day with nothing logged has no bar (it is not counted as zero).
- Under the chart: the range's total or average and how it changed from the same length of time before, for example *42 km in all · up 6 km (17%) on the 4 weeks before*.
- Point at a bar to see its exact value. **Click a bar** (or use ← and → once a bar has focus) to list its activities underneath; click one to open its day with the entry outlined. **Show as a table** lists every bar's number.

A number the AI got wrong shows wrong here too: fix it with **Edit numbers** on **Today** ([Fix the numbers](corrections.md#fix-the-numbers)). Nothing to show yet? Log *ran 5 km* or *slept 7 hours* and it appears.

**Sleep without counting it yourself.** Say when you go to bed and when you wake up, in one entry or two: *going to sleep now* at night, then *woke up at 6:40* in the morning, or the next morning *slept at 11:30 last night, up at 6:40*. Avchetan works out the hours between them and adds them to the wake-up as **Sleep**, on the day you woke. It needs a time for both (a stated time, or *now*); a gap under 2 hours counts as a nap and one over 16 hours as a missed entry, so neither becomes a night's sleep. Hours you state yourself (*woke at 7, slept about 6 hours*) are kept as you said them.

## Check it worked

Press your shortcut, type `Test entry #test` and press your save key. The entry appears at the top of the list, and *Open Avchetan* shows it under today in **Today**.

## Common problems

- **Nothing happens when I press the shortcut.** Another app may use it. The box shows a warning the next time you open it from the tray. See [hotkey_unavailable](troubleshooting.md#hotkey_unavailable).
- **A yellow note on Today: *Not synced with your hub since …*.** Entries on this PC have waited a day for a hub or server it can't reach. Check that the hub's PC is on with Avchetan running and that both are on the same network (or Tailscale), then click **Sync now**. The note goes away by itself after a sync. See [server_unreachable](troubleshooting.md#server_unreachable).
- **"Couldn't save this entry."** See [db_query_failed](troubleshooting.md#db_query_failed).
