// Pesara in the app: a calm, modern money app. Brand emerald and saffron stay; surfaces are cool and
// light, cards float without borders, controls are soft pills. Bricolage Grotesque gives titles and
// amounts their character; the system sans does the reading.
export const colors = {
  green: '#0C3D38',
  greenDeep: '#072B27',
  greenSoft: '#E3F0EA', // mint tint for icon tiles and selected states
  yellow: '#FFB530',
  yellowSoft: '#FFF1D4',
  brass: '#B08D57',
  ink: '#0B1714',
  muted: '#66756F',
  paper: '#F2F5F3', // cool, slightly green-grey canvas
  card: '#FFFFFF',
  fill: '#EDF1EF', // filled inputs and quiet buttons
  line: '#E3E9E6',
  danger: '#B3261E',
  dangerSoft: '#FCE8E6',
  good: '#1E7A4C',
} as const;

export const fonts = {
  display: 'BricolageGrotesque_700Bold',
  displayMedium: 'BricolageGrotesque_600SemiBold',
  // Older names kept so every screen picks up the new type without edits.
  serif: 'BricolageGrotesque_700Bold',
  serifMedium: 'BricolageGrotesque_600SemiBold',
  serifItalic: 'BricolageGrotesque_600SemiBold',
} as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 20, xl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 22, xl: 28, pill: 999 } as const;

export const shadow = {
  shadowColor: '#0B2A24',
  shadowOpacity: 0.07,
  shadowRadius: 22,
  shadowOffset: { width: 0, height: 8 },
  elevation: 2,
} as const;
