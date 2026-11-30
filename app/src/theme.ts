// Pesara brand: emerald, saffron and porcelain, with brass for fine rules.
// Newsreader carries the voice (titles, headings, amounts); the system sans does the work.
export const colors = {
  green: '#0C3D38',
  greenDeep: '#072B27',
  greenSoft: '#E4ECE7',
  yellow: '#FFB530',
  yellowSoft: '#FFF3DA',
  brass: '#B08D57',
  ink: '#0F1F1B',
  muted: '#5E6E68',
  paper: '#F4F5F1',
  card: '#FFFFFF',
  line: '#DDE2DA',
  danger: '#B3261E',
  dangerSoft: '#FBE4E2',
  good: '#1E7A4C',
} as const;

export const fonts = {
  serif: 'Newsreader_400Regular',
  serifMedium: 'Newsreader_500Medium',
  serifItalic: 'Newsreader_400Regular_Italic',
} as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 8, md: 10, lg: 16, xl: 22 } as const;

export const shadow = {
  shadowColor: '#072B27',
  shadowOpacity: 0.06,
  shadowRadius: 24,
  shadowOffset: { width: 0, height: 10 },
  elevation: 1,
} as const;
