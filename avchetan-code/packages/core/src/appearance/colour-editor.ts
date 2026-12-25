import {
  type ColorScheme,
  hardToRead,
  isEmptyPalette,
  makeDarkFromLight,
  type OwnColourRole,
  type OwnColours,
  type OwnPalette,
  ownPaletteFor,
  type Palette,
  paletteFor,
  type Readability,
  type Theme,
} from '@avchetan/shared';
import { type Colours, shownColours, shownPalette, withThemeColours } from './colours';

/**
 * What Appearance → Colours shows and does on both apps (docs/product/new-look.md §6), for the
 * shown theme and the light or dark colours being changed. Each change gives the whole new set
 * of colours, for the app to save (synced, or this device's own when it keeps them).
 */
export type ColourEditor = {
  /** The theme's own colours, light or dark: the first swatch, and what your colours replace. */
  base: Palette;
  /** The colours you set for this theme and light or dark. */
  yours: OwnPalette | undefined;
  /** True when this device keeps its own colours. */
  ownHere: boolean;
  /** The hard-to-read warnings to show under one colour, each warning under one colour only. */
  problemsFor(role: OwnColourRole): string[];
  /** A chart colour you set, or undefined while the theme's shows. */
  chartColour(index: number): string | undefined;
  setColour(role: OwnColourRole, colour: string | null): OwnColours;
  setChartColour(index: number, colour: string | null): OwnColours;
  /** Undefined when there are no light colours of yours to start from. */
  makeDarkFromLight(): OwnColours | undefined;
  /** *Reset to default*: the theme's own colours again, light and dark. */
  reset(): OwnColours;
  /** Whether this theme has any colours of yours (for **Reset to default**). */
  changed: boolean;
};

/** Your palette with some colours changed, or undefined when nothing of yours is left. */
function merged(yours: OwnPalette | undefined, next: OwnPalette): OwnPalette | undefined {
  const palette = Object.fromEntries(
    Object.entries({ ...yours, ...next }).filter(([, value]) => value !== undefined),
  ) as OwnPalette;
  return isEmptyPalette(palette) ? undefined : palette;
}

/** Each warning once: under a colour of the pair that you set, else under its first. */
function warnedUnder(problem: Readability, yours: OwnPalette | undefined) {
  return problem.roles.find((role) => role !== 'chart' && yours?.[role]) ?? problem.roles[0];
}

export function colourEditor(input: {
  theme: Theme;
  scheme: ColorScheme;
  colours: Colours;
  /** The system's accent as the app read it, for the warnings while this device follows it. */
  systemAccent?: string | null | undefined;
}): ColourEditor {
  const { theme, scheme, colours } = input;
  const dark = scheme === 'dark';
  const own = shownColours(colours);
  const base = paletteFor(theme, scheme);
  const yours = ownPaletteFor(own, theme.id, dark);
  const problems = hardToRead(shownPalette(theme, scheme, colours, input.systemAccent));
  const withPalette = (palette: OwnPalette | undefined) =>
    withThemeColours(own, theme.id, dark, palette);
  const lightYours = ownPaletteFor(own, theme.id, false);

  return {
    base,
    yours,
    ownHere: colours.ownColours !== null,
    changed: own[theme.id] !== undefined,
    problemsFor: (role) =>
      problems.filter((p) => warnedUnder(p, yours) === role).map((p) => p.message),
    chartColour: (index) => {
      const colour = yours?.chart?.[index];
      return colour === base.chart[index] ? undefined : colour;
    },
    setColour: (role, colour) =>
      withPalette(merged({ ...yours, [role]: undefined }, colour ? { [role]: colour } : {})),
    setChartColour: (index, colour) => {
      const chart = [...(yours?.chart ?? base.chart)] as [string, string, string];
      chart[index] = colour ?? (base.chart[index] as string);
      const same = chart.every((c, i) => c === base.chart[i]);
      return withPalette(merged({ ...yours, chart: undefined }, same ? {} : { chart }));
    },
    makeDarkFromLight: () =>
      isEmptyPalette(lightYours)
        ? undefined
        : withThemeColours(own, theme.id, true, makeDarkFromLight(lightYours ?? {}, theme.dark)),
    reset: () =>
      withThemeColours(
        withThemeColours(own, theme.id, false, undefined),
        theme.id,
        true,
        undefined,
      ),
  };
}
