// Pesara in the app, direction C (bold brand): Pesara green fills the big moments, lime is the one action colour,
// amounts are big bold sans. Was: a calm, modern money app. Brand emerald and saffron stay; surfaces are cool and
// light, cards float without borders, controls are soft pills. Bricolage Grotesque gives titles and
// amounts their character; the system sans does the reading.
import { Platform } from 'react-native';

// Two palettes. On the web every colour is a CSS variable, so switching between day and night
// (see lib/appearance) recolours the whole app at once without re-rendering anything.
export const palettes = {
  light: {
    green: '#0C3D38',
    greenDeep: '#072B27',
    greenSoft: '#E3F0EA', // mint tint for icon tiles and selected states
    yellow: '#C8F169', // lime: the action colour (name kept so every screen picks it up)
    yellowSoft: '#EEF8D8',
    brass: '#5E8F1F', // was gold; now a deep lime-green for small accents
    ink: '#0B1714',
    muted: '#66756F',
    paper: '#F2F5EE', // cool off-white canvas
    card: '#FFFFFF',
    fill: '#EDF1EF', // filled inputs and quiet buttons
    line: '#E4E8E2',
    danger: '#B3261E',
    dangerSoft: '#FCE8E6',
    good: '#1E7A4C',
    warnText: '#8A5A00',
  },
  dark: {
    green: '#2A7D70', // brighter so it reads as text and still carries white button labels
    greenDeep: '#0B2420',
    greenSoft: '#16302B',
    yellow: '#C8F169',
    yellowSoft: '#2B3A16',
    brass: '#C8F169',
    ink: '#E8EFEC',
    muted: '#93A29C',
    paper: '#0D1412',
    card: '#17211E',
    fill: '#202C28',
    line: '#2A3833',
    danger: '#F28B82',
    dangerSoft: '#3B1D1B',
    good: '#5CC08A',
    warnText: '#FFCF7A',
  },
} as const;

export type ColorName = keyof typeof palettes.light;

export const colors: { readonly [K in ColorName]: string } = Platform.OS === 'web'
  ? (Object.fromEntries(Object.keys(palettes.light).map((k) => [k, `var(--c-${k})`])) as { [K in ColorName]: string })
  : palettes.light;

export const fonts = {
  // Figures (money, counts, ratios) in an editorial serif: the private-banking look of the admin.
  figure: 'BricolageGrotesque_700Bold',
  display: 'BricolageGrotesque_700Bold',
  displayMedium: 'BricolageGrotesque_600SemiBold',
  // Older names kept so every screen picks up the new type without edits.
  serif: 'BricolageGrotesque_700Bold',
  serifMedium: 'BricolageGrotesque_600SemiBold',
  serifItalic: 'BricolageGrotesque_600SemiBold',
} as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 20, xl: 32 } as const;
export const radius = { sm: 12, md: 16, lg: 22, xl: 32, pill: 999 } as const;

// A whisper of depth: cards are defined by their hairline edge, not by a heavy shadow.
export const shadow = {
  shadowColor: '#0B2A24',
  shadowOpacity: 0.04,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 4 },
  elevation: 1,
} as const;
