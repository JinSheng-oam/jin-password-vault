import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AccessibilityInfo, Appearance } from 'react-native';
import { radius, sizing, spacing } from '../design-system/tokens';
import {
  AppTheme,
  BackgroundPresetId,
  ColorMode,
  DEFAULT_LIQUID_GLASS_PARAMS,
  DEFAULT_THEME_PREFS,
  GlassQuality,
  LiquidGlassParams,
  SemanticColors,
  ThemePreferencesV2,
  VisualThemeId,
} from '../design-system/theme/types';
import { resolveDark, resolveTheme } from '../design-system/theme/resolver';
import { themePreferencesRepository } from '../design-system/theme/ThemePreferencesRepository';
import { baseAndroidCapabilities } from '../design-system/effects/capabilities';
import { materialLight } from '../design-system/theme/presets';
import { native } from '../vault';

export { radius, sizing, spacing };
export type {
  AppTheme,
  BackgroundPresetId,
  ColorMode,
  GlassQuality,
  LiquidGlassParams,
  SemanticColors,
  ThemePreferencesV2,
  VisualThemeId,
};

// 兼容别名
export type ThemeMode = ColorMode;

export interface DynamicColorPalette {
  supported: boolean;
  primary?: string;
  primaryContainer?: string;
  surface?: string;
  onPrimary?: string;
  darkPrimary?: string;
  darkPrimaryContainer?: string;
  darkSurface?: string;
  darkOnPrimary?: string;
}

export interface ThemeColorTokens {
  bg: string;
  surface: string;
  card: string;
  elevated: string;
  ink: string;
  muted: string;
  line: string;
  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;
  accent: string;
  accentSurface: string;
  accentBorder: string;
  danger: string;
  dangerSurface: string;
  dangerBorder: string;
  warning: string;
  warningSurface: string;
  warningBorder: string;
  soft: string;
  favorite: string;
  favoriteBorder: string;
  scrim: string;
  info: string;
}

export const colors: ThemeColorTokens = {
  bg: materialLight.background,
  surface: materialLight.surface,
  card: materialLight.card,
  elevated: materialLight.elevated,
  ink: materialLight.ink,
  muted: materialLight.muted,
  line: materialLight.line,
  primary: materialLight.primary,
  onPrimary: materialLight.onPrimary,
  primaryContainer: materialLight.primaryContainer,
  onPrimaryContainer: materialLight.onPrimaryContainer,
  accent: materialLight.accent,
  accentSurface: materialLight.accentSurface,
  accentBorder: materialLight.accentBorder,
  danger: materialLight.danger,
  dangerSurface: materialLight.dangerSurface,
  dangerBorder: materialLight.dangerBorder,
  warning: materialLight.warning,
  warningSurface: materialLight.warningSurface,
  warningBorder: materialLight.warningBorder,
  soft: materialLight.soft,
  favorite: materialLight.favorite,
  favoriteBorder: materialLight.favoriteBorder,
  scrim: materialLight.scrim,
  info: materialLight.info,
};

export function updateGlobalColors(resolved: SemanticColors) {
  colors.bg = resolved.background;
  colors.surface = resolved.surface;
  colors.card = resolved.card;
  colors.elevated = resolved.elevated;
  colors.ink = resolved.ink;
  colors.muted = resolved.muted;
  colors.line = resolved.line;
  colors.primary = resolved.primary;
  colors.onPrimary = resolved.onPrimary;
  colors.primaryContainer = resolved.primaryContainer;
  colors.onPrimaryContainer = resolved.onPrimaryContainer;
  colors.accent = resolved.accent;
  colors.accentSurface = resolved.accentSurface;
  colors.accentBorder = resolved.accentBorder;
  colors.danger = resolved.danger;
  colors.dangerSurface = resolved.dangerSurface;
  colors.dangerBorder = resolved.dangerBorder;
  colors.warning = resolved.warning;
  colors.warningSurface = resolved.warningSurface;
  colors.warningBorder = resolved.warningBorder;
  colors.soft = resolved.soft;
  colors.favorite = resolved.favorite;
  colors.favoriteBorder = resolved.favoriteBorder;
  colors.scrim = resolved.scrim;
  colors.info = resolved.info;
}

export function resolveThemeColors(
  mode: ColorMode,
  systemScheme: 'light' | 'dark' | null | undefined,
  dynamicPalette?: Partial<SemanticColors> | null,
  enableDynamicColor = true,
): SemanticColors {
  const prefs: ThemePreferencesV2 = {
    ...DEFAULT_THEME_PREFS,
    colorMode: mode,
    dynamicColor: enableDynamicColor,
  };
  return resolveTheme(prefs, systemScheme, dynamicPalette || null).colors;
}

export interface ThemeContextValue {
  preferences: ThemePreferencesV2;
  updatePreferences: (patch: Partial<ThemePreferencesV2>) => void;
  currentTheme: AppTheme;
  isDark: boolean;
  colors: ThemeColorTokens;
  dynamicColorsSupported: boolean;
  dynamicColorsInfo: DynamicColorPalette | null;

  // 便捷操作方法
  setVisualTheme: (theme: VisualThemeId) => void;
  setColorMode: (mode: ColorMode) => void;
  setDynamicColor: (enabled: boolean) => void;
  setGlassQuality: (quality: GlassQuality) => void;
  setReduceTransparency: (enabled: boolean) => void;
  setReduceMotion: (enabled: boolean) => void;
  setPredictiveBack: (enabled: boolean) => void;
  setBackgroundPreset: (preset: BackgroundPresetId) => void;
  setCustomBackground: (uri?: string) => void;
  setBackgroundDim: (dim: number) => void;
  setGlassParams: (patch: Partial<LiquidGlassParams>) => void;
  resetGlassParams: () => void;
  resetPreferences: () => void;

  // 向后兼容第一阶段属性
  mode: ColorMode;
  setMode: (mode: ColorMode) => void;
  useDynamicColors: boolean;
  setUseDynamicColors: (enabled: boolean) => void;
}

const fallbackTheme: AppTheme = {
  id: 'material-expressive',
  dark: false,
  colors: materialLight,
  shape: { row: 18, search: 24, chip: 999, sheet: 28 },
  motion: { pressMs: 140, switchMs: 240, springEnabled: true },
  renderMode: 'material',
};

export const ThemeContext = createContext<ThemeContextValue>({
  preferences: DEFAULT_THEME_PREFS,
  updatePreferences: () => {},
  currentTheme: fallbackTheme,
  isDark: false,
  colors,
  dynamicColorsSupported: false,
  dynamicColorsInfo: null,
  setVisualTheme: () => {},
  setColorMode: () => {},
  setDynamicColor: () => {},
  setGlassQuality: () => {},
  setReduceTransparency: () => {},
  setReduceMotion: () => {},
  setPredictiveBack: () => {},
  setBackgroundPreset: () => {},
  setCustomBackground: () => {},
  setBackgroundDim: () => {},
  setGlassParams: () => {},
  resetGlassParams: () => {},
  resetPreferences: () => {},
  mode: 'system',
  setMode: () => {},
  useDynamicColors: true,
  setUseDynamicColors: () => {},
});

export const useTheme = () => useContext(ThemeContext);
export const useAppTheme = useTheme;

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] =
    useState<ThemePreferencesV2>(DEFAULT_THEME_PREFS);
  const [systemScheme, setSystemScheme] = useState<'light' | 'dark'>(
    Appearance.getColorScheme() === 'dark' ? 'dark' : 'light',
  );
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);
  const [dynamicColors, setDynamicColors] =
    useState<DynamicColorPalette | null>(null);

  // 1. 启动异步加载偏好（不阻断首屏）
  useEffect(() => {
    themePreferencesRepository
      .load()
      .then(loaded => {
        setPreferences(loaded);
      })
      .catch(() => {});
  }, []);

  // 2. 监听系统深浅色切换
  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme === 'dark' ? 'dark' : 'light');
    });
    return () => sub?.remove?.();
  }, []);

  // 3. 监听系统无障碍减少动画设置
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .then(setSystemReduceMotion)
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setSystemReduceMotion,
    );
    return () => sub?.remove?.();
  }, []);

  // 4. 查询 Android 12+ 系统动态配色
  useEffect(() => {
    if (native && typeof native.getDynamicColors === 'function') {
      native
        .getDynamicColors()
        .then(result => {
          if (result && result.supported) {
            setDynamicColors(result);
          }
        })
        .catch(() => {});
    }
  }, []);

  // 5. 更新偏好并触发持久化队列
  const updatePreferences = useCallback(
    (patch: Partial<ThemePreferencesV2>) => {
      setPreferences(prev => {
        const next: ThemePreferencesV2 = {
          ...prev,
          ...patch,
          schemaVersion: 2,
        };
        themePreferencesRepository.save(next).catch(() => {});
        return next;
      });
    },
    [],
  );

  const resetPreferences = useCallback(() => {
    setPreferences(DEFAULT_THEME_PREFS);
    themePreferencesRepository.save(DEFAULT_THEME_PREFS).catch(() => {});
  }, []);

  const setVisualTheme = useCallback(
    (visualTheme: VisualThemeId) => updatePreferences({ visualTheme }),
    [updatePreferences],
  );
  const setColorMode = useCallback(
    (colorMode: ColorMode) => updatePreferences({ colorMode }),
    [updatePreferences],
  );
  const setDynamicColor = useCallback(
    (dynamicColor: boolean) => updatePreferences({ dynamicColor }),
    [updatePreferences],
  );
  const setGlassQuality = useCallback(
    (glassQuality: GlassQuality) => updatePreferences({ glassQuality }),
    [updatePreferences],
  );
  const setReduceTransparency = useCallback(
    (reduceTransparency: boolean) => updatePreferences({ reduceTransparency }),
    [updatePreferences],
  );
  const setReduceMotion = useCallback(
    (reduceMotion: boolean) => updatePreferences({ reduceMotion }),
    [updatePreferences],
  );
  const setPredictiveBack = useCallback(
    (predictiveBack: boolean) => updatePreferences({ predictiveBack }),
    [updatePreferences],
  );
  const setBackgroundPreset = useCallback(
    (backgroundPreset: BackgroundPresetId) =>
      updatePreferences({ backgroundPreset }),
    [updatePreferences],
  );
  const setCustomBackground = useCallback(
    (customBackgroundUri?: string) =>
      updatePreferences(
        customBackgroundUri
          ? { backgroundPreset: 'custom', customBackgroundUri }
          : { backgroundPreset: 'default', customBackgroundUri: undefined },
      ),
    [updatePreferences],
  );
  const setBackgroundDim = useCallback(
    (backgroundDim: number) =>
      updatePreferences({
        backgroundDim: Math.max(0, Math.min(0.7, backgroundDim)),
      }),
    [updatePreferences],
  );
  const setGlassParams = useCallback(
    (patch: Partial<LiquidGlassParams>) => {
      setPreferences(prev => {
        const next: ThemePreferencesV2 = {
          ...prev,
          glassParams: {
            ...(prev.glassParams ?? DEFAULT_LIQUID_GLASS_PARAMS),
            ...patch,
          },
        };
        themePreferencesRepository.save(next).catch(() => {});
        return next;
      });
    },
    [],
  );
  const resetGlassParams = useCallback(
    () => updatePreferences({ glassParams: DEFAULT_LIQUID_GLASS_PARAMS }),
    [updatePreferences],
  );

  // 6. 动态配色派生
  const activeDynamicPalette = useMemo(() => {
    if (!dynamicColors || !dynamicColors.supported) return null;
    const dark = resolveDark(preferences.colorMode, systemScheme);
    if (dark) {
      return {
        primary:
          dynamicColors.darkPrimary || dynamicColors.primary || '#A6C8FF',
        primaryContainer:
          dynamicColors.darkPrimaryContainer ||
          dynamicColors.primaryContainer ||
          '#223854',
        surface:
          dynamicColors.darkSurface || dynamicColors.surface || '#121D30',
        onPrimary: dynamicColors.darkOnPrimary || '#102338',
        card:
          dynamicColors.darkSurface || dynamicColors.surface || '#16233B',
      };
    } else {
      return {
        primary: dynamicColors.primary || '#193450',
        primaryContainer: dynamicColors.primaryContainer || '#D8E2F0',
        surface: dynamicColors.surface || '#FFFFFF',
        onPrimary: dynamicColors.onPrimary || '#FFFFFF',
        card: dynamicColors.surface || '#FFFFFF',
      };
    }
  }, [dynamicColors, preferences.colorMode, systemScheme]);

  // 7. 解析当前生效主题
  const currentTheme = useMemo(() => {
    const caps = baseAndroidCapabilities();
    const resolved = resolveTheme(
      preferences,
      systemScheme,
      activeDynamicPalette,
      caps.verifiedBackdropRenderer,
      systemReduceMotion,
    );
    updateGlobalColors(resolved.colors);
    return resolved;
  }, [preferences, systemScheme, activeDynamicPalette, systemReduceMotion]);

  const isDark = currentTheme.dark;

  const value: ThemeContextValue = useMemo(
    () => ({
      preferences,
      updatePreferences,
      currentTheme,
      isDark,
      colors,
      dynamicColorsSupported: Boolean(dynamicColors?.supported),
      dynamicColorsInfo: dynamicColors,
      setVisualTheme,
      setColorMode,
      setDynamicColor,
      setGlassQuality,
      setReduceTransparency,
      setReduceMotion,
      setPredictiveBack,
      setBackgroundPreset,
      setCustomBackground,
      setBackgroundDim,
      setGlassParams,
      resetGlassParams,
      resetPreferences,
      mode: preferences.colorMode,
      setMode: setColorMode,
      useDynamicColors: preferences.dynamicColor,
      setUseDynamicColors: setDynamicColor,
    }),
    [
      preferences,
      updatePreferences,
      currentTheme,
      isDark,
      dynamicColors,
      setVisualTheme,
      setColorMode,
      setDynamicColor,
      setGlassQuality,
      setReduceTransparency,
      setReduceMotion,
      setPredictiveBack,
      setBackgroundPreset,
      setCustomBackground,
      setBackgroundDim,
      setGlassParams,
      resetGlassParams,
      resetPreferences,
    ],
  );

  return React.createElement(ThemeContext.Provider, { value }, children);
}

export const pageInset = spacing.lg;
