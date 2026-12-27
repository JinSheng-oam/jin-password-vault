// src/prism/bridge.tsx
// 将 App 现有的双主题偏好桥接到 Prism 主题：
// - 明暗跟随 resolved theme
// - liquid-glass → tinted；material-expressive → soft（动态配色时 vivid）
// - 种子色取当前主题主色

import React, { useMemo } from 'react';
import { useTheme as useAppTheme } from '../ui/theme';
import type { ColorStyle } from './color';
import { PrismThemeProvider } from './theme';

export function resolvePrismStyle(options: {
  visualTheme: string;
  dynamicColor: boolean;
}): ColorStyle {
  if (options.visualTheme === 'liquid-glass') {
    return 'tinted';
  }
  return options.dynamicColor ? 'vivid' : 'soft';
}

export function PrismAppTheme({ children }: { children: React.ReactNode }) {
  const { currentTheme, isDark, preferences } = useAppTheme();
  const style = useMemo(
    () =>
      resolvePrismStyle({
        visualTheme: preferences.visualTheme,
        dynamicColor: preferences.dynamicColor,
      }),
    [preferences.visualTheme, preferences.dynamicColor],
  );
  const seedColor = currentTheme.colors.primary;
  const reduceMotion = !currentTheme.motion.springEnabled;

  return (
    <PrismThemeProvider
      seedColor={seedColor}
      style={style}
      brightness={isDark ? 'dark' : 'light'}
      reduceMotion={reduceMotion}
    >
      {children}
    </PrismThemeProvider>
  );
}
