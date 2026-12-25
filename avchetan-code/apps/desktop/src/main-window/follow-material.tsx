import { createLogger, errorFields, toAppError } from '@avchetan/shared';
import { useEffect } from 'react';
import { useShownTheme } from '../queries/appearance';
import { useServices } from '../services-context';
import { useMediaQuery } from '../use-color-scheme';

const log = createLogger('appearance');

/**
 * Windows 11's Mica behind the main window while Mica is the theme, and otherwise a title bar in
 * the theme's colours (docs/product/new-look.md §1, ADR-0040). Windows 10, high contrast and
 * transparency effects turned off (battery saver turns them off) keep the page's own drawn glow:
 * `data-material` on `<html>` tells the stylesheet. In high contrast the title bar is Windows'
 * own too (an empty colour is Windows' choice).
 */
export function FollowMaterial() {
  const { theme, scheme, palette } = useShownTheme();
  const { platform } = useServices();
  const highContrast = useMediaQuery('(forced-colors: active)');
  const lessTransparency = useMediaQuery('(prefers-reduced-transparency: reduce)');
  const wanted = theme?.material === 'mica' && !highContrast && !lessTransparency;
  const ready = theme !== undefined;
  const background = highContrast ? '' : (palette?.surface ?? '');
  const text = highContrast ? '' : (palette?.ink ?? '');
  useEffect(() => {
    if (!ready) return;
    let current = true;
    const caption = { background, text };
    const shown = (material: 'mica' | 'none') => {
      if (current) document.documentElement.dataset.material = material;
    };
    platform.shell.setMainMaterial(wanted, scheme === 'dark', caption).then(
      (on) => shown(on ? 'mica' : 'none'),
      (error: unknown) => {
        log.warn('mica failed', errorFields(toAppError(error)));
        shown('none');
      },
    );
    return () => {
      current = false;
    };
  }, [ready, wanted, scheme, background, text, platform]);
  return null;
}
