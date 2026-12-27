package app.avchetan.screenusage

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/**
 * The phone's own screen time (docs/product/phone-screen-time.md §1): which app came to the front
 * and when the screen went off, from Android's usage events, with apps' names and icons. It only
 * hands facts over; what is kept is decided in packages/core (usage-recorder.ts).
 */
class ScreenUsageModule : Module() {
  private val context: Context?
    get() = appContext.reactContext

  override fun definition() = ModuleDefinition {
    Name("ScreenUsage")

    Function("hasAccess") { context?.let { hasAccess(it) } ?: false }

    Function("openAccessSettings") { context?.let { openAccessSettings(it) } }

    AsyncFunction("events") { fromMs: Double, untilMs: Double ->
      context?.let { events(it, fromMs.toLong(), untilMs.toLong()) }
    }

    AsyncFunction("notCounted") { context?.let { notCounted(it) } }

    AsyncFunction("labels") { apps: List<String> -> context?.let { labels(it, apps) } }

    AsyncFunction("icons") { apps: List<String> -> context?.let { icons(it, apps) } }

    AsyncFunction("launcherApps") { context?.let { launcherApps(it) } }
  }

  /** Android's *Usage access* page: Avchetan's own where the phone has one, or the list. */
  private fun openAccessSettings(context: Context) {
    val page = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(Intent(page).setData(Uri.fromParts("package", context.packageName, null)))
    } catch (_: ActivityNotFoundException) {
      context.startActivity(page)
    }
  }

  private fun labels(context: Context, apps: List<String>): Map<String, String> {
    val packages = context.packageManager
    return forEachFound(apps) { app ->
      packages.getApplicationLabel(packages.getApplicationInfo(app, 0)).toString()
    }
  }

  private fun icons(context: Context, apps: List<String>): Map<String, String> =
    forEachFound(apps) { app -> iconPng(context.packageManager.getApplicationIcon(app)) }

  /** Every app with a launcher icon, by package, with its label. */
  private fun launcherApps(context: Context): Map<String, String> {
    val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val apps = context.packageManager.queryIntentActivities(launcher, 0)
      .map { it.activityInfo.packageName }
    return labels(context, apps.distinct())
  }

  private fun hasAccess(context: Context): Boolean {
    val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    @Suppress("DEPRECATION") // unsafeCheckOpNoThrow is Android 10+, and does the same.
    val mode = ops.checkOpNoThrow(
      AppOpsManager.OPSTR_GET_USAGE_STATS,
      Process.myUid(),
      context.packageName,
    )
    return mode == AppOpsManager.MODE_ALLOWED
  }

  private fun events(context: Context, fromMs: Long, untilMs: Long): List<Map<String, Any>> {
    val usage = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    // Null while the phone is still locked after a restart: said, so nothing is taken as read.
    val events = usage.queryEvents(fromMs, untilMs)
      ?: throw IllegalStateException("Android gave no usage events")
    val event = UsageEvents.Event()
    val found = mutableListOf<Map<String, Any>>()
    while (events.getNextEvent(event)) {
      val atMs = event.timeStamp.toDouble()
      if (event.eventType == FRONT) {
        found.add(mapOf("kind" to "front", "atMs" to atMs, "app" to event.packageName))
      } else if (event.eventType in OFF || (Build.VERSION.SDK_INT < 28 && event.eventType == LEFT)) {
        found.add(mapOf("kind" to "off", "atMs" to atMs))
      }
    }
    return found
  }

  /** The phone's home screens, and Avchetan. */
  private fun notCounted(context: Context): List<String> {
    val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
    val homes = context.packageManager.queryIntentActivities(home, PackageManager.MATCH_DEFAULT_ONLY)
      // Android's Settings has a stand-in home screen with a low priority; Settings itself counts.
      .filter { it.priority >= 0 }
      .map { it.activityInfo.packageName }
    return (homes + context.packageName).distinct()
  }

  /** Leaves out an app that is gone or that Android doesn't show us. */
  private fun forEachFound(apps: List<String>, read: (String) -> String): Map<String, String> {
    val found = mutableMapOf<String, String>()
    for (app in apps) {
      try {
        found[app] = read(app)
      } catch (_: PackageManager.NameNotFoundException) {
        continue
      }
    }
    return found
  }

  /** ADR-0041: 48 × 48 px and at most 8 KB; a very detailed icon loses its finest shades. */
  private fun iconPng(icon: Drawable): String {
    val bitmap = Bitmap.createBitmap(ICON_PX, ICON_PX, Bitmap.Config.ARGB_8888)
    icon.setBounds(0, 0, ICON_PX, ICON_PX)
    icon.draw(Canvas(bitmap))
    var png = compress(bitmap)
    if (png.size > MAX_ICON_BYTES) {
      val pixels = IntArray(ICON_PX * ICON_PX)
      bitmap.getPixels(pixels, 0, ICON_PX, 0, 0, ICON_PX, ICON_PX)
      for (i in pixels.indices) pixels[i] = pixels[i] and 0xFFF0F0F0.toInt()
      bitmap.setPixels(pixels, 0, ICON_PX, 0, 0, ICON_PX, ICON_PX)
      png = compress(bitmap)
    }
    bitmap.recycle()
    return Base64.encodeToString(png, Base64.NO_WRAP)
  }

  private fun compress(bitmap: Bitmap): ByteArray =
    ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()

  companion object {
    // UsageEvents.Event's numbers; the named constants for the last three need Android 9 and 10.
    /** ACTIVITY_RESUMED (MOVE_TO_FOREGROUND before Android 10). */
    const val FRONT = 1
    /** MOVE_TO_BACKGROUND: Android 7 and 8 have no screen-off event, so leaving an app ends it. */
    const val LEFT = 2
    /** SCREEN_NON_INTERACTIVE, DEVICE_SHUTDOWN, DEVICE_STARTUP. */
    val OFF = setOf(16, 26, 27)
    const val ICON_PX = 48
    const val MAX_ICON_BYTES = 8 * 1024
  }
}
