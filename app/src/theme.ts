// Pesara brand: deep green, warm yellow, cream.
export const colors = {
  green: '#0C3D38',
  greenDeep: '#082A26',
  greenSoft: '#E3EEEA',
  yellow: '#FFB530',
  yellowSoft: '#FFF2D6',
  ink: '#10201A',
  muted: '#66766F',
  paper: '#F8F5EA',
  card: '#FFFFFF',
  line: '#E6E3D8',
  danger: '#B3261E',
  dangerSoft: '#FBE4E2',
  good: '#1E7A4C',
} as const;

export const space = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { sm: 10, md: 14, lg: 22, xl: 28 } as const;

export const shadow = {
  shadowColor: '#0C3D38',
  shadowOpacity: 0.08,
  shadowRadius: 16,
  shadowOffset: { width: 0, height: 6 },
  elevation: 3,
} as const;
