// Colours are variables so one class works in every theme, light and dark; src/theme/theme.tsx
// sets them from the theme shown (packages/shared/src/appearance, paletteVariables).
const ROLES = [
  'surface',
  'surfaceRaised',
  'surfaceSubtle',
  'ink',
  'inkMuted',
  'line',
  'accent',
  'ok',
  'warn',
  'danger',
  'accentSoft',
  'onAccent',
  'onDanger',
  'chart1',
  'chart2',
  'chart3',
  'tile1',
  'tile2',
  'tile3',
  'tile4',
];
const colors = Object.fromEntries(ROLES.map((name) => [name, `var(--${name})`]));

module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  // `rounded-lg` is every button's, field's and chip's corner: the theme's control corner.
  theme: { extend: { colors, borderRadius: { lg: 'var(--radius-control)' } } },
};
