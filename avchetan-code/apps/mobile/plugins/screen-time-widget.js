const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('expo/config-plugins');
// The home-screen Screen time widget (docs/product/phone-screen-time.md §6), made as the Quick
// capture widget is and drawn with its colours and Kotlin helpers, so it needs that plugin too.

const { addReceiver, addRefresh, settings } = require('./capture-widget');
const { PROVIDER, providerSource } = require('./screen-time-widget-parts/provider');
const { resourceFiles } = require('./screen-time-widget-parts/resources');

const WIDGET = {
  provider: PROVIDER,
  label: '@string/screen_widget_label',
  info: '@xml/screen_widget_info',
};

/** Every file the widget needs, keyed by its path under `android/app/src/main/`. */
function widgetFiles({ packageName, scheme }) {
  const kotlinDir = `java/${packageName.replaceAll('.', '/')}/widget`;
  return {
    [`${kotlinDir}/${PROVIDER}.kt`]: providerSource({ packageName, scheme }),
    ...resourceFiles(),
  };
}

module.exports = (config) => {
  const app = settings(config);
  config = withAndroidManifest(config, (mod) => {
    addReceiver(mod.modResults, app.packageName, WIDGET);
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    mod.modResults.contents = addRefresh(mod.modResults.contents, app.packageName, PROVIDER);
    return mod;
  });
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const main = path.join(mod.modRequest.platformProjectRoot, 'app/src/main');
      for (const [file, contents] of Object.entries(widgetFiles(app))) {
        fs.mkdirSync(path.dirname(path.join(main, file)), { recursive: true });
        fs.writeFileSync(path.join(main, file), contents);
      }
      return mod;
    },
  ]);
};
module.exports.widgetFiles = widgetFiles;
module.exports.WIDGET = WIDGET;
