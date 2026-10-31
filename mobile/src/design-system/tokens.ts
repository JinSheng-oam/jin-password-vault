// src/design-system/tokens.ts
// PasswordVault UI 2.0 Design Tokens (方案 A: Material 3 Expressive + Surface 体系)

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 28,
  full: 999,
} as const;

export const sizing = {
  minTouchAndroid: 48,
  minTouchIOS: 44,
  search: 50,
  vaultRow: 76,
  groupRow: 68,
  avatar: 42,
  largeAvatar: 44,
} as const;

export const light = {
  background: '#F7F9FC',
  surface: '#FFFFFF',
  elevated: '#F0F4FA',
  card: '#FFFFFF',
  text: '#142A45',
  secondaryText: '#556274',
  primary: '#193450',
  primaryOn: '#FFFFFF',
  primaryContainer: '#D8E2F0',
  onPrimaryContainer: '#0F243A',
  border: '#DDE5EE',
  success: '#087F68',
  successSurface: '#E6F4F1',
  successBorder: '#A7F3D0',
  warning: '#B56F13',
  warningSurface: '#FEF3C7',
  warningBorder: '#FDE68A',
  danger: '#B42332',
  dangerSurface: '#FFF1EF',
  dangerBorder: '#FECDCA',
  soft: '#F1F5F9',
  favorite: '#EEF5FF',
  favoriteBorder: '#DCE7F9',
  scrim: '#14283F66',
  info: '#2563EB',
} as const;

export const dark = {
  background: '#0B1220',
  surface: '#121D30',
  elevated: '#1D2B40',
  card: '#16233B',
  text: '#EFF5FC',
  secondaryText: '#B7C3D3',
  primary: '#A6C8FF',
  primaryOn: '#102338',
  primaryContainer: '#223854',
  onPrimaryContainer: '#D5E4F8',
  border: '#34445B',
  success: '#65D5BA',
  successSurface: '#0E2E28',
  successBorder: '#1F5A4E',
  warning: '#F8BD72',
  warningSurface: '#2F2314',
  warningBorder: '#5C4320',
  danger: '#FF8491',
  dangerSurface: '#35161A',
  dangerBorder: '#64262E',
  soft: '#1B263B',
  favorite: '#1E2F48',
  favoriteBorder: '#2E476C',
  scrim: '#00000099',
  info: '#60A5FA',
} as const;

export type ThemeColorKey = keyof typeof light;
export type ThemePalette = {
  -readonly [K in keyof typeof light]: string;
};
export type ThemeColors = ThemePalette;
