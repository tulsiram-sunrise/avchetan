import { derivedId, slugify, ValidationError } from '@avchetan/shared';
import { and, asc, desc, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import type { CategoryOrigin } from '../../schema/enums';
import { categories } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import { type DataScope, shareableCategory } from '../privacy';
import {
  getById,
  insertSynced,
  live,
  type RepoDeps,
  type Row,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from '../synced';

export type Category = Row<typeof categories>;

/** 2000-01-01T00:00:00.000Z: older than any real edit, which therefore always wins. */
const SEEDED_AT_MS = Date.UTC(2000, 0, 1);

/** Default categories created on every device with the same derived IDs (ADR-0015). */
export const SEED_CATEGORIES = [
  {
    slug: 'workout',
    name: 'Workout',
    description: 'Exercise and training: gym, running, sports, yoga, walks',
  },
  { slug: 'work', name: 'Work', description: 'Focused work, meetings, coding, studying' },
  { slug: 'diet', name: 'Diet', description: 'Meals, snacks, drinks and nutrition' },
  {
    slug: 'health',
    name: 'Health',
    description: 'Sleep, symptoms, pain, medication, body measurements',
  },
  {
    slug: 'reflection',
    name: 'Reflection',
    description: 'Thoughts, feelings, journaling, daily and weekly reviews',
  },
  { slug: 'other', name: 'Other', description: 'Anything that fits no other category' },
] as const;

export type SeedCategorySlug = (typeof SEED_CATEGORIES)[number]['slug'];

/** `other` is the fallback and `reflection` holds system briefs: they can't be archived or deleted. */
const REQUIRED_SEEDS: readonly SeedCategorySlug[] = ['other', 'reflection'];

/** Stable ID of a seed category (survives renames). */
export const seedCategoryId = (slug: SeedCategorySlug) => derivedId('category', slug);

const MAX_MERGE_HOPS = 10;

export function categoriesRepo(deps: RepoDeps) {
  /** Follow `merged_into_id` to the surviving category. */
  async function resolve(db: ClientDb, category: Category): Promise<Category> {
    let current = category;
    for (let hop = 0; current.mergedIntoId && hop < MAX_MERGE_HOPS; hop += 1) {
      const next = await getById(db, categories, current.mergedIntoId);
      if (!next) break;
      current = next;
    }
    return current;
  }

  async function findBySlug(db: ClientDb, slug: string): Promise<Category | undefined> {
    const found = await db
      .select()
      .from(categories)
      .where(and(live(categories), eq(categories.slug, slug)))
      .orderBy(asc(categories.createdAt))
      .get();
    return found ? resolve(db, found) : undefined;
  }

  return {
    findBySlug,

    getById: (db: ClientDb, id: string) => getById(db, categories, id),

    /** Active (not archived, not merged) categories, oldest first. */
    listActive(db: ClientDb, scope: DataScope = { includePrivate: true }): Promise<Category[]> {
      return db
        .select()
        .from(categories)
        .where(
          and(
            live(categories),
            isNull(categories.archivedAt),
            isNull(categories.mergedIntoId),
            scope.includePrivate ? undefined : shareableCategory(db),
          ),
        )
        .orderBy(asc(categories.createdAt));
    },

    /** What was archived, last archived first, so it can be restored. A merged one stays merged. */
    listArchived(db: ClientDb): Promise<Category[]> {
      return db
        .select()
        .from(categories)
        .where(
          and(live(categories), isNotNull(categories.archivedAt), isNull(categories.mergedIntoId)),
        )
        .orderBy(desc(categories.archivedAt), asc(categories.name));
    },

    /** Slugs of merged categories with where they now point, so old names keep resolving. */
    async listMergedAliases(db: ClientDb): Promise<{ slug: string; id: string }[]> {
      const merged = await db
        .select()
        .from(categories)
        .where(and(live(categories), isNotNull(categories.mergedIntoId)));
      return Promise.all(
        merged.map(async (category) => ({
          slug: category.slug,
          id: (await resolve(db, category)).id,
        })),
      );
    },

    /**
     * Idempotent; never overwrites a seed the user renamed. Seeds are dated long ago, one
     * millisecond apart to keep their order: a device set up later would otherwise sync its
     * fresh copy over a rename made elsewhere, because the newer row wins.
     */
    async ensureSeeds(tx: Tx): Promise<void> {
      for (const [index, seed] of SEED_CATEGORIES.entries()) {
        const id = seedCategoryId(seed.slug);
        if (await getById(tx, categories, id)) continue;
        const seededAt = new Date(SEEDED_AT_MS + index).toISOString();
        await insertSynced(
          tx,
          deps,
          categories,
          {
            id,
            name: seed.name,
            slug: seed.slug,
            description: seed.description,
            origin: 'seed',
          },
          seededAt,
        );
      }
    },

    /**
     * Returns the existing category with the same slug, or creates one. New IDs derive
     * from the slug so the same category created offline on two devices converges. An archived
     * one is restored when the user adds its name again; the AI never restores one.
     */
    async create(
      tx: Tx,
      input: {
        name: string;
        description?: string | null;
        origin: Exclude<CategoryOrigin, 'seed'>;
        needsReview?: boolean;
      },
    ): Promise<Category> {
      const name = input.name.trim();
      const slug = slugify(name);
      if (!slug) throw new ValidationError('invalid_name', 'Category name is empty');

      const existing = await findBySlug(tx, slug);
      if (existing?.archivedAt && !existing.mergedIntoId && input.origin === 'user') {
        return updateSynced(tx, deps, categories, existing.id, { archivedAt: null });
      }
      if (existing) return existing;

      const values = {
        name,
        slug,
        description: input.description ?? null,
        origin: input.origin,
        needsReview: input.needsReview ?? false,
        archivedAt: null,
        mergedIntoId: null,
      };
      const id = derivedId('category', slug);
      const holder = await getById(tx, categories, id);
      if (!holder || holder.deletedAt) {
        return upsertSynced(tx, deps, categories, { id, ...values });
      }
      // The derived ID belongs to a category that was renamed away from this slug.
      return insertSynced(tx, deps, categories, values);
    },

    async rename(tx: Tx, id: string, newName: string): Promise<Category> {
      const name = newName.trim();
      const slug = slugify(name);
      if (!slug) throw new ValidationError('invalid_name', 'Category name is empty');
      const clash = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(live(categories), eq(categories.slug, slug), ne(categories.id, id)))
        .get();
      if (clash) {
        throw new ValidationError('duplicate_name', 'A category with this name already exists');
      }
      return updateSynced(tx, deps, categories, id, { name, slug });
    },

    /** Every category with where it now points, so rows on a merged one show the survivor. */
    async listResolved(db: ClientDb): Promise<{ id: string; resolved: Category }[]> {
      const rows = await db.select().from(categories).where(live(categories));
      return Promise.all(
        rows.map(async (row) => ({ id: row.id, resolved: await resolve(db, row) })),
      );
    },

    /** Rows keep pointing at the merged category and readers follow `merged_into_id`. */
    async merge(tx: Tx, id: string, intoId: string): Promise<Category> {
      if (REQUIRED_SEEDS.some((slug) => seedCategoryId(slug) === id)) {
        throw new ValidationError('category_required', 'This category is required');
      }
      const target = await getById(tx, categories, intoId);
      if (!target || target.deletedAt) {
        throw new ValidationError('invalid_merge', 'That category no longer exists');
      }
      const survivor = await resolve(tx, target);
      if (survivor.id === id) {
        throw new ValidationError('invalid_merge', 'A category can’t be merged into itself');
      }
      return updateSynced(tx, deps, categories, id, {
        mergedIntoId: survivor.id,
        needsReview: false,
      });
    },

    /**
     * A colour set on the Categories page (`#rrggbb`, docs/product/new-look.md §6), or null
     * for the built-in one again. Used in light and dark alike.
     */
    async setColor(tx: Tx, id: string, color: string | null): Promise<Category> {
      if (color !== null && !/^#[0-9a-f]{6}$/i.test(color)) {
        throw new ValidationError('invalid_input', 'A category colour is a #rrggbb code');
      }
      return updateSynced(tx, deps, categories, id, { color: color?.toLowerCase() ?? null });
    },

    async markReviewed(tx: Tx, id: string): Promise<Category> {
      return updateSynced(tx, deps, categories, id, { needsReview: false });
    },

    async archive(tx: Tx, id: string): Promise<Category> {
      if (REQUIRED_SEEDS.some((slug) => seedCategoryId(slug) === id)) {
        throw new ValidationError('category_required', 'This category is required');
      }
      return updateSynced(tx, deps, categories, id, { archivedAt: deps.clock.now() });
    },

    restore: (tx: Tx, id: string) => updateSynced(tx, deps, categories, id, { archivedAt: null }),

    async softDelete(tx: Tx, id: string): Promise<void> {
      const category = await getById(tx, categories, id);
      if (category?.origin === 'seed') {
        throw new ValidationError('category_required', 'Default categories can only be archived');
      }
      await softDeleteSynced(tx, deps, categories, [id]);
    },
  };
}
