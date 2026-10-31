// src/design-system/theme/types.ts
// PasswordVault UI 2.0 第二阶段 - 双主题引擎类型规范

export type VisualThemeId = 'material-expressive' | 'liquid-glass';
export type ColorMode = 'system' | 'light' | 'dark';
export type GlassQuality = 'eco' | 'balanced' | 'enhanced';

export interface ThemePreferencesV2 {
  schemaVersion: 2;
  visualTheme: VisualThemeId;
  colorMode: ColorMode;
  dynamicColor: boolean;            // 只在 Material 主题中应用
  glassQuality: GlassQuality;       // 用户偏好效果级别
  reduceTransparency: boolean;     // 应用内显式减少透明度偏好
  reduceMotion: boolean;           // 应用内减少动效偏好 (与系统无动画取 OR)
}

export interface SemanticColors {
  // M3 & Glass 标准核心角色
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceVariant: string;
  onSurface: string;
  onSurfaceVariant: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  outline: string;
  success: string;
  warning: string;
  error: string;
  glassTint: string;
  glassStroke: string;
  criticalContent: string;

  // 向后兼容第一阶段 UI 语义别名
  card: string;
  elevated: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  accentSurface: string;
  accentBorder: string;
  danger: string;
  dangerSurface: string;
  dangerBorder: string;
  warningSurface: string;
  warningBorder: string;
  soft: string;
  favorite: string;
  favoriteBorder: string;
  scrim: string;
  info: string;
}

export interface AppTheme {
  id: VisualThemeId;
  dark: boolean;
  colors: SemanticColors;
  shape: { row: number; search: number; chip: number; sheet: number };
  motion: { pressMs: number; switchMs: number; springEnabled: boolean };
  renderMode: 'material' | 'glass-static' | 'glass-enhanced';
}

export const DEFAULT_THEME_PREFS: ThemePreferencesV2 = {
  schemaVersion: 2,
  visualTheme: 'material-expressive',
  colorMode: 'system',
  dynamicColor: true,
  glassQuality: 'balanced',
  reduceTransparency: false,
  reduceMotion: false,
};
