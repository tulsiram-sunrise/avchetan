import { derivedId, ValidationError } from '@avchetan/shared';
import { asc, inArray } from 'drizzle-orm';
import { appIconPngSchema } from '../../schema/app-icon';
import { appIcons } from '../../schema/sqlite/tables';
import { chunks, MAX_BOUND } from '../chunks';
import type { ClientDb, Tx } from '../database';
import { getById, live, type RepoDeps, type Row, softDeleteSynced, upsertSynced } from '../synced';
import { appKey, appSchema } from './screen-time-schema';

/**
 * App icons (ADR-0041): small PNGs that sync, so the phone can draw the PC's apps and the other
 * way round. A device saves the icons of the apps it has; nobody else writes them.
 */

export type AppIcon = Row<typeof appIcons>;

export const appIconId = (app: string) => derivedId('app_icon', appKey(app));

export function appIconsRepo(deps: RepoDeps) {
  return {
    /**
     * Saves an app's icon, if it is new or changed; returns the row, or null when nothing was
     * written. An icon another device saved is left alone: two PCs with different versions of a
     * program would otherwise replace each other's icon, and sync it, every time.
     */
    async save(tx: Tx, app: string, png: string): Promise<AppIcon | null> {
      const name = appSchema.safeParse(app);
      const picture = appIconPngSchema.safeParse(png);
      if (!name.success || !picture.success) {
        throw new ValidationError('invalid_input', 'An app icon that can’t be stored');
      }
      const id = appIconId(name.data);
      const contentHash = derivedId('app_icon_png', picture.data);
      const existing = await getById(tx, appIcons, id);
      if (existing && !existing.deletedAt) {
        const unchanged = existing.contentHash === contentHash;
        if (unchanged || existing.updatedByDevice !== deps.deviceId) return null;
      }
      return upsertSynced(tx, deps, appIcons, {
        id,
        app: name.data,
        png: picture.data,
        contentHash,
      });
    },

    /** Every app's icon, by app name. */
    list(db: ClientDb | Tx): Promise<AppIcon[]> {
      return db.select().from(appIcons).where(live(appIcons)).orderBy(asc(appIcons.app));
    },

    /**
     * Deletes every icon, with all screen time (Settings). The tombstones keep no app and no
     * picture, like deleted screen time (screen-time-forget.ts).
     */
    async deleteAll(tx: Tx): Promise<number> {
      const rows = await tx.select({ id: appIcons.id }).from(appIcons).where(live(appIcons));
      const ids = rows.map((row) => row.id);
      for (const run of chunks(ids, MAX_BOUND)) {
        await softDeleteSynced(tx, deps, appIcons, run);
        await tx
          .update(appIcons)
          .set({ app: '', png: '', contentHash: '' })
          .where(inArray(appIcons.id, run));
      }
      return ids.length;
    },
  };
}
