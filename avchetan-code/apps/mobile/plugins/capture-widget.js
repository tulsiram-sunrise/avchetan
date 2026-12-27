const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('expo/config-plugins');
// The home-screen Quick capture widget (docs/product/android-widget.md): a native AppWidgetProvider
// that shows today's date and line and opens Today or the capture box. No JavaScript runs for it.
// android/ is generated, so every file is written here on each prebuild. It draws itself in the
// theme's colours once the app has handed them over (modules/widget-look); until then in
// Classic's, or the wallpaper's on Android 12+.

const { PROVIDER, providerSource } = require('./capture-widget-parts/provider');
const { CLASSIC, resourceFiles } = require('./capture-widget-parts/resources');
const { supportSource } = require('./capture-widget-parts/support');

const WIDGET = {
  provider: PROVIDER,
  label: '@string/capture_widget_label',
  info: '@xml/capture_widget_info',
};

/** Every file the widget needs, keyed by its path under `android/app/src/main/`. */
function widgetFiles({ packageName, scheme }) {
  const kotlinDir = `java/${packageName.replaceAll('.', '/')}/widget`;
  return {
    [`${kotlinDir}/${PROVIDER}.kt`]: providerSource({ packageName, scheme }),
    [`${kotlinDir}/WidgetSupport.kt`]: supportSource({ packageName }),
    ...resourceFiles(),
  };
}

/** Adds a widget's `<receiver>` to the manifest's application, once. */
function addReceiver(manifest, packageName, widget = WIDGET) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  const name = `${packageName}.widget.${widget.provider}`;
  application.receiver = (application.receiver ?? []).filter((r) => r.$['android:name'] !== name);
  application.receiver.push({
    $: {
      'android:name': name,
      'android:exported': 'false',
      'android:label': widget.label,
    },
    'intent-filter': [
      { action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] },
    ],
    'meta-data': [
      {
        $: {
          'android:name': 'android.appwidget.provider',
          'android:resource': widget.info,
        },
      },
    ],
  });
  return manifest;
}

/** Makes MainApplication.onCreate refresh the provider's widgets, once. */
function addRefresh(contents, packageName, provider = PROVIDER) {
  const refresh = `${packageName}.widget.${provider}.refresh(this)`;
  if (contents.includes(refresh)) return contents;
  const anchor = 'super.onCreate()';
  if (!contents.includes(anchor))
    throw new Error(`capture-widget: no "${anchor}" in MainApplication`);
  return contents.replace(anchor, `${anchor}\n    ${refresh}`);
}

const KEEP_INTENT_MARKER = '// capture-widget: keep the newest intent';
const KEEP_INTENT = `  ${KEEP_INTENT_MARKER}
  // When Android restores this activity after its process was killed, the widget's link arrives
  // here before JavaScript runs, and React Native drops it. Keeping it as the activity's intent
  // lets Linking.getInitialURL() find it.
  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }

`;

/** Makes MainActivity keep the newest intent, once. */
function addKeepIntent(contents) {
  if (contents.includes(KEEP_INTENT_MARKER)) return contents;
  const anchor = '  override fun getMainComponentName()';
  if (!contents.includes(anchor))
    throw new Error(`capture-widget: no "${anchor.trim()}" in MainActivity`);
  const withImport = contents.includes('import android.content.Intent\n')
    ? contents
    : contents.replace(/^(package [^\n]+\n)/, '$1\nimport android.content.Intent\n');
  return withImport.replace(anchor, KEEP_INTENT + anchor);
}

function settings(config) {
  const packageName = config.android?.package;
  const scheme = Array.isArray(config.scheme) ? config.scheme[0] : config.scheme;
  if (!packageName || !scheme) throw new Error('capture-widget: needs android.package and scheme');
  return { packageName, scheme };
}

module.exports = (config) => {
  const { packageName, scheme } = settings(config);
  config = withAndroidManifest(config, (mod) => {
    addReceiver(mod.modResults, packageName);
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    if (mod.modResults.language !== 'kt')
      throw new Error('capture-widget: MainApplication is not Kotlin');
    mod.modResults.contents = addRefresh(mod.modResults.contents, packageName);
    return mod;
  });
  config = withMainActivity(config, (mod) => {
    if (mod.modResults.language !== 'kt')
      throw new Error('capture-widget: MainActivity is not Kotlin');
    mod.modResults.contents = addKeepIntent(mod.modResults.contents);
    return mod;
  });
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const main = path.join(mod.modRequest.platformProjectRoot, 'app/src/main');
      for (const [file, contents] of Object.entries(widgetFiles({ packageName, scheme }))) {
        fs.mkdirSync(path.dirname(path.join(main, file)), { recursive: true });
        fs.writeFileSync(path.join(main, file), contents);
      }
      return mod;
    },
  ]);
};
module.exports.widgetFiles = widgetFiles;
module.exports.CLASSIC = CLASSIC;
module.exports.settings = settings;
module.exports.addReceiver = addReceiver;
module.exports.addRefresh = addRefresh;
module.exports.addKeepIntent = addKeepIntent;
