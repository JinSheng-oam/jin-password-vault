// mobile/__tests__/dualThemeEngine.test.tsx
// UI 2.0 第二阶段：双主题引擎、偏好迁移与 Surface 角色测试

import React from 'react';
import { create, act, ReactTestRenderer } from 'react-test-renderer';
import { KeyboardAvoidingView, Modal, Image, processColor, StyleSheet, TextInput } from 'react-native';
import * as vaultApi from '../src/vault';
import { AccountEditor } from '../src/screens/AccountEditor';
import { AmbientBackdrop } from '../src/ui/AmbientBackdrop';
import {
  DEFAULT_THEME_PREFS,
  ThemePreferencesV2,
} from '../src/design-system/theme/types';
import {
  migrateThemePreferences,
  themePreferencesRepository,
} from '../src/design-system/theme/ThemePreferencesRepository';
import { resolveTheme, resolveDark } from '../src/design-system/theme/resolver';
import { baseAndroidCapabilities } from '../src/design-system/effects/capabilities';
import { ThemeProvider, useTheme } from '../src/ui/theme';

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaProvider: View, SafeAreaView: View };
});

function ActiveThemeProbe({ onTheme }: { onTheme: (id: string) => void }) {
  const { currentTheme } = useTheme();
  React.useEffect(() => { onTheme(currentTheme.id); }, [currentTheme.id, onTheme]);
  return null;
}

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
      expect(glassTheme.colors.primary).toBe(resolveTheme(glassPrefs, 'light', null).colors.primary);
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

    it('uses enhanced glass only when permitted by renderer and accessibility settings', () => {
      const prefs: ThemePreferencesV2 = {
        ...DEFAULT_THEME_PREFS,
        visualTheme: 'liquid-glass',
        glassQuality: 'enhanced',
      };
      expect(resolveTheme(prefs, 'light', null, true).renderMode).toBe('glass-enhanced');
      expect(resolveTheme(prefs, 'light', null, false).renderMode).toBe('glass-static');
      expect(resolveTheme(prefs, 'light', null, true, true).renderMode).toBe('glass-static');
      expect(resolveTheme({ ...prefs, reduceTransparency: true }, 'light', null, true).renderMode).toBe('glass-static');
      expect(resolveTheme({ ...prefs, glassQuality: 'eco' }, 'light', null, true).renderMode).toBe('glass-static');
    });
  });

  it('keeps the real account editor opaque and the password masked under Liquid Glass', async () => {
    const load = jest.spyOn(themePreferencesRepository, 'load').mockResolvedValue({
      ...DEFAULT_THEME_PREFS,
      visualTheme: 'liquid-glass',
    });
    const onTheme = jest.fn();
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(
          <ThemeProvider>
            <ActiveThemeProbe onTheme={onTheme} />
            <AccountEditor
              doc={{ _id: 'account/test', templateType: 'login', password: 'fixture-password' }}
              docs={[]}
              close={jest.fn()}
              report={jest.fn()}
            />
          </ThemeProvider>,
        );
      });
      expect(onTheme).toHaveBeenLastCalledWith('liquid-glass');
      const modal = renderer!.root.findByType(Modal);
      expect(modal.props.transparent).not.toBe(true);
      const style = StyleSheet.flatten(modal.findByType(KeyboardAvoidingView).props.style);
      const color = processColor(style.backgroundColor);
      if (typeof color !== 'number') {
        throw new Error('The account editor must have a solid background color');
      }
      expect(color >>> 24).toBe(255);
      expect(style.opacity ?? 1).toBe(1);
      const password = modal.findAllByType(TextInput).find(input => input.props.accessibilityLabel === '密码');
      expect(password?.props.value).toBe('fixture-password');
      expect(password?.props.secureTextEntry).toBe(true);
    } finally {
      load.mockRestore();
      await act(async () => renderer?.unmount());
    }
  });

  it('removes the previous copy action when a replacement TOTP secret fails', async () => {
    const compute = jest.spyOn(vaultApi, 'computeTotp')
      .mockResolvedValueOnce({ code: '123456', remaining: 20 })
      .mockRejectedValue(new Error('invalid fixture'));
    let renderer: ReactTestRenderer | undefined;
    try {
      await act(async () => {
        renderer = create(
          <ThemeProvider>
            <AccountEditor doc={{ _id: 'account/test', templateType: 'login', totp: 'JBSWY3DPEHPK3PXP' }}
              docs={[]} close={jest.fn()} report={jest.fn()} />
          </ThemeProvider>,
        );
      });
      const modal = renderer!.root.findByType(Modal);
      const copyButtons = () => modal.findAllByProps({ accessibilityLabel: '复制验证码' });
      expect(copyButtons().length).toBeGreaterThan(0);
      const field = modal.findAllByType(TextInput).find(input => input.props.accessibilityLabel === 'TOTP 密钥（或 otpauth 地址）');
      await act(async () => { field!.props.onChangeText('invalid!'); });
      expect(compute).toHaveBeenLastCalledWith('invalid!', undefined);
      expect(copyButtons()).toHaveLength(0);
    } finally {
      compute.mockRestore();
      await act(async () => renderer?.unmount());
    }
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

    it('migrates background presets, custom URI, and clamps dim opacity', () => {
      const migratedPreset = migrateThemePreferences({
        backgroundPreset: 'ocean-aurora',
        backgroundDim: 1.5,
      });
      expect(migratedPreset.backgroundPreset).toBe('ocean-aurora');
      expect(migratedPreset.backgroundDim).toBe(0.7);

      const missingCustomUri = migrateThemePreferences({
        backgroundPreset: 'custom',
      });
      expect(missingCustomUri.backgroundPreset).toBe('default');

      const validCustom = migrateThemePreferences({
        backgroundPreset: 'custom',
        customBackgroundUri: 'file:///data/user/0/com.passwordvault/files/custom_background_1.img',
        backgroundDim: 0.3,
      });
      expect(validCustom.backgroundPreset).toBe('custom');
      expect(validCustom.customBackgroundUri).toContain('custom_background_1.img');
      expect(validCustom.backgroundDim).toBe(0.3);
    });

    it('migrates and clamps custom liquid glass parameters', () => {
      const migrated = migrateThemePreferences({
        glassParams: {
          refractionHeight: 99,
          refractionOffset: -120,
          dispersion: 1.5,
          blurRadius: -2,
          tintAlpha: 0.9,
          edgeHighlight: 2.0,
        },
      });
      expect(migrated.glassParams).toEqual({
        refractionHeight: 32,
        refractionOffset: -90,
        dispersion: 1,
        blurRadius: 0.01,
        tintAlpha: 0.35,
        edgeHighlight: 1,
      });
    });
  });

  describe('AmbientBackdrop Presets & Custom Image', () => {
    it('renders custom image when preset is custom with customUri', async () => {
      let renderer: ReactTestRenderer | undefined;
      await act(async () => {
        renderer = create(
          <AmbientBackdrop
            isDark={false}
            preset="custom"
            customUri="file:///tmp/bg.jpg"
            dimOpacity={0.3}
          />,
        );
      });
      const img = renderer!.root.findByType(Image);
      expect(img.props.source).toEqual({ uri: 'file:///tmp/bg.jpg' });
      await act(async () => renderer?.unmount());
    });
  });
});
