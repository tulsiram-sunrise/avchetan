package app.avchetan.widgetlook

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * The home-screen widget's colours from the theme shown (docs/product/new-look.md §5): the app
 * keeps them where the widget's provider (plugins/capture-widget.js) reads them, then asks it to
 * draw again. Only colours and the light-or-dark choice are kept; nothing the user wrote.
 */
class WidgetLookModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("WidgetLook")

    /** `look` holds light_/dark_ background, hint and accent as #RRGGBB, and the mode. */
    Function("setLook") { look: Map<String, String> ->
      val context = appContext.reactContext ?: return@Function
      val editor = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).edit()
      for (scheme in listOf("light", "dark")) {
        for (role in listOf("background", "hint", "accent")) {
          val key = "${scheme}_$role"
          editor.putInt(key, Color.parseColor(look[key] ?: return@Function))
        }
      }
      editor.putString("mode", look["mode"] ?: "system").apply()
      redraw(context)
    }
  }

  private fun redraw(context: Context) {
    // The provider lives in the app, not in this module: named by the package it is written to.
    val provider = ComponentName(context.packageName, "${context.packageName}.widget.CaptureWidgetProvider")
    val ids = AppWidgetManager.getInstance(context).getAppWidgetIds(provider)
    if (ids.isEmpty()) return
    context.sendBroadcast(
      Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
        .setComponent(provider)
        .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids),
    )
  }

  companion object {
    const val PREFERENCES = "avchetan_widget_look"
  }
}
