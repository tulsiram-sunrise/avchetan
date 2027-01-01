# Daily brief

Every evening, Avchetan can write a short look back at your day. It appears at the top of the day in **Today** on your PC and your phone.

A brief has two parts, like an answer in Ask. Under **You wrote** is what your day's entries, tasks and chores say:

- **✓ Went well**: what you got done, how much time you logged and the chores you ticked.
- **! Needs attention**: what was missed (tasks due or planned that day and not done, tasks only partly done, chores not ticked, and a sleep or work-hours routine you marked as not happening), then pain, tiredness or anything that blocked you. Below it, **tasks that rolled over**: open tasks that were due that day or earlier, each with **Move to tomorrow**. A task you finish or move later leaves this list. The whole part is left out when nothing needs attention.

Under **It looks like** is the AI's own reading: one observation or suggestion for tomorrow. It's left out when nothing in the day suggests one. A brief made before v0.7.0 shows its last line there too.

If the day had a [day plan](capture-on-android.md#plan-my-day), a line counts it: *Your plan: 4 of 6 done.* Avchetan counts it as it is now, so it changes when you tick something later. *Since v0.12.0.*

If you use [screen time](screen-time.md), **On screen** shows the day's screen time: the total (with the PC's and the phone's part when both counted), each project, focus blocks and time after 23:00. Avchetan writes this line itself, not the AI, and it never names an app. The AI may use it for its reading, for example linking late screen time with feeling tired.

Under it, from v0.10.1, are projects you spent at least 30 minutes more on than you logged that day: *Engineering: 4 h on screen, 1 h logged*. Each of its focus blocks that isn't logged yet has **Log**, which adds it as an activity, as on the [Screen time card](screen-time.md#the-screen-time-card-on-today).

- **It stays current:** log a block, or write an entry with a duration, and the line changes or goes away.
- **An entry without a duration** ("worked on the report") can't be compared, so its time still counts as not logged. Write how long it took: `Report for Engineering 1 h`. The entry has to be in the same project.
- **No Log button?** Phone time and short visits have no focus block. They count in the line, but only a block can be logged in one tap.
- **Only on your devices:** the AI doesn't see these lines, and they aren't saved with the brief.

A task you cancelled or a chore you skipped was your choice, so it never shows as missed. Avchetan counts what was missed itself; the AI only writes the sentence.

A day without entries gets no brief.

## When it's made

The brief is made at **21:00**, or at the time you choose. Your answers model makes it, the same one that answers your questions ([AI models](ai-models.md)):

- **Your own model on this device:** this device makes the brief. A PC that was asleep at 21:00 makes it when it wakes. The phone makes it when you open Avchetan, because Android doesn't let apps run on time in the background.
- **Answers from your hub:** the hub makes it, and your devices get it with the next sync.
- **A hub with an answers model** also makes a brief if no device has made one 30 minutes after the brief time.

If some of the day's entries are still waiting to be organized at the brief time, the brief waits for them, for up to an hour. Entries organized or written after the brief was made show *2 new entries since this brief* under it.

The brief is made once, whichever device makes it. **Make it again** replaces it, for example after those new entries. If you delete a brief, Avchetan doesn't make it again by itself.

An entry written later about an earlier day ("yesterday I swam") shows on that day but doesn't make that day's brief; use **Make a brief** there if you want one. A brief made after midnight says so: *made Mon 9 Nov, 00:03*.

Before 21:00, today shows its usual summary with **Make the brief now**. An older day without a brief has **Make a brief**.

## Change the time or turn it off

- **Windows:** **Settings → Daily brief**. Untick **Make a daily brief** to turn it off, or change the time.
- **Android:** **More → Daily brief**. You can also turn the reminder on or off here.

Each device has its own setting. Your hub follows the device you used most recently.

## Reminders

- **Windows:** a notification *"Your daily brief is ready"* when your PC makes it or gets it from the hub. Click it to open that day.
- **Android:** once today has an entry, **Today** asks once: *"Get a reminder at 21:00 when your day's brief is ready?"* Tap **Turn on** and allow notifications. On days you logged something, a reminder arrives at the brief time, or up to an hour later when Android saves battery. Tap it to open that day and see the brief.

If you tapped **Not now**, or Android didn't allow notifications, turn **Evening reminder** on in **More → Daily brief**. If Android still refuses, allow notifications for Avchetan in Android's **Settings → Apps → Avchetan → Notifications**.

## Privacy

The brief is made from that day's entries, so they go to your answers model. Private entries go into the brief only when the model runs on the same computer as your data: an Ollama model on your PC, or on your hub for a brief the hub makes. A cloud model never sees them. See [Privacy](privacy.md).

## Your week (Sundays)

On Sundays, Today also shows a **Your week** card under the brief, for Monday to Sunday:

```
Your week · 2 Nov – 8 Nov
6 of 7 days logged · Workout 4 days (3 h 10 min) · 9 tasks done
vs your recent weeks: Workout ↑ 4 days (2 days a week)
You wrote
• On 3 of the 4 days with under 6.5 h sleep you logged low energy, and on 0 of the other 24 days.
• …
It looks like
Short nights may be what drains your energy; an earlier bedtime could help.
```

- **The first lines** count the week: days with an entry, your main categories with their time, tasks done, time on screen and promises kept. They also compare it with your last few weeks. They update as you add entries or tick tasks.
- **The bullets**, under **You wrote**, are patterns from your last 4 weeks: things that came together ("short sleep and low energy"), a change from recent weeks, or your longest streak of something. With screen time, one bullet gives the week on screen by project, focus blocks and each night after 23:00. Avchetan counts them itself and only shows a pattern seen on at least 3 days. The AI just puts the strongest ones into words. If its sentence has a number Avchetan didn't count, or the AI isn't available, you see Avchetan's own plain sentence instead.
- **It looks like** is one sentence from the AI reading across the bullets, such as a likely link or a suggestion for next week. It never has numbers of its own (one that does is left out), and it's left out when the AI has none or isn't available.
- **A pattern is not a cause.** "Came together" means exactly that.
- **Early on**, while your log has only a few days, you see *Not enough days yet to see patterns*. The bullets start once a few weeks have entries.
- **Look for patterns** or **Make it again** looks at the week again. It also makes Sunday's brief again.
- The week is reviewed together with Sunday's brief, so a Sunday with no entries gets no automatic review. Press **Look for patterns** on that Sunday instead.
- Private entries count only for an AI on your own computer or hub, as for the brief.

## Check it worked

1. Log something today, for example `Walked 30 min #walk`.
2. In **Today**, on today, tap or click **Make the brief now**.
3. After a few seconds (up to a minute or two with a model on a PC without a graphics card), the brief appears at the top of the day.

## Common problems

- **"The daily brief needs a model for answers"**: choose an answers model in [AI models](ai-models.md), or let your hub answer.
- **"Couldn't make the brief"**: the message says why, and **Help** opens the fix. **Try again** makes it again. Most often the model's key is wrong, the free limit is used up, or the hub can't be reached ([Troubleshooting](troubleshooting.md#daily-brief)).
- **No brief at 21:00 on the phone**: that's expected. Open Avchetan, or tap the reminder, and it's made then.
