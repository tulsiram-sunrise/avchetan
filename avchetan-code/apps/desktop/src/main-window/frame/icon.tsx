import { ICON_PATHS, type IconName } from '@avchetan/shared';
import { useShownTheme } from '../../queries/appearance';

/** One of the menus' icons, in the text colour, with the theme's stroke. Decorative only. */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const stroke = useShownTheme().theme?.shape.iconStroke ?? 1.75;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      // Fixed markup from ICON_PATHS, never user text.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: constant icon shapes
      dangerouslySetInnerHTML={{ __html: ICON_PATHS[name] }}
    />
  );
}
