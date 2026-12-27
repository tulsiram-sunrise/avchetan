import { appIconPngSchema } from '@avchetan/db';
import type { ClientStore } from '@avchetan/db/sqlite';
import { createLogger } from '@avchetan/shared';

const log = createLogger('screen-time');

/** Each app's icon as a base64 PNG (ADR-0041), for those that have one, from this device. */
export type IconSource = (apps: readonly string[]) => Promise<Record<string, string>>;

/**
 * Saves the icons of apps whose time was just written, if they are new or changed. The time is
 * already safe, so nothing here throws: a picture that can't be read or used only costs its icon.
 */
export async function saveAppIcons(
  store: ClientStore,
  buckets: readonly { app: string }[],
  icons: IconSource,
): Promise<void> {
  const apps = [...new Set(buckets.map((bucket) => bucket.app))];
  if (apps.length === 0) return;
  try {
    const usable = Object.entries(await icons(apps)).filter(
      ([, png]) => appIconPngSchema.safeParse(png).success,
    );
    if (usable.length === 0) return;
    await store.write(async (tx) => {
      for (const [app, png] of usable) await store.repos.appIcons.save(tx, app, png);
    });
  } catch {
    // No detail: it could name an app (rule 11).
    log.warn('could not save app icons');
  }
}
