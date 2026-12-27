// The widget's layouts, drawings, size and colours, written into android/ by
// plugins/capture-widget.js (docs/product/android-widget.md).

/** Classic's colours for the widget (packages/shared; the plugin test checks they match). */
const CLASSIC = {
  light: {
    background: '#ffffff',
    inset: '#eef2f7',
    ink: '#151b24',
    hint: '#5d646f',
    accent: '#1f6ac0',
    onAccent: '#ffffff',
    chart1: '#1f6ac0',
    chart2: '#6ea3e0',
  },
  dark: {
    background: '#22272e',
    inset: '#1c2128',
    ink: '#e7ebf2',
    hint: '#999fa8',
    accent: '#5fa1f3',
    onAccent: '#0b1f38',
    chart1: '#5fa1f3',
    chart2: '#3b73b8',
  },
};

const xml = (body) => `<?xml version="1.0" encoding="utf-8"?>\n${body.trim()}\n`;

const ROLES = {
  background: 'capture_widget_background',
  inset: 'capture_widget_inset',
  ink: 'capture_widget_ink',
  hint: 'capture_widget_hint',
  accent: 'capture_widget_accent',
  onAccent: 'capture_widget_on_accent',
  // The Screen time widget's bars (plugins/screen-time-widget-parts): the PCs' and the phone's.
  chart1: 'capture_widget_chart1',
  chart2: 'capture_widget_chart2',
};

function colors(palette) {
  return Object.entries(ROLES)
    .map(([role, name]) => `\n    <color name="${name}">${palette[role]}</color>`)
    .join('');
}

/** A stroked drawing on the icon set's 24 × 24 grid, coloured by a tint. */
const vector = (pathData) =>
  xml(`
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
  <path
      android:pathData="${pathData}"
      android:strokeColor="#FFFFFFFF"
      android:strokeWidth="2"
      android:strokeLineCap="round"
      android:strokeLineJoin="round" />
</vector>`);

const shape = (shapeName, inside) =>
  xml(`
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="${shapeName}">
    ${inside}
</shape>`);

/** The write bar: pen, hint, and the mic in an accent circle. `alone`: it is the whole widget. */
function bar(alone) {
  const own = alone
    ? ''
    : `
    <ImageView
        android:id="@+id/capture_widget_bar_shape"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:importantForAccessibility="no"
        android:scaleType="fitXY"
        android:src="@drawable/capture_widget_bar_background" />`;
  return `
  <FrameLayout
      android:id="@+id/capture_widget_bar"
      android:layout_width="match_parent"
      android:layout_height="${alone ? 'match_parent' : '48dp'}"
      android:contentDescription="@string/capture_widget_action">${own}
    <LinearLayout
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:gravity="center_vertical"
        android:orientation="horizontal"
        android:paddingStart="14dp"
        android:paddingEnd="4dp">
      <ImageView
          android:id="@+id/capture_widget_pen"
          android:layout_width="20dp"
          android:layout_height="20dp"
          android:importantForAccessibility="no"
          android:src="@drawable/capture_widget_pen"
          android:tint="@color/capture_widget_hint" />
      <TextView
          android:id="@+id/capture_widget_hint"
          android:layout_width="0dp"
          android:layout_height="wrap_content"
          android:layout_marginStart="10dp"
          android:layout_weight="1"
          android:ellipsize="end"
          android:importantForAccessibility="no"
          android:singleLine="true"
          android:text="@string/capture_widget_hint"
          android:textColor="@color/capture_widget_hint"
          android:textSize="16sp" />
      <FrameLayout
          android:id="@+id/capture_widget_voice"
          android:layout_width="40dp"
          android:layout_height="40dp"
          android:contentDescription="@string/capture_widget_voice"
          android:focusable="true">
        <ImageView
            android:id="@+id/capture_widget_voice_circle"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:importantForAccessibility="no"
            android:src="@drawable/capture_widget_circle"
            android:tint="@color/capture_widget_accent" />
        <ImageView
            android:id="@+id/capture_widget_mic"
            android:layout_width="match_parent"
            android:layout_height="match_parent"
            android:importantForAccessibility="no"
            android:padding="10dp"
            android:src="@drawable/capture_widget_mic"
            android:tint="@color/capture_widget_on_accent" />
      </FrameLayout>
    </LinearLayout>
  </FrameLayout>`;
}

const panel = `
  <ImageView
      android:id="@+id/capture_widget_shape"
      android:layout_width="match_parent"
      android:layout_height="match_parent"
      android:importantForAccessibility="no"
      android:scaleType="fitXY"
      android:src="@drawable/capture_widget_background" />`;

function cardLayout() {
  return xml(`
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@android:id/background"
    android:layout_width="match_parent"
    android:layout_height="match_parent">${panel}
  <LinearLayout
      android:layout_width="match_parent"
      android:layout_height="match_parent"
      android:orientation="vertical"
      android:padding="12dp">
    <LinearLayout
        android:id="@+id/capture_widget_today"
        android:layout_width="match_parent"
        android:layout_height="0dp"
        android:layout_weight="1"
        android:contentDescription="@string/capture_widget_open_today"
        android:gravity="center_vertical"
        android:orientation="vertical"
        android:paddingHorizontal="6dp">
      <TextView
          android:id="@+id/capture_widget_date"
          android:layout_width="match_parent"
          android:layout_height="wrap_content"
          android:ellipsize="end"
          android:singleLine="true"
          android:text="@string/capture_widget_today"
          android:textColor="@color/capture_widget_ink"
          android:textSize="18sp"
          android:textStyle="bold" />
      <TextView
          android:id="@+id/capture_widget_counts"
          android:layout_width="match_parent"
          android:layout_height="wrap_content"
          android:ellipsize="end"
          android:singleLine="true"
          android:textColor="@color/capture_widget_hint"
          android:textSize="14sp"
          android:visibility="gone" />
    </LinearLayout>${bar(false)}
  </LinearLayout>
</FrameLayout>`);
}

function smallLayout() {
  return xml(`
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@android:id/background"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:minHeight="48dp">${panel}${bar(true)}
</FrameLayout>`);
}

/** Every resource file, keyed by its path under `android/app/src/main/`. */
function resourceFiles() {
  return {
    'res/layout/capture_widget.xml': cardLayout(),
    'res/layout/capture_widget_small.xml': smallLayout(),
    // The icon set's mic and pen (packages/shared/src/appearance/icons.ts), coloured by tints.
    'res/drawable/capture_widget_mic.xml': vector(
      'M9,6a3,3 0,0 1,6 0v5a3,3 0,0 1,-6 0zM5,11a7,7 0,0 0,14 0M12,18v3M8,21h8',
    ),
    'res/drawable/capture_widget_pen.xml': vector('M4,20h4L20,8l-4,-4L4,16z'),
    'res/drawable/capture_widget_circle.xml': shape('oval', '<solid android:color="#FFFFFFFF" />'),
    'res/drawable/capture_widget_background.xml': shape(
      'rectangle',
      '<solid android:color="@color/capture_widget_background" />\n    <corners android:radius="28dp" />',
    ),
    'res/drawable/capture_widget_bar_background.xml': shape(
      'rectangle',
      '<solid android:color="#FFFFFFFF" />\n    <corners android:radius="24dp" />',
    ),
    'res/xml/capture_widget_info.xml': xml(`
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:description="@string/capture_widget_description"
    android:initialLayout="@layout/capture_widget"
    android:minWidth="110dp"
    android:minHeight="110dp"
    android:minResizeWidth="110dp"
    android:minResizeHeight="40dp"
    android:previewImage="@mipmap/ic_launcher"
    android:previewLayout="@layout/capture_widget"
    android:resizeMode="horizontal|vertical"
    android:targetCellWidth="4"
    android:targetCellHeight="2"
    android:updatePeriodMillis="0"
    android:widgetCategory="home_screen" />`),
    'res/values/capture_widget.xml': xml(`
<resources>
    <string name="capture_widget_label">Quick capture</string>
    <string name="capture_widget_hint">What\\'s on your mind?</string>
    <string name="capture_widget_today">Today</string>
    <string name="capture_widget_action">Write an entry in Avchetan</string>
    <string name="capture_widget_voice">Say an entry in Avchetan</string>
    <string name="capture_widget_open_today">Open Today in Avchetan</string>
    <string name="capture_widget_description">Today at a glance, and an entry in one tap</string>${colors(CLASSIC.light)}
</resources>`),
    'res/values-night/capture_widget.xml': xml(`
<resources>${colors(CLASSIC.dark)}
</resources>`),
    // Android 12+: the wallpaper's colours, like the system's own widgets.
    'res/values-v31/capture_widget.xml': xml(`
<resources>${colors({
      background: '@android:color/system_neutral1_50',
      inset: '@android:color/system_neutral1_100',
      ink: '@android:color/system_neutral1_900',
      hint: '@android:color/system_neutral2_700',
      accent: '@android:color/system_accent1_600',
      onAccent: '@android:color/system_accent1_0',
      chart1: '@android:color/system_accent1_600',
      chart2: '@android:color/system_accent1_300',
    })}
</resources>`),
    'res/values-night-v31/capture_widget.xml': xml(`
<resources>${colors({
      background: '@android:color/system_neutral1_800',
      inset: '@android:color/system_neutral1_700',
      ink: '@android:color/system_neutral1_100',
      hint: '@android:color/system_neutral2_200',
      accent: '@android:color/system_accent1_200',
      onAccent: '@android:color/system_accent1_800',
      chart1: '@android:color/system_accent1_200',
      chart2: '@android:color/system_accent1_500',
    })}
</resources>`),
  };
}

module.exports = { CLASSIC, resourceFiles };
