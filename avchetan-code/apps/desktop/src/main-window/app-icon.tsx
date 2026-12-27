import { APP_LETTER_INK, appIconOf, appIconsQuery, appLetter } from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { useServices } from '../services-context';

/**
 * An app's icon beside its name (docs/product/phone-screen-time.md §5), or a coloured circle with
 * its first letter. Only a picture of the name next to it, so a screen reader skips it.
 */
export function AppIcon({ app, name }: { app: string; name: string }) {
  const { store } = useServices();
  const icons = useQuery(appIconsQuery(store));
  // The empty space first, so no letter flashes before the icon.
  if (icons.isPending) return <span aria-hidden="true" className="h-5 w-5 shrink-0" />;
  const icon = icons.data ? appIconOf(icons.data, app) : undefined;
  if (icon) return <img src={icon} alt="" className="h-5 w-5 shrink-0" />;
  const { letter, colour } = appLetter(app, name);
  return (
    <span
      aria-hidden="true"
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold leading-none"
      style={{ backgroundColor: colour, color: APP_LETTER_INK }}
    >
      {letter}
    </span>
  );
}
