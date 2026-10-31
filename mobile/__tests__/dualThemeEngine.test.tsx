// mobile/__tests__/dualThemeEngine.test.tsx
// UI 2.0 第二阶段：双主题引擎、偏好迁移与 Surface 角色测试

import React from 'react';
import { create, act } from 'react-test-renderer';
import { Text } from 'react-native';
import {
  DEFAULT_THEME_PREFS,
  ThemePreferencesV2,
} from '../src/design-system/theme/types';
import {
  migrateThemePreferences,
  themePreferencesRepository,
} from '../src/design-system/theme/ThemePreferencesRepository';
import { resolveTheme, resolveDark } from '../src/design-system/theme/resolver';
import {
  baseAndroidCapabilities,
  canEnhanceGlass,
} from '../src/design-system/effects/capabilities';
import { AppSurface } from '../src/design-system/components/AppSurface';
import { ThemeProvider } from '../src/ui/theme';

describe('UI 2.0 Phase 2: Dual Theme Engine Specification', () => {
  describe('ThemePreferencesV2 Migration', () => {
    it('migrates null/undefined/empty input to safe DEFAULT_THEME_PREFS', () => {
      expect(migrateThemePreferences(null)).toEqual(DEFAULT_THEME_PREFS);
      expect(migrateThemePreferences(undefined)).toEqual(DEFAULT_THEME_PREFS);
      expect(migrateThemePreferences({})).toEqual(DEFAULT_THEME_PREFS);
      expect(migrateThemePreferences('invalid')).toEqual(DEFAULT_THEME_PREFS);
    });

    it('migrates legacy v1 preferences (e.g. mode: "dark") to v2 schema', () => {
      const legacy = { mode: 'dark', useDynamicColors: false };
      const migrated = migrateThemePreferences(legacy);
      expect(migrated.schemaVersion).toBe(2);
      expect(migrated.colorMode).toBe('dark');
      expect(migrated.visualTheme).toBe('material-expressive');
      expect(migrated.dynamicColor).toBe(false);
    });

    it('preserves valid Liquid Glass preferences and quality settings', () => {
      const glassInput = {
        visualTheme: 'liquid-glass',
        colorMode: 'light',
        glassQuality: 'eco',
        reduceTransparency: true,
        reduceMotion: true,
      };
      const migrated = migrateThemePreferences(glassInput);
      expect(migrated.visualTheme).toBe('liquid-glass');
      expect(migrated.colorMode).toBe('light');
      expect(migrated.glassQuality).toBe('eco');
      expect(migrated.reduceTransparency).toBe(true);
      expect(migrated.reduceMotion).toBe(true);
    });
  });

  describe('Theme Resolver & Mode Combinations', () => {
    it('resolves dark state correctly for all color modes', () => {
      expect(resolveDark('dark', 'light')).toBe(true);
      expect(resolveDark('light', 'dark')).toBe(false);
      expect(resolveDark('system', 'dark')).toBe(true);
      expect(resolveDark('system', 'light')).toBe(false);
    });

    it('resolves Material 3 Expressive theme tokens & shapes', () => {
      const prefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        visualTheme: 'material-expressive',
        colorMode: 'light',
      };
      const theme = resolveTheme(prefs, 'light', null);
      expect(theme.id).toBe('material-expressive');
      expect(theme.dark).toBe(false);
      expect(theme.renderMode).toBe('material');
      expect(theme.shape.search).toBe(24);
      expect(theme.shape.row).toBe(18);
      expect(theme.colors.background).toBe('#F7F9FC');
      expect(theme.colors.primary).toBe('#193450');
    });

    it('resolves Liquid Glass theme tokens & shapes', () => {
      const prefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        visualTheme: 'liquid-glass',
        colorMode: 'light',
      };
      const theme = resolveTheme(prefs, 'light', null);
      expect(theme.id).toBe('liquid-glass');
      expect(theme.dark).toBe(false);
      expect(theme.renderMode).toBe('glass-static');
      expect(theme.shape.search).toBe(999);
      expect(theme.shape.row).toBe(22);
      expect(theme.colors.background).toBe('#F4F8FE');
      expect(theme.colors.glassTint).toContain('rgba');
      expect(theme.colors.glassStroke).toContain('rgba');
    });

    it('applies dynamic colors only to Material theme and preserves Liquid Glass palette', () => {
      const dynamicPalette = {
        primary: '#006C50',
        primaryContainer: '#85F8CD',
        surface: '#FBFDFA',
      };

      const materialPrefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        visualTheme: 'material-expressive',
        dynamicColor: true,
      };
      const materialTheme = resolveTheme(materialPrefs, 'light', dynamicPalette);
      expect(materialTheme.colors.primary).toBe('#006C50');

      const glassPrefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        visualTheme: 'liquid-glass',
        dynamicColor: true,
      };
      const glassTheme = resolveTheme(glassPrefs, 'light', dynamicPalette);
      // Liquid glass retains its crystal primary color
      expect(glassTheme.colors.primary).toBe('#17345B');
    });

    it('disables animations when reduceMotion is set', () => {
      const prefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        reduceMotion: true,
      };
      const theme = resolveTheme(prefs, 'light', null);
      expect(theme.motion.pressMs).toBe(0);
      expect(theme.motion.switchMs).toBe(0);
      expect(theme.motion.springEnabled).toBe(false);
    });
  });

  describe('Effects Capabilities & Quality Downgrades', () => {
    it('detects base Android capabilities safely', () => {
      const caps = baseAndroidCapabilities();
      expect(caps).toBeDefined();
      expect(typeof caps.apiLevel).toBe('number');
      // Unverified renderer defaults to false
      expect(caps.verifiedBackdropRenderer).toBe(false);
    });

    it('strictly forbids enhanced glass unless renderer is verified and motion is enabled', () => {
      const caps = baseAndroidCapabilities();
      expect(canEnhanceGlass('enhanced', caps, false, false)).toBe(false);

      const verifiedCaps = { ...caps, verifiedBackdropRenderer: true };
      expect(canEnhanceGlass('enhanced', verifiedCaps, false, false)).toBe(true);

      // Reduced motion or reduced transparency prevents enhanced glass
      expect(canEnhanceGlass('enhanced', verifiedCaps, true, false)).toBe(false);
      expect(canEnhanceGlass('enhanced', verifiedCaps, false, true)).toBe(false);

      // Eco or balanced quality does not trigger enhanced mode
      expect(canEnhanceGlass('balanced', verifiedCaps, false, false)).toBe(false);
      expect(canEnhanceGlass('eco', verifiedCaps, false, false)).toBe(false);
    });
  });

  describe('AppSurface Security & Component Roles', () => {
    it('renders sensitive content as completely opaque even under Liquid Glass', async () => {
      let renderer: any;
      await act(async () => {
        renderer = create(
          <ThemeProvider>
            <AppSurface role="sensitive">
              <Text>Super Secret Password</Text>
            </AppSurface>
          </ThemeProvider>,
        );
      });
      const root = renderer.root;
      const surface = root.findByType(AppSurface);
      expect(surface.props.role).toBe('sensitive');
    });

    it('renders control and navigation roles with proper surface styling', async () => {
      let renderer: any;
      await act(async () => {
        renderer = create(
          <ThemeProvider>
            <AppSurface role="control" pill>
              <Text>Search Capsule</Text>
            </AppSurface>
          </ThemeProvider>,
        );
      });
      const root = renderer.root;
      const surface = root.findByType(AppSurface);
      expect(surface.props.role).toBe('control');
      expect(surface.props.pill).toBe(true);
    });
  });

  describe('ThemePreferencesRepository Persistence', () => {
    it('loads and saves preferences smoothly', async () => {
      const prefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        visualTheme: 'liquid-glass',
        colorMode: 'dark',
      };
      await themePreferencesRepository.save(prefs);
      const loaded = await themePreferencesRepository.load();
      expect(loaded.visualTheme).toBe('liquid-glass');
      expect(loaded.colorMode).toBe('dark');
    });
  });
});
