# Teach Avchetan your own commands and shortcuts

*Since v0.11.0. You teach on Windows; the phone runs what you taught.* Teach Avchetan things you do often, once. After that they run at once, offline, and without the AI. There are two kinds:

- A **command** does several things at once. You type it after `/`: `/leaving` can log *Left the office*, add a task for tomorrow and sync.
- A **shortcut** is one word that logs an activity. Type `gym` and a 60 minute workout is logged; type `gym 45` and it is 45 minutes.

You make both in **Settings → Capture box → Taught**. They sync to your other devices, and [your phone](#on-the-phone) runs them too.

## Say it in your own words

1. In the capture box, type `/teach` and what you want: `/teach when I type gym, log a 60 minute workout under health`. You can also type it under **Settings → Capture box → Taught → Teach something new**, and press **Teach**.
2. The AI reads it and fills in the form. A model on your own PC can take a minute.
3. Check the form and change what isn't right. A line at the top says what the AI couldn't fill in, such as a category you don't have.
4. Press **Try it** to see what would happen now. Nothing is changed.
5. Press **Save**. Nothing is saved before that.

More to try:

- `/teach /leaving logs "Left the office" and adds a task to pack lunch tomorrow`
- `/teach for standup, show what I finished yesterday and what is due today`
- `/teach /bug adds a task "Fix:" and what I type after it`

While the AI reads, you can go on: opening a form yourself stops it, and your words stay in the box. If you leave **Settings** before it is done, teach it again.

The AI sees only the words you typed, never your entries, tasks, categories or projects. It uses the model that answers your questions ([AI models](ai-models.md)). It can only use the [steps below](#what-a-step-can-do), so it can't send messages, set timers or run something at a set time, and it says so. Without a model, make it by hand:

## Make a command

1. Open **Settings → Capture box** and, under **Taught**, press **Make a command…**.
2. Type a name: one word, such as `leaving`. You will type it after `/`.
3. Choose what the first step does and fill it in. **Add a step** adds another, up to 8. They are done from top to bottom; **↑** moves one up.
4. Press **Save**.

Now type `/leaving` in the capture box. The box lists what it will do.

- When it changes one thing or nothing, **Enter** runs it.
- When it changes two things or more, press **Enter**, then **Enter** again. **Esc** cancels.
- **Undo**, `/undo` or Ctrl+Z takes back everything it changed, in one go. A sync or a daily brief can't be taken back.
- If a step can't be done, for example when no open task matches, nothing is done and the box says why.

### What a step can do

| Step | What it does |
|---|---|
| Log an entry | Saves an entry with this text. The AI organizes it as usual, `#tags` and `!private` work |
| Add a task | Adds a task, due today, tomorrow, on the next Monday (or another weekday), or with no date |
| Mark a task done | Marks the open task that best matches the words as done, as `/done` does |
| Show a list | Shows tasks done, tasks due, overdue tasks, what you're waiting on from others, or entries, under the box |
| Make today's brief | Makes the [daily brief](daily-brief.md) |
| Sync now | Syncs with your hub or server |
| Open Search with words, Open a page, Lock Avchetan | Leave the capture box, so only the last step can be one of these |

Write `{words}` in a step to put in what you type after the name. With a step that logs `Called {words}`, typing `/called Asha` saves *Called Asha*.

## Make a shortcut

1. Under **Taught**, press **Make a shortcut…**.
2. Type the word, such as `gym`, and the activity it logs, such as *Workout*.
3. Choose its category and, if you like, a project and tags.
4. If it has usual numbers, choose **Add a number**, such as Duration 60 min. A shortcut like `pill` needs none.
5. If you added one, choose which number a typed one changes, so `gym 45` works.
6. Press **Try it** to check it, then **Save**.

If you already wrote the word on its own before, the form says how many times. Those entries stay as they are.

The shortcut is used only when the word is the **whole entry**, or the word and a number. *gym was closed today* is a normal entry. The box shows what will be saved before you press Enter; press **Esc** to save the word as a normal entry instead. Dictated text, and text with a copy attached, is always a normal entry.

## Examples to copy

Commands: give each the steps shown, in this order.

| Name | Steps | What typing it does |
|---|---|---|
| `standup` | Show a list: tasks done, yesterday. Show a list: tasks due, today | `/standup` shows both lists under the box |
| `leaving` | Log an entry: `Left the office #work`. Add a task: `Pack lunch`, due tomorrow. Sync now | `/leaving`, then **Enter** again, logs it, adds the task and syncs |
| `bug` | Add a task: `Fix: {words}`, no due date | `/bug login page is slow` adds the task *Fix: login page is slow* |
| `called` | Log an entry: `Called {words}`. Mark a task done: `call {words}` | `/called Asha` logs *Called Asha* and ticks off your task *Call Asha about the lease* |
| `week` | Show a list: entries, in the last 7 days, with the tag `health` | `/week` shows the last 7 days' entries tagged `#health` |
| `bye` | Make today's brief. Lock Avchetan | `/bye` makes the brief, then locks |

Shortcuts:

| Word | Activity | Category | Usual numbers | What you can type |
|---|---|---|---|---|
| `gym` | Workout | Health | Duration 60 min | `gym`, or `gym 45` for 45 minutes |
| `run` | Running | Health | Distance 5 km | `run`, or `run 7.5` for 7.5 km |
| `pill` | Took medicine | Health | none | `pill` |

## Change, turn off or delete one

In the list, the tick turns one on or off, **Edit** changes it and **Delete** removes it, with **Undo** for 10 seconds. Changing a shortcut changes later entries only.

## On the phone

What you taught on your PC comes to the phone with the next sync.

- **A command:** tap **+**, type `/` and tap yours in the list (marked *yours*), or type its name. The box lists what it will do. Tap **Run /leaving**. When it changes two things or more, tap **Yes, make 3 changes** to go on, or **Cancel**.
- **A shortcut:** type `gym` or `gym 45`. The box shows what will be saved; tap **Save**. To save the word as a normal entry instead, tap **Make it a normal entry** first. It works from the home-screen widget too. Dictated text, and text shared from another app, is always a normal entry.
- **Undo** under the box takes back everything the command changed. So does `/undo`, also after you closed the box.
- **While Avchetan is [locked](app-lock.md)**, commands ask you to unlock first. A shortcut still works, but the box doesn't show what it will save.

To turn one off or delete it, open **More → Settings → Taught**. A delete can be undone for 10 seconds, and both reach your other devices. To teach or change one, use your PC.

## Check it worked

1. Make the shortcut `gym` as above.
2. Open the capture box and type `gym 45`. The box says **Workout · Duration: 45 min** and your category.
3. Press **Enter**. The entry shows **Organized** at once.
4. Press Ctrl+Z to take it back.

## Common problems

- **"Avchetan can't …"** after `/teach`: see [Troubleshooting](troubleshooting.md#teach_not_possible).
- **"You already taught that name"**: edit the one in the list, or choose another name ([Troubleshooting](troubleshooting.md#recipe_name_taken)).
- **"Avchetan already has /…"**: the name is one of [Avchetan's own commands](commands.md#the-commands). Choose another.
- **"Its category or project was archived or deleted"**: the shortcut's word is saved as a normal entry until you **Edit** it on your PC and choose another category or project.
- **"… is on the PC only for now"** or **"The Settings page it opens isn’t on this phone"**: the command opens a page the phone doesn't have. Nothing was done; use it on your PC.
- **It isn't on the phone yet**: open **More → Sync** and tap **Sync now**. If that fails, see [Pair your phone](pair-your-phone.md).
- **"Update Avchetan …"**: it was made with a newer version on another device ([Troubleshooting](troubleshooting.md#recipe_needs_update)).
- **"… didn't work, so nothing was changed"**: see [Troubleshooting](troubleshooting.md#recipe_failed).
