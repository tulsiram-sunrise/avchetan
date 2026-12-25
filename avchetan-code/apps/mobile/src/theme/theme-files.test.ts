import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { LAYOUT_IDS, paletteFor, THEME_IDS, THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { BUNDLED_FAMILIES } from './fonts';
import { paletteVariables } from './palette-variables';
import { SPACED_STEPS, spacingVariables } from './shape';

const root = new URL('../../', import.meta.url);
const path = (relative: string) => new URL(relative, root);

type FontObject = { fontFamily: string; fontDefinitions: { path: string; weight: number }[] };
const appJson = JSON.parse(readFileSync(path('app.json'), 'utf8')) as {
  expo: { plugins: (string | [string, { android: { fonts: FontObject[] } }])[] };
};
const fontPlugin = appJson.expo.plugins.find(
  (plugin): plugin is [string, { android: { fonts: FontObject[] } }] =>
    Array.isArray(plugin) && plugin[0] === 'expo-font',
);

describe('the bundled fonts', () => {
  it('are the families fonts.ts names, each in a regular and a semibold file that exists', () => {
    const fonts = fontPlugin?.[1].android.fonts ?? [];
    expect(fonts.map((font) => font.fontFamily).sort()).toEqual([...BUNDLED_FAMILIES].sort());
    for (const font of fonts) {
      expect(font.fontDefinitions.map((face) => face.weight)).toEqual([400, 600]);
      for (const face of font.fontDefinitions)
        expect(existsSync(path(face.path)), face.path).toBe(true);
    }
  });
});

describe('the colour classes', () => {
  const require = createRequire(import.meta.url);
  const config = require('../../tailwind.config.js') as {
    theme: { extend: { colors: Record<string, string> } };
  };
  it.each(THEME_IDS)('get a value from every %s palette, light and dark', (id) => {
    for (const scheme of ['light', 'dark'] as const) {
      const variables = paletteVariables(paletteFor(THEMES[id], scheme));
      for (const name of Object.keys(config.theme.extend.colors)) {
        expect(variables[`--${name}`], `${id} ${scheme} ${name}`).toBeDefined();
      }
    }
  });
  it('name every colour of the palette', () => {
    const variables = paletteVariables(paletteFor(THEMES.classic, 'light'));
    for (const name of Object.keys(variables)) {
      if (name === '--shadow') continue;
      expect(config.theme.extend.colors, name).toHaveProperty(name.slice(2));
    }
  });
});

/** Every .tsx file of the app's screens and parts. */
function screenFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (full.endsWith('.tsx')) files.push(full);
    }
  };
  walk(path('app').pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  walk(path('src').pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  return files;
}

describe('text in the theme fonts', () => {
  it('comes from src/ui/text: no screen takes Text or TextInput from react-native', () => {
    const offenders = screenFiles().filter((file) => {
      if (file.replaceAll('\\', '/').endsWith('src/ui/text.tsx')) return false;
      const imports = readFileSync(file, 'utf8').match(/import \{([^}]*)\} from 'react-native';/);
      const names = imports?.[1]?.split(',').map((name) => name.trim()) ?? [];
      return names.includes('Text') || names.includes('TextInput');
    });
    expect(offenders).toEqual([]);
  });
});

describe('layouts', () => {
  it('are all six themes’ own on the phone', () => {
    for (const id of THEME_IDS) expect(LAYOUT_IDS).toContain(THEMES[id].layout.phone);
  });
});

describe('the spacing classes', () => {
  const require = createRequire(import.meta.url);
  const config = require('../../tailwind.config.js') as {
    theme: { extend: { padding: Record<string, string>; gap: Record<string, string> } };
  };
  const css = readFileSync(path('global.css'), 'utf8');

  it('are the steps Compact tightens, each a variable AppTheme sets', () => {
    expect(
      Object.keys(config.theme.extend.padding)
        .map(Number)
        .sort((a, b) => a - b),
    ).toEqual([...SPACED_STEPS]);
    const variables = spacingVariables('compact');
    for (const value of Object.values(config.theme.extend.gap)) {
      expect(variables, value).toHaveProperty(value.slice(4, -1));
    }
  });

  it("start as Tailwind's own steps in global.css, the same as Comfortable", () => {
    for (const [name, value] of Object.entries(spacingVariables('comfortable'))) {
      expect(css, name).toContain(`${name}: ${value}px;`);
    }
  });

  it('are tighter in Compact', () => {
    const comfortable = spacingVariables('comfortable');
    for (const [name, value] of Object.entries(spacingVariables('compact'))) {
      expect(value, name).toBeLessThan(comfortable[name] ?? 0);
    }
  });
});
