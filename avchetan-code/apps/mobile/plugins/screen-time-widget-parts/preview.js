// What the widget picker shows for the Screen time widget, written into android/ by
// plugins/screen-time-widget.js.

const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n${body.trim()}\n`;

/**
 * The widget picker's picture: the wide form with a made-up day, in the widget's own colours.
 */
function preview(wide) {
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
  let layout = wide
    .replaceAll('android:visibility="gone"', '')
    .replace('android:text="@string/screen_widget_no_data"', '');
  layout = put(layout, 'empty', 'android:visibility="gone"');
  // Nobody has a goal to begin with.
  layout = put(layout, 'goal_1', 'android:visibility="gone"');
  layout = put(layout, 'goal_2', 'android:visibility="gone"');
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

module.exports = { preview, previewBars };
