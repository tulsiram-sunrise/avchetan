# Plan my day

Say what you have to do and when you are free, and Avchetan makes a timetable from it. It works on the PC and the phone, and with no AI if you add things one by one. *Since v0.12.0.*

![Plan my day on the PC: a box to say it in your own words, free hours from 10:00 to 18:00, and a plan with a report, a call and the gym around lunch](images/day-planner-plan.png)

## Make a plan

1. Open **Plan my day**:
   - **On the PC:** the button next to the date on **Today**.
   - **On the phone:** the button on **Today**, or **More → Plan my day**.
   - **On both:** type `/plan` in the capture box, with or without words after it. For a day ahead, open that day and use **Plan this day**.
2. Say it all at once in the box at the top, such as `free 10 to 6: report 2h, gym, call the bank`, and choose **Read it**. The AI fills in the page; a model on your own PC can take a minute. Or use no AI: type one thing at a time and choose **Add**.
3. Check the day and the **Free hours**. When today's free hours are over, the page opens on tomorrow and says so; change the day to plan today. An end before the start means the next morning.
4. Under **Due by then**, tick the tasks that should go in. Avchetan adds none by itself, and a ticked task never pushes out something you typed.
5. Look over **The plan** and change what you like ([Change what it made](#change-what-it-made)).
6. Choose **Save**. Nothing is saved before that. **Undo** at the bottom takes the plan and its new tasks back for 10 seconds.

Check what the AI read before you save: a small model can miss a length or a time.

## Examples to copy

| Type this | You get |
|---|---|
| `free 10 to 6: report 2h, gym, call the bank` | A plan for the day the page shows, in those hours |
| `tomorrow: dentist at 11, groceries in the evening` | The dentist at 11:00, and the groceries after 17:00 |
| `I'm free 7 to 9 pm: read 30 min, practise guitar` | Two things in one evening |
| `saturday: clean the garage 3h. sunday: call Mum, iron shirts` | One plan for each day, up to three days |
| `free 9 to 12 and 2 to 5: slides 90 min, emails 20 min` | Two stretches of free time, with the gap left free |
| `a daily routine: work 9 to 6, lunch at 1, exercise, read, sleep by 11` | [Routines](#a-routine-that-repeats) that repeat, instead of a plan |

Up to 500 characters are read at once.

## How Avchetan places things

The AI only reads your words. Avchetan chooses the times itself, by the same rules each time:

1. Things with a time you set go there, also outside your free hours.
2. Then tasks that are due or overdue, then the rest in the order you typed them, each in the first gap that is long enough.
3. *In the morning*, *afternoon* or *evening* keeps a thing to 06:00–12:00, 12:00–17:00 or 17:00–22:00.
4. Your routines, such as lunch, keep their time.
5. After anything of an hour or more comes a 10-minute break, unless there is no room for one. Change that, or turn it off, with **Breaks in a day plan** on the **Routines** page.

**Free hours** are the ones you give. If you give none, they are the day's routines with **Tasks can go here** on, such as *Work hours*. If there are none of those either, they are 09:00 to 17:00. For today, hours that have passed don't count.

**How long a thing takes** is what you typed. If you typed nothing, Avchetan marks its guess with `~`. It uses what similar things usually took you, then the AI's guess, then 30 minutes.

**Didn't fit** lists what has no room; nothing is squeezed in. Give it fewer minutes, add free hours, or choose **Another day**. For a task you already have, that changes its due day.

## Change what it made

On the PC, change things right in the list. On the phone, tap an item to open it, then **OK**.

- **Name, time and minutes:** everything else is placed again around your change. A thing whose time you set stays there; **Any time** lets Avchetan choose again.
- **Order:** ↑ and ↓ on the PC, **Earlier** and **Later** on the phone.
- **New task** or **Only in the plan:** new things become tasks due that day. Choose **Only in the plan** for something like a walk or a nap.
- **A task you already have:** if you type its name, the plan uses that task and doesn't make a second one. Rename it on the **Tasks** page.

If the day already has a plan, **Add to it** keeps what is there. **Replace it** starts over, but keeps what is done. The tasks stay either way.

## During the day

![Today with a plan: the report is done and took about 2 hours, the call to the bank is on now, then lunch and the gym](images/day-planner-today.png)

**Today** shows the plan, with what is on now marked. A planned task is listed there only once, in the plan.

- **Done:** tick an item, and its task is done too. Finishing the task anywhere else ticks the item.
- **took about 2 h** under a done item is a guess. Choose it to put in the real minutes, and Avchetan uses them for later guesses. Guesses you leave alone teach it nothing. **Forget this** takes your number back.
- **Replan from now** puts what is left into the hours that are left, and shows you first. What is done, on now, or still to come at a time you set stays where it is. What has no room any more leaves the plan when you save, and its task stays open.
- **Notify me at each start** tells you when the next thing begins. It is off for each new plan. The PC stays quiet unless it is set to ring ([Reminders](reminders.md#be-told-when-something-in-your-day-plan-starts)).
- **Change the plan** opens it again. **Remove plan** takes it away and leaves its tasks, with **Undo** for 10 seconds.

The [daily brief](daily-brief.md) has a line for the plan, such as *Your plan: 4 of 6 done.*, and names a planned task you didn't finish. Nothing moves to the next day by itself: an unfinished task is offered when you plan again.

Plans sync like your tasks, so you can make one on the PC and tick it off on the phone.

## A routine that repeats

Ask for a routine in the same box and you get a list of routines to check, not a plan:

- Times you said are kept. For the rest, Avchetan finds a time while you are awake. It keeps your work hours free of everything but meals and rest.
- Work is taken as Monday to Friday and the rest as every day, unless you say the days.
- If you already have a routine of that name, its line says what it is now, and saving changes it. *Work* and *sleep* change your *Work hours* and *Sleep* routines. A paused routine starts again.
- **Edit** changes a line's name, days and time, or takes its time away. Untick what you don't want, then choose **Save**. **Undo** takes all of it back for 10 seconds.

A line above the list says whether your words were read as a plan or as a routine. If that is wrong, the button next to it makes the other.

## What the AI sees

**Only the words you typed in the box and today's date**, never your tasks, routines or entries. Avchetan matches those on your device. The words go to the model that answers your questions ([AI models](ai-models.md)). With no model set, everything works except reading your words.

`!private` does nothing here, because a plan isn't an entry. If you use a cloud model and something should stay away from it, don't type it in the box. Even added by hand, a planned task can be named to the model that writes your [daily brief](daily-brief.md#privacy), like any other task. Choose **Only in the plan** to avoid that: such things are counted in the brief, never named. More in [Privacy](privacy.md).

## Common problems

- **"Reading your words needs a model"**: choose one in **AI models**, or add things one by one ([plan_needs_model](troubleshooting.md#plan_needs_model)).
- **"No thing to do and no free time in this"**: say what you want to do, as in the examples above ([plan_nothing_found](troubleshooting.md#plan_nothing_found)).
- **Everything is under *Didn't fit*:** today's free hours may have passed already. Change them, or plan another day.
- **Something was placed during lunch or sleep:** add a routine with that time on the **Routines** page, and keep **Tasks can go here** off.
- **A routine keeps an hour free that you want to use:** turn **Tasks can go here** on for it, for example for *take medicine, 08:00–12:00*, where the time only says when you may do it.
- **No notification at a start:** see [When a reminder doesn't ring](reminders.md#when-a-reminder-doesnt-ring).
- **More under [Day plan](troubleshooting.md#day-plan)** in Troubleshooting.
