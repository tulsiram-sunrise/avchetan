// The Screen time widget's layouts, size and words, written into android/ by
// plugins/screen-time-widget.js. Its colours and rounded panel are the Quick capture widget's.

const { MAX_APPS } = require('./provider');

const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n${body.trim()}\n`;

function text(id, { size, color, width = 'match_parent', extra = '', lines = 1 }) {
  return `
<TextView
    android:id="@+id/screen_widget_${id}"
    android:layout_width="${width}"
    android:layout_height="wrap_content"
    android:ellipsize="end"
    android:includeFontPadding="false"
    ${lines === 1 ? 'android:singleLine="true"' : `android:maxLines="${lines}"`}
    android:textColor="@color/capture_widget_${color}"
    android:textSize="${size}sp" ${extra} />`;
}

const icon = (n, described) => `
<ImageView
    android:id="@+id/screen_widget_icon_${n}"
    android:layout_width="16dp"
    android:layout_height="16dp"
    android:importantForAccessibility="${described ? 'yes' : 'no'}" />`;

/** Icon, name and time; every line shares the height, so they fit however tall it is. */
const appLine = (n) => `
<LinearLayout
    android:id="@+id/screen_widget_app_${n}"
    android:layout_width="match_parent"
    android:layout_height="0dp"
    android:layout_weight="1"
    android:gravity="center_vertical"
    android:orientation="horizontal"
    android:visibility="gone">${icon(n, false)}${text(`name_${n}`, {
      size: 13,
      color: 'ink',
      width: '0dp',
      extra: 'android:layout_marginStart="6dp" android:layout_weight="1"',
    })}${text(`time_${n}`, {
      size: 12,
      color: 'hint',
      width: 'wrap_content',
      extra: 'android:layout_marginStart="6dp"',
    })}
</LinearLayout>`;

const appLines = (count) => Array.from({ length: count }, (_, n) => appLine(n + 1)).join('');

/** One row high: an icon over its time. */
const appColumn = (n) => `
<LinearLayout
    android:id="@+id/screen_widget_app_${n}"
    android:layout_width="wrap_content"
    android:layout_height="wrap_content"
    android:layout_marginStart="10dp"
    android:gravity="center_horizontal"
    android:orientation="vertical"
    android:visibility="gone">${icon(n, true)}${text(`time_${n}`, {
      size: 11,
      color: 'hint',
      width: 'wrap_content',
      extra: 'android:layout_marginTop="2dp"',
    })}
</LinearLayout>`;

const caption = (id) =>
  text(id, { size: 12, color: 'hint', extra: 'android:text="@string/screen_widget_label"' });

const total = (size) => text('total', { size, color: 'ink', extra: 'android:textStyle="bold"' });

const picture = (id, tint) => `
<ImageView
    android:id="@+id/screen_widget_${id}"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:importantForAccessibility="no"
    android:scaleType="fitXY"
    android:tint="@color/capture_widget_${tint}" />`;

/** The panel, the content, and in its place the one line for hidden or nothing yet. */
const frame = (padding, content) =>
  xml(`
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@android:id/background"
    android:layout_width="match_parent"
    android:layout_height="match_parent">
<ImageView
    android:id="@+id/screen_widget_shape"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:importantForAccessibility="no"
    android:scaleType="fitXY"
    android:src="@drawable/capture_widget_background" />
<LinearLayout
    android:id="@+id/screen_widget_empty"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:gravity="center_vertical"
    android:orientation="vertical"
    android:paddingHorizontal="16dp">${caption('empty_caption')}${text('message', {
      size: 15,
      color: 'ink',
      extra: 'android:layout_marginTop="2dp" android:text="@string/screen_widget_no_data"',
    })}
</LinearLayout>
${content.replace(
  'CONTENT',
  `android:id="@+id/screen_widget_content"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:paddingHorizontal="16dp"
    android:paddingVertical="${padding}dp"
    android:visibility="gone"`,
)}
</FrameLayout>`);

const wide = () =>
  frame(
    12,
    `
<LinearLayout CONTENT
    android:orientation="horizontal">
<LinearLayout
    android:layout_width="0dp"
    android:layout_height="match_parent"
    android:layout_weight="1"
    android:gravity="center_vertical"
    android:orientation="vertical">${caption('caption')}${total(24)}${text('split', { size: 11, color: 'hint', lines: 2 })}
<FrameLayout
    android:id="@+id/screen_widget_bars"
    android:layout_width="match_parent"
    android:layout_height="0dp"
    android:layout_marginTop="6dp"
    android:layout_weight="1">${picture('bars_pc', 'chart1')}${picture('bars_phone', 'chart2')}
</FrameLayout>
</LinearLayout>
<LinearLayout
    android:id="@+id/screen_widget_apps"
    android:layout_width="0dp"
    android:layout_height="match_parent"
    android:layout_marginStart="14dp"
    android:layout_weight="1.15"
    android:orientation="vertical">${appLines(MAX_APPS)}
</LinearLayout>
</LinearLayout>`,
  );

const narrow = () =>
  frame(
    12,
    `
<LinearLayout CONTENT
    android:gravity="center_vertical"
    android:orientation="vertical">${caption('caption')}${total(20)}
<LinearLayout
    android:id="@+id/screen_widget_apps"
    android:layout_width="match_parent"
    android:layout_height="0dp"
    android:layout_marginTop="4dp"
    android:layout_weight="1"
    android:orientation="vertical">${appLines(3)}
</LinearLayout>
</LinearLayout>`,
  );

const row = () =>
  frame(
    4,
    `
<LinearLayout CONTENT
    android:gravity="center_vertical"
    android:orientation="horizontal">
<LinearLayout
    android:layout_width="0dp"
    android:layout_height="wrap_content"
    android:layout_weight="1"
    android:orientation="vertical">${caption('caption')}${total(17)}
</LinearLayout>
<LinearLayout
    android:id="@+id/screen_widget_apps"
    android:layout_width="wrap_content"
    android:layout_height="wrap_content"
    android:orientation="horizontal">${[1, 2, 3].map(appColumn).join('')}
</LinearLayout>
</LinearLayout>`,
  );

/**
 * The widget picker's picture: the wide form with a made-up day, in the widget's own colours.
 */
function preview() {
  const sample = [
    ['Browser', '1 h 40 min'],
    ['Notes', '1 h 5 min'],
    ['Music', '50 min'],
    ['Calendar', '25 min'],
    ['Maps', '10 min'],
  ];
  const put = (layout, id, attributes) => {
    const start = `android:id="@+id/screen_widget_${id}"`;
    if (!layout.includes(start)) throw new Error(`screen-time-widget: no ${id} to preview`);
    return layout.replace(start, `${start}\n    ${attributes}`);
  };
  let layout = wide()
    .replaceAll('android:visibility="gone"', '')
    .replace('android:text="@string/screen_widget_no_data"', '');
  layout = put(layout, 'empty', 'android:visibility="gone"');
  layout = put(layout, 'total', 'android:text="4 h 10 min"');
  layout = put(layout, 'split', 'android:text="PC 2 h 45 min\\nPhone 1 h 25 min"');
  layout = put(layout, 'bars_pc', 'android:src="@drawable/screen_widget_preview_bars"');
  sample.forEach(([name, time], index) => {
    const n = index + 1;
    layout = put(layout, `name_${n}`, `android:text="${name}"`);
    layout = put(layout, `time_${n}`, `android:text="${time}"`);
    layout = put(
      layout,
      `icon_${n}`,
      'android:src="@drawable/capture_widget_circle"\n    android:tint="@color/capture_widget_chart2"',
    );
  });
  return layout;
}

/** The preview's bars: hour and height out of 48. */
const PREVIEW_BARS = [
  [8, 14],
  [9, 40],
  [10, 48],
  [11, 26],
  [13, 34],
  [14, 42],
  [15, 18],
  [18, 12],
  [20, 24],
];

const previewBars = () =>
  xml(`
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="144dp"
    android:height="48dp"
    android:viewportWidth="144"
    android:viewportHeight="48">
  <path
      android:fillColor="#FFFFFFFF"
      android:pathData="${PREVIEW_BARS.map(([hour, high]) => `M${hour * 6},${48 - high}h5v${high}h-5z`).join('')}" />
</vector>`);

/** Every resource file, keyed by its path under `android/app/src/main/`. */
function resourceFiles() {
  return {
    'res/layout/screen_widget_wide.xml': wide(),
    'res/layout/screen_widget_preview.xml': preview(),
    'res/drawable/screen_widget_preview_bars.xml': previewBars(),
    'res/layout/screen_widget_narrow.xml': narrow(),
    'res/layout/screen_widget_row.xml': row(),
    'res/xml/screen_widget_info.xml': xml(`
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/screen_widget_description"
    android:initialLayout="@layout/screen_widget_wide"
    android:minWidth="110dp"
    android:minHeight="110dp"
    android:minResizeWidth="110dp"
    android:minResizeHeight="40dp"
    android:previewImage="@mipmap/ic_launcher"
    android:previewLayout="@layout/screen_widget_preview"
    android:resizeMode="horizontal|vertical"
    android:targetCellWidth="4"
    android:targetCellHeight="2"
    android:updatePeriodMillis="0"
    android:widgetCategory="home_screen" />`),
    'res/values/screen_widget.xml': xml(`
<resources>
    <string name="screen_widget_label">Screen time</string>
    <string name="screen_widget_description">Today\\'s total and top apps, on your phone and PCs</string>
    <string name="screen_widget_locked">Locked: tap to open</string>
    <string name="screen_widget_nothing">Nothing yet today</string>
    <string name="screen_widget_no_data">Open Avchetan to see today</string>
</resources>`),
  };
}

module.exports = { resourceFiles };
