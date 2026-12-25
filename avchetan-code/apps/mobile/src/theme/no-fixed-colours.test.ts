import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Screens take every colour from the theme (docs/product/new-look.md §5): a fixed colour would
 * look wrong in five of the six themes or in dark. This reads the code the way a search would.
 */

const root = fileURLToPath(new URL('../../', import.meta.url));

/** The few fixed colours that are right in every theme, and why. */
const ALLOWED: Record<string, string> = {
  'src/ui/pick-sheet.tsx': "the dim behind a sheet is black in every theme, as Android's own is",
};

const TAILWIND_HUES =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';

const FIXED: { name: string; pattern: RegExp }[] = [
  { name: 'a hex colour', pattern: /['"`]#[0-9a-f]{3,8}\b/i },
  { name: 'rgb() or rgba()', pattern: /\brgba?\(/ },
  { name: 'a white or black class', pattern: /\b(?:text|bg|border|tint)-(?:white|black)\b/ },
  {
    name: "one of Tailwind's own colours",
    pattern: new RegExp(`-(?:${TAILWIND_HUES})-\\d{2,3}\\b`),
  },
  {
    name: 'a colour by name',
    pattern: /[cC]olor(?:=|: ?)\{?['"](?!transparent['"])[a-z]+['"]/,
  },
];

function screenFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return screenFiles(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

const files = [...screenFiles(join(root, 'app')), ...screenFiles(join(root, 'src'))]
  .map((full) => relative(root, full).replaceAll('\\', '/'))
  // The theme's own files turn the token set into colours.
  .filter((file) => !file.startsWith('src/theme/'));

describe('colours in screen code', () => {
  it('finds the screens to check', () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it('are only the theme tokens', () => {
    const found: string[] = [];
    for (const file of files) {
      if (ALLOWED[file]) continue;
      readFileSync(join(root, file), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const { name, pattern } of FIXED)
            if (pattern.test(line)) found.push(`${file}:${i + 1} has ${name}`);
        });
    }
    expect(found).toEqual([]);
  });

  it('allows only files that still have a fixed colour', () => {
    for (const file of Object.keys(ALLOWED)) {
      const code = readFileSync(join(root, file), 'utf8');
      expect(
        FIXED.some(({ pattern }) => pattern.test(code)),
        file,
      ).toBe(true);
    }
  });
});
