import {
  type ColorScheme,
  DEFAULT_THEME,
  type Density,
  fontFor,
  type Palette,
  paletteFor,
  THEMES,
  type Theme,
} from '@avchetan/shared';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { vars } from 'nativewind';
import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useColorScheme, View } from 'react-native';
import { type FontRole, familyFor, navigationFonts } from './fonts';
import { paletteVariables } from './palette-variables';
import { shapeVariables, spacingVariables } from './shape';

/**
 * The theme this phone shows (docs/product/new-look.md §5, ADR-0040): its colours as NativeWind
 * variables for the classes, and the palette, light or dark and fonts for code that needs values.
 */

export type { Palette };

type Shown = { theme: Theme; scheme: ColorScheme; palette: Palette; density: Density };

/** Android's light or dark, for the screens before the database is open. */
export function useSystemScheme(): ColorScheme {
  return useColorScheme() === 'dark' ? 'dark' : 'light';
}

const ShownTheme = createContext<Shown | null>(null);

function useShown(): Shown {
  const shown = useContext(ShownTheme);
  const system = useSystemScheme();
  const fallback = useMemo(() => {
    const theme = THEMES[DEFAULT_THEME];
    return {
      theme,
      scheme: system,
      palette: paletteFor(theme, system),
      density: 'comfortable' as const,
    };
  }, [system]);
  return shown ?? fallback;
}

export function usePalette(): Palette {
  return useShown().palette;
}

/** Light or dark as the app shows it: the mode picked in Appearance, or Android's. */
export function useScheme(): ColorScheme {
  return useShown().scheme;
}

export function useTheme(): Theme {
  return useShown().theme;
}

/** Compact or Comfortable, this phone only (docs/product/new-look.md §6). */
export function useDensity(): Density {
  return useShown().density;
}

/** The font family for a role in the theme shown; undefined for Android's own font. */
export function useFontFamily(role: FontRole): string | undefined {
  const theme = useShown().theme;
  return familyFor(fontFor(theme.fonts[role], 'phone'));
}

/** Sets the colours for NativeWind classes, React Navigation's headers and tabs, and the status bar. */
export function AppTheme(props: {
  theme: Theme;
  scheme: ColorScheme;
  /** The theme's colours with your own in them; the theme's own when left out. */
  palette?: Palette;
  /** Comfortable when left out. */
  density?: Density;
  children: ReactNode;
}) {
  const { theme, scheme } = props;
  const density = props.density ?? 'comfortable';
  const shown = useMemo(
    () => ({ theme, scheme, palette: props.palette ?? paletteFor(theme, scheme), density }),
    [theme, scheme, props.palette, density],
  );
  const { palette } = shown;
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navigation = {
    ...base,
    fonts: navigationFonts(theme, base.fonts),
    colors: {
      ...base.colors,
      primary: palette.accent,
      background: palette.surface,
      card: palette.surfaceRaised,
      text: palette.ink,
      border: palette.line,
    },
  };
  const style = useMemo(
    () =>
      vars({
        ...paletteVariables(palette),
        ...shapeVariables(theme),
        ...spacingVariables(density),
      }),
    [palette, theme, density],
  );

  return (
    <ShownTheme.Provider value={shown}>
      <View className="flex-1" style={style}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <ThemeProvider value={navigation}>{props.children}</ThemeProvider>
      </View>
    </ShownTheme.Provider>
  );
}

/** Classic in Android's light or dark: before the database is open, and if it can't be. */
export function DefaultAppTheme({ children }: { children: ReactNode }) {
  const scheme = useSystemScheme();
  return (
    <AppTheme theme={THEMES[DEFAULT_THEME]} scheme={scheme}>
      {children}
    </AppTheme>
  );
}
