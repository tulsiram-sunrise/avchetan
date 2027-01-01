import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MENU, type MenuItem } from './menu';

const root = fileURLToPath(new URL('../../', import.meta.url));
const items = MENU.flatMap((group) => group.items);
const PARTS = join(root, 'src', 'ui');

/** Screens opened from another settings page, not from More. */
const INSIDE: Record<string, string> = { pair: 'sync' };

function pageFile(item: MenuItem): string | null {
  if (!('href' in item)) return null;
  const path = join(root, 'app', `${String(item.href)}.tsx`);
  return existsSync(path) ? path : null;
}

/** A page's code and that of the src/ui parts it is made of. */
function pageCode(path: string, seen = new Set<string>()): string {
  if (seen.has(path)) return '';
  seen.add(path);
  const code = readFileSync(path, 'utf8');
  const parts = [...code.matchAll(/from '(\.[^']+)'/g)]
    .map(([, name]) => `${resolve(dirname(path), name ?? '')}.tsx`)
    .filter((file) => file.startsWith(PARTS) && existsSync(file));
  return [code, ...parts.map((file) => pageCode(file, seen))].join('\n');
}

/** Whether the page shows the name as a title or a label, not just inside a sentence. */
function shows(code: string, name: string): boolean {
  const text = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  return new RegExp(`[>'"\`]\\s*${text}\\s*[<'"\`(]`).test(code);
}

describe('the More tab’s list', () => {
  it('has every screen under app/settings/', () => {
    const screens = readdirSync(join(root, 'app', 'settings')).map((file) =>
      file.replace('.tsx', ''),
    );
    const listed = new Set(items.map((item) => item.id));
    const missing = screens.filter((name) => !listed.has(`settings:${INSIDE[name] ?? name}`));
    expect(missing).toEqual([]);
  });

  it('opens a page that is there', () => {
    const tabs = new Set(['/tasks', '/people', '/ask']);
    const dead = items.filter(
      (item) => 'href' in item && !tabs.has(String(item.href)) && !pageFile(item),
    );
    expect(dead.map((item) => item.id)).toEqual([]);
  });

  it.each(
    items.flatMap((item) => item.settings.map(({ name }) => [item.title, name, item] as const)),
  )('%s shows the setting "%s"', (_title, name, item) => {
    const path = pageFile(item);
    expect(path && shows(pageCode(path), name)).toBe(true);
  });

  it('names every switch and section title of the settings pages', () => {
    // The setup check's sections are its results, not settings.
    const pages = items.filter((item) => item.id !== 'settings:check');
    const missing = pages.flatMap((item) => {
      const path = pageFile(item);
      if (!path || !item.id.startsWith('settings:')) return [];
      const titles = pageCode(path).matchAll(
        /<(?:Switch\s+accessibilityLabel|DeviceSwitch\s+label|SectionTitle\s+title)="([^"]+)"/g,
      );
      const listed = new Set(item.settings.map(({ name }) => name));
      return [...titles].flatMap(([, name = '']) =>
        listed.has(name) ? [] : [`${item.id}: ${name}`],
      );
    });
    expect(missing).toEqual([]);
  });
});
