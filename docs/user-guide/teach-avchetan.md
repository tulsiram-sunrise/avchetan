# Teach Avchetan your own commands and shortcuts

*Since v0.11.0, on Windows.* Teach Avchetan things you do often, once. After that they run at once, offline, and without the AI. There are two kinds:

- A **command** does several things at once. You type it after `/`: `/leaving` can log *Left the office*, add a task for tomorrow and sync.
- A **shortcut** is one word that logs an activity. Type `gym` and a 60 minute workout is logged; type `gym 45` and it is 45 minutes.

You make both in **Settings → Capture box → Taught**. They sync to your other devices.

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
6. Press **Save**.

The shortcut is used only when the word is the **whole entry**, or the word and a number. *gym was closed today* is a normal entry. The box shows what will be saved before you press Enter; press **Esc** to save the word as a normal entry instead. Dictated text, and text with a copy attached, is always a normal entry.

## Change, turn off or delete one

In the list, the tick turns one on or off, **Edit** changes it and **Delete** removes it, with **Undo** for 10 seconds. Changing a shortcut changes later entries only.

## Check it worked

1. Make the shortcut `gym` as above.
2. Open the capture box and type `gym 45`. The box says **Workout · Duration: 45 min** and your category.
3. Press **Enter**. The entry shows **Organized** at once.
4. Press Ctrl+Z to take it back.

## Common problems

- **"That name is already used"**: you already taught that name. Edit the one in the list, or choose another name.
- **"Avchetan already has /…"**: the name is one of [Avchetan's own commands](commands.md#the-commands). Choose another.
- **"Its category or project was archived or deleted"**: the shortcut's word is saved as a normal entry until you **Edit** it and choose another category or project.
- **"Update Avchetan …"**: it was made with a newer version on another device ([Troubleshooting](troubleshooting.md#recipe_needs_update)).
- **"… didn't work, so nothing was changed"**: see [Troubleshooting](troubleshooting.md#recipe_failed).
