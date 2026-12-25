import { ownColoursSchema, themeIdSchema } from '@avchetan/shared';
import { z } from 'zod';
import { THEME_PREFERENCE } from '../appearance/appearance';
import { COLOURS_PREFERENCE } from '../appearance/colours';
import { action } from './define';

/** Settings → Appearance's synced choices (docs/product/new-look.md §1, ADR-0040). */
export const APPEARANCE_ACTIONS = {
  /** The theme for every device that doesn't keep its own. */
  'appearance.setTheme': action(z.object({ theme: themeIdSchema }), ({ store }, { theme }) =>
    store.write((tx) => store.repos.preferences.save(tx, THEME_PREFERENCE, theme)),
  ),
  /** Your colours for every device that doesn't keep its own (new-look.md §6). */
  'appearance.setColours': action(
    z.object({ colours: ownColoursSchema }),
    ({ store }, { colours }) =>
      store.write((tx) => store.repos.preferences.save(tx, COLOURS_PREFERENCE, colours)),
  ),
} as const;
