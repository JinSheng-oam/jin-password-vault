// src/prism/theme.tsx
// Prism 主题上下文：组合种子色色板、圆角、间距、字体与动效令牌。

import React, { createContext, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import {
  seededColorScheme,
  type Brightness,
  type ColorStyle,
  type PrismColorScheme,
} from './color';

export type { Brightness, ColorStyle, PrismColorScheme };

export const prismRadii = {
  xs: 8,
  sm: 12,
  md: 14,
  lg: 20,
  xl: 24,
  sheet: 28,
  full: 999,
} as const;

export const prismSpacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const prismTypography = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700' },
  largeTitle: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  callout: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  subhead: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
} as const;

export type PrismTypographyVariant = keyof typeof prismTypography;

export interface PrismMotion {
  fast: number;
  normal: number;
  slow: number;
  reduceMotion: boolean;
}

export interface PrismThemeValue {
  scheme: PrismColorScheme;
  seedColor: string;
  style: ColorStyle;
  dark: boolean;
  radii: typeof prismRadii;
  spacing: typeof prismSpacing;
  typography: typeof prismTypography;
  motion: PrismMotion;
}

export const DEFAULT_SEED_COLOR = '#193450';
export const DEFAULT_COLOR_STYLE: ColorStyle = 'soft';

export interface CreatePrismThemeOptions {
  seedColor?: string;
  style?: ColorStyle;
  brightness?: Brightness;
  reduceMotion?: boolean;
}

export function createPrismTheme(
  options: CreatePrismThemeOptions = {},
): PrismThemeValue {
  const seedColor = options.seedColor ?? DEFAULT_SEED_COLOR;
  const style = options.style ?? DEFAULT_COLOR_STYLE;
  const brightness = options.brightness ?? 'light';
  const reduceMotion = options.reduceMotion ?? false;
  return {
    scheme: seededColorScheme({ seedColor, style, brightness }),
    seedColor,
    style,
    dark: brightness === 'dark',
    radii: prismRadii,
    spacing: prismSpacing,
    typography: prismTypography,
    motion: {
      fast: reduceMotion ? 0 : 140,
      normal: reduceMotion ? 0 : 220,
      slow: reduceMotion ? 0 : 320,
      reduceMotion,
    },
  };
}

const defaultTheme = createPrismTheme();

const PrismThemeContext = createContext<PrismThemeValue>(defaultTheme);

export interface PrismThemeProviderProps extends CreatePrismThemeOptions {
  /** 未显式指定 brightness 时跟随系统明暗。 */
  children: React.ReactNode;
}

export function PrismThemeProvider({
  seedColor = DEFAULT_SEED_COLOR,
  style = DEFAULT_COLOR_STYLE,
  brightness,
  reduceMotion = false,
  children,
}: PrismThemeProviderProps) {
  const systemScheme = useColorScheme();
  const resolvedBrightness: Brightness =
    brightness ?? (systemScheme === 'dark' ? 'dark' : 'light');
  const value = useMemo(
    () =>
      createPrismTheme({
        seedColor,
        style,
        brightness: resolvedBrightness,
        reduceMotion,
      }),
    [seedColor, style, resolvedBrightness, reduceMotion],
  );
  return (
    <PrismThemeContext.Provider value={value}>
      {children}
    </PrismThemeContext.Provider>
  );
}

export function usePrismTheme(): PrismThemeValue {
  return useContext(PrismThemeContext);
}
