// The goals on the Screen time widget (docs/product/screen-time-goals.md §1): their part of the
// provider's Kotlin. The app hands over only goals that may show, already in words
// (src/services/screen-widget-goals.ts).

/** The most goals it lists, on the wide form, in the place of the last apps. */
const MAX_GOALS = 2;

const ids = (part) =>
  Array.from({ length: MAX_GOALS }, (_, n) => `R.id.screen_widget_${part}_${n + 1}`).join(', ');

const goalIds = `
    private val GOALS = listOf(${ids('goal')})
    private val GOAL_NAMES = listOf(${ids('goal_name')})
    private val GOAL_TIMES = listOf(${ids('goal_time')})`;

const goalFunctions = `
  /** How many goals fit: one app always stays, unless only the total may show. */
  private fun goalsShown(day: JSONObject?, apps: Int, room: Int): Int {
    val goals = day?.optJSONArray("goals")?.length() ?: 0
    return minOf(goals, ${MAX_GOALS}, if (apps == 0) room else room - 1).coerceAtLeast(0)
  }

  /** The wide form's lines under the apps, each with its name and how far it is. */
  private fun showGoals(views: RemoteViews, day: JSONObject?, shown: Int) {
    val goals = day?.optJSONArray("goals") ?: JSONArray()
    for (index in GOALS.indices) {
      views.setViewVisibility(GOALS[index], if (index < shown) View.VISIBLE else View.GONE)
      if (index >= shown) continue
      val goal = goals.getJSONObject(index)
      views.setTextViewText(GOAL_NAMES[index], goal.getString("name"))
      views.setTextViewText(GOAL_TIMES[index], goal.getString("time"))
      views.setContentDescription(GOALS[index], goal.getString("said"))
    }
  }

  /**
   * The small forms have room for a goal about the total only. Narrow: a line under it. One row
   * high: in the caption's place, which comes back when the goal goes.
   */
  private fun showTotalGoal(context: Context, views: RemoteViews, form: Form, goal: JSONObject?) {
    val label = context.getString(R.string.screen_widget_label)
    val text = goal?.getString("time")
    if (form == Form.NARROW) {
      views.setViewVisibility(R.id.screen_widget_total_goal, if (text == null) View.GONE else View.VISIBLE)
      views.setTextViewText(R.id.screen_widget_total_goal, text ?: "")
      views.setContentDescription(R.id.screen_widget_total_goal, goal?.getString("said") ?: "")
    }
    if (form == Form.ROW) {
      views.setTextViewText(R.id.screen_widget_caption, text ?: label)
      views.setContentDescription(R.id.screen_widget_caption, goal?.getString("said") ?: label)
    }
  }
`;

const goalTargets = `GOAL_NAMES.map { Triple(it, "setTextColor", "ink") } +
    GOAL_TIMES.map { Triple(it, "setTextColor", "hint") }`;

module.exports = { MAX_GOALS, goalIds, goalFunctions, goalTargets };
