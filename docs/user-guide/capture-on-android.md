# Use Avchetan on Android

**Goal:** write something down in two seconds, and find it again later.
**You need:** the Avchetan app on your phone. Entries save without a connection, but organizing them needs an AI model.

## Bigger text and TalkBack

Avchetan follows Android's **Font size** (Settings → Display → Font size). With TalkBack on, every button, switch and box says what it is; a task's swipes (done, tomorrow) are also in TalkBack's actions menu.

## Choose an AI model

Until you choose one, your entries are saved and wait.

1. Open **More → AI models**.
2. Under **Organizing entries**, choose a provider and paste your key. See [Choose AI models](ai-models.md) to get a free key.
3. Tap **Test** to check it, then **Save**. Entries that were waiting start organizing.

## Write an entry

1. Tap the **+** button.
2. Type what happened or what you need to do, for example `Walked 30 minutes, call the plumber tomorrow`.
3. Tap **Save**. The entry appears on **Today**, under today, with a *Pending* badge, then changes to *✓ Organized*.

![Today on the phone: the week with coloured dots, today's summary, tasks and entries](images/capture-on-android-today.png)

This works without a connection too. The entry waits, and it's organized when you're back online. Opening the app does this right away. With the app closed, Android organizes a few entries at a time every so often, and it decides when.

**Commands:** type `/done` and words from a task to mark it done, `/undo` to take back the entry you just saved or the last `/done`, `/plan` and what you have to do for a [day plan](#plan-my-day), or `/open` and a page (`/open trends`, `/today`) ([Commands](commands.md#on-the-phone)). To save an entry that starts with `/`, begin it with `//`.

**Your own commands and shortcuts:** what you taught Avchetan on your PC works here too, such as `gym 45` to log a workout ([Teach Avchetan](teach-avchetan.md#on-the-phone)).

**Rather talk?** Tap the mic in the box and say it; the words appear for you to check before **Save**. It uses the phone's own offline speech recognition: see [Voice](voice.md#on-the-phone).

If you close the box without saving, your text is still there the next time you open it, unless the app has fully closed.

![Typing an entry on the phone, with the mic button and Save above it](images/capture-on-android-capture.png)

## Share to Avchetan

From another app (a browser, a chat, notes), tap **Share** and pick **Avchetan**. The capture box opens with what you shared in it: a web page comes as its title and its link. Add a word of your own if you like (*read later*, *recipe to try*), then tap **Save**, and you're back in the app you shared from. Nothing is saved until you tap **Save**; **Back** keeps the text in the box for next time. Text you had already typed in the box stays, above what you shared. Only text and links can be shared, not pictures or files, and a very long text is cut at 20,000 characters. If you use App lock, Avchetan asks to be unlocked first. The entry is saved on the phone at once, like any other, and organized when the AI gets to it.

## Add the widget

The **Quick capture** widget puts a card on your home screen: today's date, a line such as *6 entries · 1 task still due*, and a *What's on your mind?* bar. Tap the bar, type, tap **Save**, and you're back on the home screen. The widget shows only those two counts, never what you wrote; with the [app lock](app-lock.md) on, it shows the date alone.

1. Touch and hold an empty part of your home screen, then tap **Widgets**.
2. Find **Avchetan** and drag **Quick capture** to your home screen (on some phones, tap it and then **Add**).
3. To change its size, touch and hold it, then drag its edges. Made one row high, it is the bar alone. A widget you added before v0.9.1 stays one row until you make it taller.

Tapping the date opens Today. Tapping the bar opens the same box as **+**, with the keyboard up. Tapping the widget's mic opens it already listening ([Voice](voice.md#on-the-phone)). **Back** keeps your text for next time and also returns to the home screen.

The widget takes the colours of your theme, your own colours and its light or dark, and changes when you change them in **More → Appearance**. Until you have opened Avchetan once it uses the wallpaper's colours (Android 12 and later) or Classic's. The line changes after each entry or sync while Avchetan runs, and the date and line move on by themselves just after midnight.

![The Quick capture widget on the phone's home screen: today's date and number of entries, and the bar to write or speak](images/capture-on-android-widget.png)

If tapping the widget does nothing (for example after you used **Force stop** on Avchetan in the phone's settings), open Avchetan once. The widget works again after that.

There is a second widget with today's screen time: [The Screen time widget](screen-time.md#the-screen-time-widget).

## Look back by day

**Today** shows one day at a time: its [daily brief](daily-brief.md) in the evening (until then, how many entries and totals such as *Workout 45 min*), the tasks due or done that day, and the entries.

- **Another day:** swipe left on the day for the next day, or right for the day before. A swipe that starts on a task does that task's swipe instead (done or tomorrow). Or tap a day in the week at the top. Swipe the week left or right for the next or previous week.
- **The whole month:** tap the month name, or swipe down on the week. Swipe up to go back to one week.
- **Back to today:** tap **Today**.
- **Dots** under a date show what that day had: one colour per category (up to three), grey for entries that aren't organized yet.
- An entry that talks about another day ("yesterday I ran 5 km") shows on that day too, marked *added on* the day you wrote it.
- Days ahead show the tasks due then. Tasks past their due date show on today as one red line, **▸ 3 overdue**; tap it to see them, and again to fold them away. The phone remembers which you chose.
- **Sync now:** pull **Today** down. The phone sends what is waiting and gets what your other devices added.
- If entries have waited a day without reaching your hub, a yellow note at the top of **Today** says since when and how many wait, with what to check. It goes away by itself after the next sync ([server_unreachable](troubleshooting.md#server_unreachable)).

## Add tags and keep entries private

- Type `#` before a word to tag the entry: `#health`, or `#health/knee` for a tag inside another tag.
- Type `!private` anywhere in the entry to keep it from online AI: only an AI on your own PC or hub reads it. A 🔒 shows before it on **Today**. More in [Private entries](ai-models.md#private-entries).
- **Always private for some topics:** add tags such as `health` under **More → Private tags**. Any entry you tag `#health`, or `#health/knee`, is then private without typing `!private`.
- **Change it later:** open the entry and tap **Make private** or **Make normal**.

## Tags and projects

An entry's tags show under it on **Today**; tap one to open the tag's page. **More → Tags** and **More → Projects** list them all. A tag's or project's page shows how many entries and open tasks it has, when it was first and last used, the totals of its three most used numbers (*distance: 42 km this month · 318 km in all*; ratings such as mood show their average), its open tasks, and its entries by day, newest first. Tap a date to open that day; **Show more** adds 50 entries. A tag's page includes the tags nested under it (`#health` takes `#health/knee`). Renaming, merging and adding projects are on the PC. A project's page has **Recognised by**: words that, in a window title on the PC, give that project ([how they work](capture-on-windows.md#tag-and-project-pages)). Type them separated by commas and tap **Save**.

## Trends

**More → Trends** draws one of your numbers over time, the same as on the PC ([Trends](capture-on-windows.md#trends)).

- Tap the first chip to pick a number (distance, sleep, body weight…; the most used come first), and **Everything** to narrow it to one category or tag (with the tags under it).
- Pick **4 weeks** (a bar per day), **3 months** (a bar per week) or **1 year** (a bar per month). Amounts such as distance or minutes are added up in each bar; ratings and readings such as mood, sleep or weight are averaged. A day with nothing logged has no bar.
- Under the chart: the total or average and the change on the same length of time before.
- **Tap a bar** for its exact value and its activities; tap an activity to open its day with the entry outlined.

## The tabs and More

The tabs along the bottom depend on your theme, or on the tabs you pick in **More → Appearance** ([Appearance](appearance.md#tabs-on-the-phone)): **Today · Tasks · Ask · More** in Classic. A **✎** tab opens the box to write an entry, in place of the round **+** button. Some tab bars hold two pages in one tab: **Plan** has Tasks and Routines, **Insights** has Trends and Screen time.

**More** (called **All** or **Library** in some tab bars) lists every page and setting, grouped as on the PC: **Plan** (Tasks, [Plan my day](#plan-my-day), Routines), **People**, **Insights** (Trends, [Screen time](screen-time.md)), **Library** (Projects, Tags), **Settings** (Appearance, Reminders, AI models, Voice, Daily brief, [Screen time settings](screen-time.md#on-the-phone), What Avchetan learned, App lock, Private tags, Sync, Your data, Setup check, [Time zone](#time-zone)) and **Help** (User guide, Report a problem, Log, About, Run setup again). **About** shows your version and has the switch **Check for new versions** ([Update](install-and-update.md#update)). **Log** shows what the app did since you opened it; its **Detailed log for 1 hour** adds each request, sync step and entry organized when you are asked for a detailed log ([Send a log](troubleshooting.md#send-a-log)).

**Find it by typing.** The box at the top of **More** finds any page or setting: *backup* shows **Your data**, and *evening* shows **Daily brief** with **Evening reminder** under it. Small typos are fine. Tap a result to open its page; the words are still there when you come back. **✕** or **Back** clears the box, and so does going to another tab. It looks through the menu only: when nothing there matches, tap **Search your entries for…** to look for the words in what you wrote. *Since v0.11.1.*

## Time zone

Avchetan counts days in Android's time zone. To use another one, open **More → Time zone**, find a city (*Kolkata*, *London*) or type the zone's full name (*Asia/Kolkata*), and tap it. **Use the phone's** goes back to Android's zone.

The zone decides which day a new entry belongs to, what *today* and *tomorrow* mean, and when the brief and reminders come. It is only for this phone: the PC has its own (Settings → General → Time zone), and nothing about it syncs. Screen time stays on the day the PC counted it, so with different zones on the PC and the phone, the phone shows the PC's day as the PC saw it.

## Change or fix an entry

Tap an entry on **Today** to see what was found in it.

- **Organize again:** try again, for example after you choose a better model. Activities and tasks you edited or added stay as they are; the line under the buttons says which.
- **Edit text:** change what you wrote. The entry keeps its original time and is organized again.
- **Delete entry:** remove it, along with everything found in it. **Undo** at the bottom of the screen brings it back for 10 seconds (from v0.12.0).
- **Edit** under an activity: change its title or pick another category.
- **The numbers line** under an activity (*Duration: 40 min*), or **+ Add numbers**: change, add or remove its numbers ([Fix the numbers](corrections.md#fix-the-numbers)).
- **Delete** under an activity: remove only that activity. It has **Undo** too.
- Tap a task to change it, finish it, move it or delete it (see [Tasks](#tasks)).

Fixing what Avchetan found teaches it for next time ([Teach Avchetan with your fixes](corrections.md)).

If something went wrong, the reason appears under the entry with a **Help** link.

## Tasks

Tasks found in your entries appear on the **Tasks** tab: *Overdue*, *Today*, *Coming up*, *No date*, *Waiting on others*, and *Done or cancelled*.

- Tap the box to mark a task done; tap it again to open the task again.
- **Swipe a task right** to mark it done, or **left** to move it to tomorrow. **Undo** shows at the bottom for 10 seconds. With TalkBack, the same two are in the task's actions.
- Tap the task to:
  - change its name or due date (to move it to any day, write the date like `2026-11-25`), or delete it. A deleted task can be brought back with **Undo** for 10 seconds.
  - **Mark done** with a note on how it went (optional).
  - Save how much is **partly done**, from 1 to 99%. The task stays open and shows *40% done*.
  - **Move** it to **Tomorrow** or **Next week** (the Monday after this week).
  - **Remind me** at a day and time; the task shows it (*⏰ Today 16:00*). **Change reminder** or **No reminder** changes it. Moving the task moves its reminder too ([Reminders](reminders.md)).
  - **Cancel task**: it's struck through and never counted as missed. Use **Delete** instead when it was never a task.
  - **Reopen** a done or cancelled task.
  - **Repeat** makes a task come back: every few days, on chosen weekdays, monthly or yearly, as for routines. The task shows how it repeats (*↻ Every week on Monday*). When you mark one done or cancel it, the next one appears with its date; finishing one late never adds the days you missed, the next is today at the earliest. Moving one doesn't change the others. **Change repeat** edits the rule, **Stop repeating** ends it and leaves the tasks you have. Repeating tasks don't appear under Routines.
- A done task shows how it went: *Done on time*, *Done 2 days late* or *Done 1 day early*, and your note.
- Each group shows how many it holds and its first 50; tap **Show more** for the next 50. People and a person's entries work the same way.

![The Tasks tab listing two tasks with their due dates](images/capture-on-android-tasks.png)

## Plan my day

Say what you have to do and when you are free, and Avchetan makes a timetable. It works as [on the PC](capture-on-windows.md#see-what-was-organized). Nothing is saved until you tap **Save**. *Since v0.12.0.*

1. On **Today**, tap **Plan my day** (**Plan this day** on a day ahead). It is under **More** too, and `/plan` in the capture box opens it.
2. Type it all at once in the box at the top, such as *free 10 to 6: report 2h, gym, call the bank*, and tap **Read it**: the AI fills in the page. Or use no AI: type one thing at a time and tap **Add**. Without minutes, Avchetan uses what similar things usually took you, or 30 minutes, and marks it `~`.
3. Check **Free hours**. Tap **Change** to correct them or **Add hours** for more. To plan another day, tap **Change day**.
4. Under **Due by then**, tick the tasks that go in the plan.
5. Look over **The plan**. Tap an item to change its name, time or minutes, move it earlier or later, or remove it; **OK** places the rest again. **Save** waits until you have finished the item you opened.
6. What has no room is under **Didn't fit**. Give it fewer minutes, or tap **Another day**; for a task you already have, that changes its due day.
7. Tap **Save**. New things become tasks due that day, except those set to **Only in the plan**. **Undo** shows at the bottom for 10 seconds.

**A routine that repeats:** ask for one in the same box, such as *a daily routine: work 9 to 6, lunch at 1, gym, sleep by 11*. You get a list of routines to check instead: untick what you don't want, tap **Edit** to change one, then **Save**. If your words were read as the wrong kind, the button above the list makes the other.

**During the day**, **Today** shows the plan with what is on now marked.

- Tap the box to mark an item done; its task is done too. Under it is a guess, *took about 45 min*: tap it to correct it, and later plans learn from your correction.
- **Replan from now** puts what is left into the hours that are left, and shows you first.
- **Notify me at each start** tells you when the next thing begins ([Reminders](reminders.md#be-told-when-something-in-your-day-plan-starts)).
- **Change the plan** opens it again, and **Remove plan** takes it away but leaves its tasks.

Leaving the page before **Save** loses the plan you were making. The [app lock](app-lock.md) doesn't: after unlocking, the day plan is as you left it, as long as the app was still running. Words you had typed but not sent, and changes to a list of routines, start over.

## Routines

**More → Routines** lists your regular chores and schedule. Tap **New routine**, or a routine to change it:
- **Tick it off** is for chores you do, such as watering the plants. **Assumed** is for things that happen unless an entry says otherwise, such as sleep or work hours.
- **Repeats every** day, week, month or year, with **How many** for every 2 or 3. Weekly picks the days; monthly and yearly pick a day number (the 31st falls back to a shorter month's last day) or a weekday such as *the last Friday*. **Ends** never, on a date, or after a number of times.
- **At a time** adds a time window such as *23:00–07:00* (it may end the next morning).
- **Tasks can go here** shows when it has a time. On, the day planner puts tasks in it, as in work hours; it is on for the *Work hours* idea. Off, its time is kept free. Turn it on for a routine whose time only says when you may do it (*take medicine, 08:00–12:00*).
- **Pause** stops it without losing it; **Delete** can be undone for 10 seconds from the bar at the bottom.

The first time you open Routines it offers **ideas** (drink water, walk or exercise, water plants, sleep, work hours and more). Nothing is added until you turn one on and tap **Add**; **Ideas** brings the list back later. A routine's day appears each day it falls on, from the day you add it; past days are never filled in.

**Ticking chores off.** Each day's *Tick it off* routines show as one **Chores** list on **Today**, with how many are done (*Chores · 2 of 5*). Tap the box to tick one, tap again to untick it; tap its name to open the routine. Assumed routines such as sleep don't appear there.

**Ticked from what you write.** When an entry says you did one of the day's chores (*watered the plants* while *Water plants* is open), it is ticked for you once the entry is organized, and shows *from your entry*. Tap **Undo** if it was wrong; it then stays unticked. Plans (*need to water the plants*) and other days (*yesterday*) tick nothing. A private entry is only matched by an AI model on your own hardware, like everything private.

**Day coverage** (off unless you turn it on: **Show day coverage in Today** at the bottom of **More → Routines**, for this device only) adds a card on **Today** with how much of the day is accounted for, such as *19 h 30 min of 24 h accounted for · 4 h 30 min unaccounted*, a bar, and what it is made of: what you logged with a duration (*walked for 30 minutes*), the sleep you logged, your *Assumed* routines that have a time window (*Sleep 8 h*, *Work hours 8 h*; a day marked skipped doesn't count, and overlapping windows count once), and 15% of the day for small things nobody logs. Logged sleep replaces an assumed *Sleep* routine for that day. Today counts only the hours gone by (*of 10 h 30 min so far*); days ahead show nothing. The rest is *unaccounted*, never *wasted*: an hour you didn't log may well have been rest. A duration logged inside your work hours counts twice, but the day never goes past 24 h.

**Breaks in a day plan**, lower on the page, sets the pause the day planner leaves after anything of an hour or more: 10 minutes until you change it, or none. It is the same on all your devices.

**Evening reminder.** At the bottom of **More → Routines**, **Remind me about chores left** sends one notification in the evening, only on days something is still unticked; tapping it opens Today. It names the first three, or only says how many while the [app lock](app-lock.md) is on. It is on at 20:00 unless you change it, and it is set for this phone only. It stays quiet when the phone doesn't ring for reminders (**More → Reminders**, see [Reminders](reminders.md)). Turning it on asks Android to allow notifications; if you refuse, it stays off and the screen says how to allow them later in Android's settings.

## Search

Tap the magnifier at the top of **Today** or **Tasks** and type a word, or the start of one: *dent* finds *dentist*, and with several words all must be there. Results come in groups: **Entries** (the found words marked), **Tasks** and **People**. Tap an entry to open its day with the entry outlined, a task to open **Tasks**, or a person to open their page; your search is still there when you come back.

The chips under the box narrow it: when (*Any time*, *This week*, *This month*, *This year*, or *Pick dates*, typed like `2026-11-01`), a tag, a category, a project or a person. **Clear** removes them. People aren't filtered, so they're hidden while a filter is on.

When the phone syncs with a hub that has search on, **Similar entries** adds close matches the hub finds by meaning, with the same filters. Offline, or without a hub, it isn't shown.

## Ask about your entries

Open the **Ask** tab, or **Ask** under **More** when your tabs don't include it, and type a question, like `how many workouts this week?`. The answer lists the entries it used, and you can tap one to open it.

An answer from the AI comes in up to two parts: **You wrote** is only what your entries say, each with its number, and **It looks like** is the AI's own reading (a pattern, a likely reason or a suggestion), left out when it has none. When your entries don't show enough, it says so rather than guessing. A total Avchetan worked out itself has no headings, and an answer from a model that doesn't write the two parts is shown as it came.

To answer, your question and the entries it needs are sent to your AI model. Without a connection, you'll get today's activity and open task counts from your phone instead.

**Times.** Ask knows what time each entry was saved. When your words say you are doing it now or just did it (`now going to sleep`, `just finished lunch`), that counts as when it happened, so you can ask `? when did I go to sleep`. Otherwise (`ran this morning`), write the time if it matters (`woke up at 6:05`): the answer reads it from the text. How long you slept is worked out from going to bed and waking up, or read straight from your words: `slept from 10 PM to 6 AM`, `slept at 1:50 AM and woke up at 6:50 AM` or `slept 7 hours` all give the hours.

**Totals for a period.** When a question names a period (*today*, *yesterday*, *this week*, *last week*, *this month*, *last month*, *this year*, *the last 7 days*) and something Avchetan keeps as a number (sleep, money spent, distance, steps, water, calories, body weight, or time worked), Avchetan adds it up itself before the AI answers, and the AI only quotes that total and its entries. So `? how much did I spend this month` or `? how much did I sleep today` gives the exact sum, and *nothing recorded* when that day or month has none, instead of an answer from another day. A question that asks only that (`how much did I spend this month`, `how much did I sleep yesterday`) is answered by Avchetan itself, at once, with the entries it counted; the AI isn't asked, so it can't get the number wrong and you don't wait for it. Add anything more (`on groceries`, `compared to last month`, `why`) and the AI answers, starting from that total.

**Money.** Write what you paid as you'd say it: `bought medicines for ₹850`, `paid Rs 500 advocate fee`. The amount is kept as **Spent** on that activity, in your own currency (Avchetan never converts between currencies, so use one). Money you still owe or have to pay is a task instead (`need to pay the plumber 1200`). If the AI leaves a clear amount out (`which cost ₹132`, `paid 640`), or gives less than your words add up to (`ticket took ₹80 and ₹2500 to the tailor` is 2580), Avchetan reads it from your words itself and puts it on the entry's activity. Money your words say you already paid never becomes a task; when an entry has several activities, add it with **Add numbers**. After this update, your older entries that mention money or sleep are organized again once, in the background, so their amounts and sleep hours count too. Fix a wrong amount with **Edit numbers**, like any other number.

**Dates and big totals.** A question about a period (`? when did my knee hurt in March 2025`) searches that period, however many newer entries use the same words. A total counts at most the newest 5,000 matching activities; past that, the answer says the real number may be higher.

**Search by meaning.** If your hub has a search model (see [Home Hub](setup-home-hub.md#search-by-meaning)), a question like `when did my knee hurt` also finds entries that say "stiff leg" or "physio". Without a hub, or when it can't be reached, Avchetan searches for the words you used.

![The Ask tab: a question about lunch, the answer, and the entry it came from](images/capture-on-android-ask.png)
