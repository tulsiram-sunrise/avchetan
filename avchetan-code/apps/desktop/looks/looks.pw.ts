import { writeRawSetting } from '@avchetan/db/testing';
import { type LayoutId, THEME_IDS, type ThemeId } from '@avchetan/shared';
import { expect, test } from '@playwright/test';
import { fakeShell } from './fake-shell';
import { NOW, openMadeUpDay } from './made-up-day';

/**
 * The PC's looks (docs/product/new-look.md §5): Today on a made-up day in each theme, in its own
 * layout, light and dark, plus one theme in another's layout. A changed picture fails; after a
 * change meant to show, `pnpm --filter @avchetan/desktop looks --update-snapshots`.
 */

type Look = { theme: ThemeId; layout: LayoutId | null; mode: 'light' | 'dark' };

const LOOKS: Look[] = [
  ...THEME_IDS.flatMap((theme) =>
    (['light', 'dark'] as const).map((mode) => ({ theme, layout: null, mode })),
  ),
  { theme: 'journal', layout: 'icon-rail', mode: 'light' },
  { theme: 'journal', layout: 'icon-rail', mode: 'dark' },
];

/** The first page of a run starts while Edge and the preview server are cold: 5 s is too short on CI. */
const FIRST_LOAD_MS = 20_000;

for (const look of LOOKS) {
  const name = [look.theme, look.layout ?? 'own-layout', look.mode].join('-');
  test(name, async ({ page }) => {
    const { store, native } = await openMadeUpDay();
    // The settings Settings → Appearance writes (core's appearance.ts), as it stores them.
    await writeRawSetting(store, 'appearance.own_theme', look.theme);
    await writeRawSetting(store, 'appearance.layout', look.layout ?? 'theme');
    await writeRawSetting(store, 'appearance.mode', look.mode);
    await page.exposeFunction('__looksNative', native);
    await page.clock.setFixedTime(new Date(NOW));
    await page.addInitScript(fakeShell);
    await page.goto('/main.html');
    await expect(page.getByRole('region', { name: 'Entries' })).toBeVisible({
      timeout: FIRST_LOAD_MS,
    });
    await expect(page.getByText('Wrote two pages of the travel journal')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
  });
}
