// src/design-system/theme/ThemePreferencesRepository.ts
// 主题偏好持久化仓库与向后兼容迁移

import { native } from '../../vault';
import {
  DEFAULT_THEME_PREFS,
  ThemePreferencesV2,
  VisualThemeId,
  ColorMode,
  GlassQuality,
} from './types';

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

  return {
    schemaVersion: 2,
    visualTheme,
    colorMode,
    dynamicColor,
    glassQuality,
    reduceTransparency: x.reduceTransparency === true,
    reduceMotion: x.reduceMotion === true,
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
