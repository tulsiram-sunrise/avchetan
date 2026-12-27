package app.avchetan.hubnearby

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Listens once for this phone's hub over Bluetooth Low Energy (docs/product/screen-time-goals.md
 * §4). The app gives the first bytes its own hub's broadcast can have, so Android passes on
 * nothing else that is nearby. It stops a moment after the first match, or when the time is up;
 * nothing runs in the background. The app reads the address and checks the hub there proves
 * itself (ADR-0035).
 */
class HubNearbyModule : Module() {
  private val context: Context?
    get() = appContext.reactContext

  private val adapter: BluetoothAdapter?
    get() = (context?.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

  override fun definition() = ModuleDefinition {
    Name("HubNearby")

    // Before Android 12 a scan needs the location permission, which Avchetan doesn't ask for.
    Function("isAvailable") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
        context?.packageManager?.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE) == true
    }

    Function("isOn") { adapter?.isEnabled == true }

    // *Nearby devices*: Android asks only while it may, and answers at once afterwards.
    AsyncFunction("allow") { promise: Promise ->
      Permissions.askForPermissionsWithPermissionsManager(
        appContext.permissions,
        promise,
        Manifest.permission.BLUETOOTH_SCAN,
      )
    }

    AsyncFunction("listen") { company: Int, prefixes: List<List<Int>>, timeoutMs: Int, promise: Promise ->
      val scanner = adapter?.bluetoothLeScanner
      if (scanner == null) {
        promise.reject(FAILED, "Bluetooth is not ready", null)
        return@AsyncFunction
      }
      val filters = prefixes.map { prefix ->
        val bytes = ByteArray(prefix.size) { prefix[it].toByte() }
        ScanFilter.Builder()
          .setManufacturerData(company, bytes, ByteArray(bytes.size) { 0xFF.toByte() })
          .build()
      }
      Search(scanner, company, filters, timeoutMs.coerceIn(1_000, 15_000), promise).start()
    }
  }

  @SuppressLint("MissingPermission") // Asked with `allow` just before; a refusal is caught here.
  private class Search(
    private val scanner: BluetoothLeScanner,
    private val company: Int,
    private val filters: List<ScanFilter>,
    private val timeoutMs: Int,
    private val promise: Promise,
  ) : ScanCallback() {
    private val main = Handler(Looper.getMainLooper())
    private val found = mutableSetOf<List<Int>>()
    private var finished = false

    fun start() {
      val settings = ScanSettings.Builder()
        .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
        .build()
      try {
        scanner.startScan(filters, settings, this)
      } catch (error: RuntimeException) {
        // Bluetooth turned off or the permission taken away just now.
        fail(error.javaClass.simpleName)
        return
      }
      main.postDelayed({ finish() }, timeoutMs.toLong())
    }

    override fun onScanResult(callbackType: Int, result: ScanResult) {
      val data = result.scanRecord?.getManufacturerSpecificData(company) ?: return
      main.post {
        if (finished) return@post
        // A PC with two addresses sends two broadcasts: wait a moment for the other.
        if (found.isEmpty()) main.postDelayed({ finish() }, SETTLE_MS)
        found.add(data.map { it.toInt() and 0xFF })
      }
    }

    override fun onScanFailed(errorCode: Int) {
      main.post { fail("code $errorCode") }
    }

    private fun fail(reason: String) {
      if (finished) return
      finished = true
      Log.w(TAG, "search did not start ($reason)")
      promise.reject(FAILED, "The search did not start", null)
    }

    private fun finish() {
      if (finished) return
      finished = true
      try {
        scanner.stopScan(this)
      } catch (error: RuntimeException) {
        Log.w(TAG, "search was already stopped: ${error.javaClass.simpleName}")
      }
      promise.resolve(found.toList())
    }
  }

  private companion object {
    const val TAG = "HubNearby"
    const val FAILED = "ERR_NEARBY_SEARCH"
    const val SETTLE_MS = 1_500L
  }
}
