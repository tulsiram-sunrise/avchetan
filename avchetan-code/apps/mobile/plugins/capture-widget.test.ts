import { createRequire } from 'node:module';
import { THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  addKeepIntent,
  addReceiver,
  addRefresh,
  CLASSIC,
  widgetFiles,
} = require('./capture-widget.js');

const app = { packageName: 'app.avchetan', scheme: 'avchetan' };

describe('capture widget plugin', () => {
  it('writes the provider, its two layouts, info and colours for light, dark and Android 12', () => {
    const files: Record<string, string> = widgetFiles(app);

    expect(Object.keys(files).sort()).toEqual([
      'java/app/avchetan/widget/CaptureWidgetProvider.kt',
      'java/app/avchetan/widget/WidgetSupport.kt',
      'res/drawable/capture_widget_background.xml',
      'res/drawable/capture_widget_bar_background.xml',
      'res/drawable/capture_widget_circle.xml',
      'res/drawable/capture_widget_mic.xml',
      'res/drawable/capture_widget_pen.xml',
      'res/layout/capture_widget.xml',
      'res/layout/capture_widget_small.xml',
      'res/values-night-v31/capture_widget.xml',
      'res/values-night/capture_widget.xml',
      'res/values-v31/capture_widget.xml',
      'res/values/capture_widget.xml',
      'res/xml/capture_widget_info.xml',
    ]);
    const provider = files['java/app/avchetan/widget/CaptureWidgetProvider.kt'];
    expect(provider).toContain('package app.avchetan.widget');
    expect(provider).toContain('import app.avchetan.R');
    expect(provider).toContain('"avchetan://capture?from=widget"');
    for (const name of [
      'background',
      'inset',
      'ink',
      'hint',
      'accent',
      'on_accent',
      'chart1',
      'chart2',
    ]) {
      for (const values of ['values', 'values-night', 'values-v31', 'values-night-v31']) {
        expect(files[`res/${values}/capture_widget.xml`]).toContain(`capture_widget_${name}"`);
      }
    }
    expect(files['res/values/capture_widget.xml']).toContain("What\\'s on your mind?");
  });

  it('adds the receiver once, however often prebuild runs', () => {
    const manifest = { manifest: { application: [{ $: { 'android:name': '.MainApplication' } }] } };

    addReceiver(manifest, app.packageName);
    addReceiver(manifest, app.packageName);

    const receivers = manifest.manifest.application[0].receiver;
    expect(receivers).toHaveLength(1);
    expect(receivers[0].$['android:name']).toBe('app.avchetan.widget.CaptureWidgetProvider');
    expect(receivers[0]['meta-data'][0].$['android:resource']).toBe('@xml/capture_widget_info');
  });

  it('refreshes the widget when the app starts, once', () => {
    const main =
      'class MainApplication {\n  override fun onCreate() {\n    super.onCreate()\n  }\n}';

    const once = addRefresh(main, app.packageName);

    expect(addRefresh(once, app.packageName)).toBe(once);
    expect(once).toContain(
      'super.onCreate()\n    app.avchetan.widget.CaptureWidgetProvider.refresh(this)',
    );
  });

  it('makes MainActivity keep the widget link that wakes a killed app, once', () => {
    const main =
      'package app.avchetan\n\nimport android.os.Bundle\n\nclass MainActivity {\n  override fun getMainComponentName(): String = "main"\n}';

    const once = addKeepIntent(main);

    expect(addKeepIntent(once)).toBe(once);
    expect(once).toContain('package app.avchetan\n\nimport android.content.Intent\n');
    expect(once).toMatch(/setIntent\(intent\)\n\s+super\.onNewIntent\(intent\)/);
    expect(once.indexOf('onNewIntent')).toBeLessThan(once.indexOf('getMainComponentName'));
  });
});

describe('the widget in the theme', () => {
  it("starts in Classic's colours", () => {
    for (const scheme of ['light', 'dark'] as const) {
      const palette = THEMES.classic[scheme];
      expect(CLASSIC[scheme]).toEqual({
        background: palette.surfaceRaised,
        inset: palette.surfaceSubtle,
        ink: palette.ink,
        hint: palette.inkMuted,
        accent: palette.accent,
        onAccent: palette.onAccent,
        chart1: palette.chart[0],
        chart2: palette.chart[1],
      });
    }
  });

  it('reads the colours the app keeps for it, skipping any it never kept', () => {
    const files: Record<string, string> = widgetFiles(app);
    const provider = files['java/app/avchetan/widget/CaptureWidgetProvider.kt'];
    const support = files['java/app/avchetan/widget/WidgetSupport.kt'];
    // The name modules/widget-look/…/WidgetLookModule.kt writes to.
    expect(support).toContain('getSharedPreferences("avchetan_widget_look"');
    expect(support).toContain('setColorInt(id, method, light, dark)');
    expect(support).toContain('if (!look.contains("light_" + role)) continue');
    const coloured = [
      'capture_widget_shape',
      'capture_widget_bar_shape',
      'capture_widget_date',
      'capture_widget_counts',
      'capture_widget_hint',
      'capture_widget_pen',
      'capture_widget_voice_circle',
      'capture_widget_mic',
    ];
    for (const id of coloured) {
      expect(provider).toContain(`R.id.${id}`);
      expect(files['res/layout/capture_widget.xml']).toContain(`@+id/${id}`);
    }
  });

  it('is a card with today when tall, the bar alone when short, each with its tap targets', () => {
    const files: Record<string, string> = widgetFiles(app);
    const provider = files['java/app/avchetan/widget/CaptureWidgetProvider.kt'];
    const card = files['res/layout/capture_widget.xml'];
    const small = files['res/layout/capture_widget_small.xml'];
    expect(provider).toContain(
      'if (card) R.layout.capture_widget else R.layout.capture_widget_small',
    );
    for (const id of ['capture_widget_today', 'capture_widget_date', 'capture_widget_counts']) {
      expect(card).toContain(`@+id/${id}`);
      expect(small).not.toContain(`@+id/${id}`);
    }
    for (const id of ['capture_widget_bar', 'capture_widget_voice']) {
      expect(card).toContain(`@+id/${id}`);
      expect(small).toContain(`@+id/${id}`);
    }
    expect(provider).toContain('"avchetan://capture?from=widget&voice=1"');
    expect(provider).toContain('widgetLink(context, 2, "avchetan://")');
    expect(files['res/xml/capture_widget_info.xml']).toContain('android:targetCellHeight="2"');
  });

  it("shows today's line or, after midnight, the next day's; otherwise the date alone", () => {
    const files: Record<string, string> = widgetFiles(app);
    const provider = files['java/app/avchetan/widget/CaptureWidgetProvider.kt'];
    for (const key of ['today_date', 'today_text', 'next_date', 'next_text', 'today_zone']) {
      expect(provider).toContain(`"${key}"`);
    }
    expect(provider).toContain('setViewVisibility(R.id.capture_widget_counts, View.GONE)');
    expect(files['java/app/avchetan/widget/WidgetSupport.kt']).toContain(
      '.set(AlarmManager.RTC, next.timeInMillis, pending)',
    );
  });

  it('draws the mic of the icon set, coloured by the accent, not an emoji', () => {
    const files: Record<string, string> = widgetFiles(app);
    expect(files['res/layout/capture_widget.xml']).toContain('@drawable/capture_widget_mic');
    expect(files['res/layout/capture_widget.xml']).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(files['res/drawable/capture_widget_mic.xml']).toContain('<vector');
    expect(files['res/layout/capture_widget_small.xml']).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(files['res/drawable/capture_widget_mic.xml']).toContain('<vector');
    expect(files['java/app/avchetan/widget/CaptureWidgetProvider.kt']).toContain(
      'Triple(R.id.capture_widget_voice_circle, "setColorFilter", "accent")',
    );
  });
});
