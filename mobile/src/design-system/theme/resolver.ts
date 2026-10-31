// src/design-system/theme/resolver.ts
// 双主题与明暗/动效解析逻辑

import type {
  AppTheme,
  ColorMode,
  SemanticColors,
  ThemePreferencesV2,
} from './types';
import { materialLight, materialDark, glassLight, glassDark } from './presets';

export function resolveDark(
  colorMode: ColorMode,
  systemScheme: 'light' | 'dark' | null | undefined,
): boolean {
  if (colorMode === 'dark') return true;
  if (colorMode === 'light') return false;
  return systemScheme === 'dark';
}

export function resolveTheme(
  prefs: ThemePreferencesV2,
  systemScheme: 'light' | 'dark' | null | undefined,
  dynamicPalette: Partial<SemanticColors> | null,
  enhancedAllowed = false,
  systemReduceMotion = false,
): AppTheme {
  const dark = resolveDark(prefs.colorMode, systemScheme);
  const isGlass = prefs.visualTheme === 'liquid-glass';

  // 基础色板选择
  const baseColors = isGlass
    ? dark
      ? glassDark
      : glassLight
    : dark
    ? materialDark
    : materialLight;

  // Material 动态配色融合：仅在 Material 风格且开启动态配色时应用
  let colors = baseColors;
  if (!isGlass && prefs.dynamicColor && dynamicPalette) {
    colors = {
      ...baseColors,
      ...dynamicPalette,
      // 保持向后兼容别名与核心角色的强一致性
      primary: dynamicPalette.primary || baseColors.primary,
      primaryContainer: dynamicPalette.primaryContainer || baseColors.primaryContainer,
      surface: dynamicPalette.surface || baseColors.surface,
      card: dynamicPalette.surface || baseColors.card,
    };
  }

  // 动效与无障碍计算
  const motionDisabled = prefs.reduceMotion || systemReduceMotion;
  const useEnhancedGlass =
    isGlass &&
    enhancedAllowed &&
    prefs.glassQuality === 'enhanced' &&
    !prefs.reduceTransparency &&
    !motionDisabled;

  return {
    id: prefs.visualTheme,
    dark,
    colors,
    shape: isGlass
      ? { row: 22, search: 999, chip: 999, sheet: 28 }
      : { row: 18, search: 24, chip: 999, sheet: 28 },
    motion: {
      pressMs: motionDisabled ? 0 : 140,
      switchMs: motionDisabled ? 0 : 240,
      springEnabled: !motionDisabled,
    },
    renderMode: !isGlass
      ? 'material'
      : useEnhancedGlass
      ? 'glass-enhanced'
      : 'glass-static',
  };
}
