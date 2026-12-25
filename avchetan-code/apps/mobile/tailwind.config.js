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

// Padding, margins and gaps are variables too, so Compact (src/theme/shape.ts, spacingVariables)
// can tighten them; widths and heights keep Tailwind's own steps. The bigger steps (pb-24 keeps
// room for the capture button) stay fixed.
const SPACED = ['0.5', '1', '1.5', '2', '2.5', '3', '4', '5', '6', '8'];
const spaced = Object.fromEntries(
  SPACED.map((step) => [step, `var(--space-${step.replace('.', '_')})`]),
);

module.exports = {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  // `rounded-lg` is every button's, field's and chip's corner: the theme's control corner.
  theme: {
    extend: {
      colors,
      borderRadius: { lg: 'var(--radius-control)' },
      padding: spaced,
      margin: spaced,
      gap: spaced,
    },
  },
};
