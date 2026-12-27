import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const capture = require('./capture-widget.js');
const { WIDGET, widgetFiles } = require('./screen-time-widget.js');

const app = { packageName: 'app.avchetan', scheme: 'avchetan' };
const files: Record<string, string> = widgetFiles(app);
const provider = files['java/app/avchetan/widget/ScreenTimeWidgetProvider.kt'] ?? '';
const layout = (form: string) => files[`res/layout/screen_widget_${form}.xml`] ?? '';

describe('screen time widget plugin', () => {
  it('uses only names that a layout, a string or the capture widget has', () => {
    const captured = Object.values(capture.widgetFiles(app)).join('\n');
    const layouts = ['wide', 'narrow', 'row'].map(layout).join('\n');
    const strings = files['res/values/screen_widget.xml'];
    for (const [, id] of provider.matchAll(/R\.id\.(screen_widget_\w+)/g))
      expect(layouts).toContain(`@+id/${id}"`);
    for (const [, name] of `${provider}${layouts}`.matchAll(/(?:R\.string\.|@string\/)(\w+)/g))
      expect(strings).toContain(`name="${name}"`);
    for (const [, name] of layouts.matchAll(/@color\/(\w+)/g))
      expect(captured).toContain(`<color name="${name}">`);
    expect(provider).toContain('"avchetan://screen-time"');
  });

  it('lists five apps when wide, three when narrow or one row high, bars only when wide', () => {
    const apps = (form: string) => layout(form).match(/@\+id\/screen_widget_app_\d/g)?.length;
    expect([apps('wide'), apps('narrow'), apps('row')]).toEqual([5, 3, 3]);
    expect(layout('wide')).toContain('screen_widget_bars_phone');
    expect(layout('narrow')).not.toContain('screen_widget_bars');
  });

  it('has two lines for goals when wide, one for the total when narrow, the caption in a row', () => {
    const goals = (form: string) => layout(form).match(/@\+id\/screen_widget_goal_\d/g)?.length;
    expect([goals('wide'), goals('narrow'), goals('row')]).toEqual([2, undefined, undefined]);
    expect(layout('narrow')).toContain('screen_widget_total_goal');
    // A launcher keeps the old view, so the caption has to be put back.
    expect(provider).toContain('R.id.screen_widget_caption, text ?: label');
  });

  it('shows a made-up day in the widget picker, each attribute once', () => {
    const preview = layout('preview');
    expect(preview).toContain('android:text="4 h 10 min"');
    expect(files['res/xml/screen_widget_info.xml']).toContain('@layout/screen_widget_preview');
    for (const [tag] of preview.matchAll(/<[A-Z][^>]*>/g)) {
      const names = [...tag.matchAll(/android:\w+(?==)/g)].map(([name]) => name);
      expect(new Set(names).size, tag).toBe(names.length);
    }
  });

  it('is added beside the capture widget, once however often prebuild runs', () => {
    const manifest = {
      manifest: { application: [{ $: { 'android:name': '.MainApplication' } }] },
    } as { manifest: { application: { receiver?: { $: Record<string, string> }[] }[] } };
    for (let run = 0; run < 2; run += 1) {
      capture.addReceiver(manifest, app.packageName);
      capture.addReceiver(manifest, app.packageName, WIDGET);
    }
    expect(manifest.manifest.application[0]?.receiver?.map((r) => r.$['android:name'])).toEqual([
      'app.avchetan.widget.CaptureWidgetProvider',
      'app.avchetan.widget.ScreenTimeWidgetProvider',
    ]);

    const main = '  override fun onCreate() {\n    super.onCreate()\n  }';
    const once = capture.addRefresh(main, app.packageName, WIDGET.provider);
    expect(once).toContain('app.avchetan.widget.ScreenTimeWidgetProvider.refresh(this)');
    expect(capture.addRefresh(once, app.packageName, WIDGET.provider)).toBe(once);
  });

  it('reads the place and the provider name the module writes', () => {
    const module = readFileSync(
      new URL(
        '../modules/widget-look/android/src/main/java/app/avchetan/widgetlook/WidgetLookModule.kt',
        import.meta.url,
      ),
      'utf8',
    );
    expect(module).toContain('SCREEN_TIME = "ScreenTimeWidgetProvider"');
    expect(module).toContain('SCREEN_TIME_KEY = "screen_time"');
    expect(provider).toContain('getString("screen_time", null)');
  });
});
