// src/design-system/theme/ThemePreferencesRepository.ts
// 主题偏好持久化仓库与向后兼容迁移

import { native } from '../../vault';
import {
  BackgroundPresetId,
  DEFAULT_LIQUID_GLASS_PARAMS,
  DEFAULT_THEME_PREFS,
  LiquidGlassParams,
  ThemePreferencesV2,
  VisualThemeId,
  ColorMode,
  GlassQuality,
} from './types';

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

const VALID_BACKGROUNDS: ReadonlySet<string> = new Set([
  'default',
  'ocean-aurora',
  'sunset-amber',
  'mint-forest',
  'lavender-mist',
  'midnight-indigo',
  'custom',
]);

export function migrateThemePreferences(raw: unknown): ThemePreferencesV2 {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_THEME_PREFS;
  }
  const x = raw as Record<string, unknown>;

  // 1. 视觉主题
  const visualTheme: VisualThemeId =
    x.visualTheme === 'liquid-glass' ? 'liquid-glass' : 'material-expressive';

  // 2. 颜色模式：支持旧版的 'mode' 或 'theme' 字段迁移 ('system' | 'light' | 'dark')
  let colorMode: ColorMode = 'system';
  const rawMode = x.colorMode || x.mode || x.theme;
  if (rawMode === 'dark') colorMode = 'dark';
  else if (rawMode === 'light') colorMode = 'light';
  else colorMode = 'system';

  // 3. 玻璃效果级别
  const glassQuality: GlassQuality =
    x.glassQuality === 'eco' || x.glassQuality === 'enhanced'
      ? x.glassQuality
      : 'balanced';

  // 4. 动态配色
  const dynamicColor =
    typeof x.dynamicColor === 'boolean'
      ? x.dynamicColor
      : typeof x.useDynamicColors === 'boolean'
      ? x.useDynamicColors
      : true;

  const customBackgroundUri =
    typeof x.customBackgroundUri === 'string' && x.customBackgroundUri.trim()
      ? x.customBackgroundUri.trim()
      : undefined;

  let backgroundPreset: BackgroundPresetId =
    typeof x.backgroundPreset === 'string' && VALID_BACKGROUNDS.has(x.backgroundPreset)
      ? (x.backgroundPreset as BackgroundPresetId)
      : 'default';
  if (backgroundPreset === 'custom' && !customBackgroundUri) {
    backgroundPreset = 'default';
  }

  const rawDim = typeof x.backgroundDim === 'number' && Number.isFinite(x.backgroundDim)
    ? x.backgroundDim
    : DEFAULT_THEME_PREFS.backgroundDim;
  const backgroundDim = Math.max(0, Math.min(0.7, rawDim));

  const gp = (x.glassParams && typeof x.glassParams === 'object'
    ? x.glassParams
    : {}) as Record<string, unknown>;
  const glassParams: LiquidGlassParams = {
    refractionHeight: clampNum(
      gp.refractionHeight,
      DEFAULT_LIQUID_GLASS_PARAMS.refractionHeight,
      4,
      32,
    ),
    refractionOffset: clampNum(
      gp.refractionOffset,
      DEFAULT_LIQUID_GLASS_PARAMS.refractionOffset,
      -90,
      0,
    ),
    dispersion: clampNum(
      gp.dispersion,
      DEFAULT_LIQUID_GLASS_PARAMS.dispersion,
      0,
      1,
    ),
    blurRadius: clampNum(
      gp.blurRadius,
      DEFAULT_LIQUID_GLASS_PARAMS.blurRadius,
      0.01,
      25,
    ),
    tintAlpha: clampNum(
      gp.tintAlpha,
      DEFAULT_LIQUID_GLASS_PARAMS.tintAlpha,
      0,
      0.35,
    ),
    edgeHighlight: clampNum(
      gp.edgeHighlight,
      DEFAULT_LIQUID_GLASS_PARAMS.edgeHighlight,
      0,
      1,
    ),
  };

  return {
    schemaVersion: 2,
    visualTheme,
    colorMode,
    dynamicColor,
    glassQuality,
    reduceTransparency: x.reduceTransparency === true,
    reduceMotion: x.reduceMotion === true,
    predictiveBack: x.predictiveBack !== false,
    backgroundPreset,
    ...(customBackgroundUri ? { customBackgroundUri } : {}),
    backgroundDim,
    glassParams,
  };
}

let inMemoryStore: ThemePreferencesV2 | null = null;
let writeQueue: Promise<void> = Promise.resolve();

export const themePreferencesRepository = {
  async load(): Promise<ThemePreferencesV2> {
    try {
      if (native && typeof native.getThemePreferences === 'function') {
        const rawJson = await native.getThemePreferences();
        if (rawJson) {
          const parsed = JSON.parse(rawJson);
          const migrated = migrateThemePreferences(parsed);
          inMemoryStore = migrated;
          return migrated;
        }
      }
    } catch (_) {}

    if (inMemoryStore) {
      return inMemoryStore;
    }
    return DEFAULT_THEME_PREFS;
  },

  async save(value: ThemePreferencesV2): Promise<void> {
    inMemoryStore = value;
    // 串行写队列，确保快速连续切换时写入顺序确定，且最终值为最新版
    writeQueue = writeQueue.then(async () => {
      try {
        if (native && typeof native.saveThemePreferences === 'function') {
          await native.saveThemePreferences(JSON.stringify(value));
        }
      } catch (_) {}
    });
    return writeQueue;
  },
};
