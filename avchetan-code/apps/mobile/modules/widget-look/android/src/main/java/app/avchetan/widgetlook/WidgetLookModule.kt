package app.avchetan.widgetlook

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The home-screen widget's colours from the theme shown (docs/product/new-look.md §5) and today's
 * line (*6 entries · 1 task still due*, docs/product/android-widget.md): the app keeps them where
 * the widgets' providers (plugins/capture-widget-parts, plugins/screen-time-widget-parts) read
 * them, then asks them to draw again. Counts only, never what the user wrote; with the app lock
 * on, no line at all. Today's screen time comes as JSON, already cut down to what may show.
 */
class WidgetLookModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WidgetLook")

    /** `look` holds light_/dark_ for each of ROLES as #RRGGBB, and the mode. */
    Function("setLook") { look: Map<String, String> ->
      val context = appContext.reactContext ?: return@Function
      val editor = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit()
      for (scheme in listOf("light", "dark")) {
        for (role in ROLES) {
          val key = "${scheme}_$role"
          editor.putInt(key, Color.parseColor(look[key] ?: return@Function))
        }
      }
      editor.putString("mode", look["mode"] ?: "system").apply()
      redraw(context, CAPTURE)
      redraw(context, SCREEN_TIME)
    }

    /** `today`: today_date, today_text, next_date, next_text, today_zone; empty clears them. */
    // Android 12+'s colour from the wallpaper (docs/product/new-look.md §6): the accent Android
    // draws with, a darker shade for light backgrounds and a lighter one for dark. Null before 12.
    Function("wallpaperAccent") {
      val context = appContext.reactContext ?: return@Function null
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Function null
      mapOf(
        "light" to hex(context.getColor(android.R.color.system_accent1_600)),
        "dark" to hex(context.getColor(android.R.color.system_accent1_200)),
      )
    }

    Function("setToday") { today: Map<String, String> ->
      val context = appContext.reactContext ?: return@Function
      val editor = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit()
      for (key in TODAY_KEYS) {
        val value = today[key]
        if (value == null) editor.remove(key) else editor.putString(key, value)
      }
      editor.apply()
      redraw(context, CAPTURE)
    }

    Function("setScreenTime") { json: String ->
      val context = appContext.reactContext ?: return@Function
      val kept = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
      if (kept.getString(SCREEN_TIME_KEY, null) == json) return@Function
      kept.edit().putString(SCREEN_TIME_KEY, json).apply()
      redraw(context, SCREEN_TIME)
    }
  }

  private fun hex(color: Int): String = String.format("#%06x", color and 0xFFFFFF)

  private fun redraw(context: Context, name: String) {
    // The provider lives in the app, not in this module: named by the package it is written to.
    val provider = ComponentName(context.packageName, "${context.packageName}.widget.$name")
    val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(provider)
    if (ids.isEmpty()) return
    context.sendBroadcast(
      Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
        .setComponent(provider)
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids),
    )
  }

  companion object {
    const val CAPTURE = "CaptureWidgetProvider"
    const val SCREEN_TIME = "ScreenTimeWidgetProvider"
    const val SCREEN_TIME_KEY = "screen_time"
    const val PREFERENCES = "avchetan_widget_look"
    val ROLES = listOf("background", "inset", "ink", "hint", "accent", "onAccent", "chart1", "chart2")
    val TODAY_KEYS = listOf("today_date", "today_text", "next_date", "next_text", "today_zone")
  }
}
