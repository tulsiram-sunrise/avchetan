import type { Theme } from '../schema';

/**
 * Today's design, kept (R39): the colours of the PC's styles.css and the phone's tokens, except
 * six that were hard to read, fixed 2026-12-25 with the smallest change that passes (R42).
 */
export const classic: Theme = {
  id: 'classic',
  name: 'Classic',
  tagline: "Avchetan's original design.",
  fonts: { text: 'system', heading: 'system', numbers: 'system' },
  shape: { radius: 14, radiusControl: 8, padding: 16, border: true, shadow: false, iconStroke: 2 },
  pages: { today: 'list', column: 'wide', summaryRow: false },
  layout: { pc: 'flat-sidebar', phone: 'flat-sidebar' },
  material: 'none',
  light: {
    surface: '#f6f9fc',
    surfaceRaised: '#ffffff',
    surfaceSubtle: '#eef2f7',
    ink: '#151b24',
    inkMuted: '#5d646f',
    line: '#d4d8de',
    accent: '#1f6ac0',
    ok: '#268244',
    warn: '#996600',
    danger: '#cc3336',
    accentSoft: '#e3eefa',
    onAccent: '#ffffff',
    onDanger: '#ffffff',
    chart: ['#1f6ac0', '#6ea3e0', '#bcd4f0'],
    shadow: 'rgba(21,27,36,0.06)',
  },
  dark: {
    surface: '#171b22',
    surfaceRaised: '#22272e',
    surfaceSubtle: '#1c2128',
    ink: '#e7ebf2',
    inkMuted: '#999fa8',
    line: '#363b43',
    accent: '#5fa1f3',
    ok: '#48a064',
    warn: '#d48e00',
    danger: '#db6e70',
    accentSoft: '#1f2b3b',
    onAccent: '#0b1f38',
    onDanger: '#171b22',
    chart: ['#5fa1f3', '#3b73b8', '#24405f'],
    shadow: 'rgba(0,0,0,0.35)',
  },
};
