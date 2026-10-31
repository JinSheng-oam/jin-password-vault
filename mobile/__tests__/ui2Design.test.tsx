import React from 'react';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { light, dark, radius, sizing, spacing } from '../src/design-system/tokens';
import { VaultHome } from '../src/VaultHome';
import type { VaultDoc } from '../public-types';

describe('UI 2.0 Design System & Components', () => {
  describe('Design Tokens Specification', () => {
    it('defines spacing scale with proper dp values', () => {
      expect(spacing.xs).toBe(4);
      expect(spacing.sm).toBe(8);
      expect(spacing.md).toBe(12);
      expect(spacing.lg).toBe(16);
      expect(spacing.xl).toBe(24);
      expect(spacing.xxl).toBe(32);
    });

    it('defines radius scale adhering to Material 3 Expressive shapes', () => {
      expect(radius.xs).toBe(8);
      expect(radius.sm).toBe(12);
      expect(radius.md).toBe(16);
      expect(radius.lg).toBe(20);
      expect(radius.xl).toBe(28);
      expect(radius.full).toBe(999);
    });

    it('defines component sizing conforming to 48dp touch targets', () => {
      expect(sizing.minTouchAndroid).toBeGreaterThanOrEqual(48);
      expect(sizing.minTouchIOS).toBeGreaterThanOrEqual(44);
      expect(sizing.search).toBe(50);
      expect(sizing.vaultRow).toBe(76);
      expect(sizing.groupRow).toBe(68);
    });

    it('defines semantic light and dark themes with full color roles', () => {
      expect(light.background).toBe('#F7F9FC');
      expect(light.surface).toBe('#FFFFFF');
      expect(light.primary).toBe('#193450');
      expect(light.success).toBe('#087F68');
      expect(light.warning).toBe('#B56F13');
      expect(light.danger).toBe('#B42332');

      expect(dark.background).toBe('#0B1220');
      expect(dark.surface).toBe('#121D30');
      expect(dark.primary).toBe('#A6C8FF');
    });
  });

  describe('VaultHome UI 2.0 Expressive Layout', () => {
    let renderer: ReactTestRenderer;

    const mockAccounts: VaultDoc[] = [
      {
        _id: 'account/1',
        title: 'Work Email',
        username: 'work@corp.com',
        templateType: 'login',
        groupId: 'group/work',
      },
    ];

    const mockGroups: VaultDoc[] = [
      { _id: 'group/work', name: '工作' },
      { _id: 'group/personal', name: '个人' },
    ];

    const defaultProps = {
      accounts: mockAccounts,
      summaries: mockAccounts,
      groups: mockGroups,
      query: '',
      selectedGroup: '',
      favoritesOnly: false,
      syncText: '已同步 10:50',
      syncWarning: false,
      syncing: false,
      busyFavorite: '',
      onQueryChange: jest.fn(),
      onGroupChange: jest.fn(),
      onFavoritesChange: jest.fn(),
      onOpenAccount: jest.fn(),
      onToggleFavorite: jest.fn(),
      onAddAccount: jest.fn(),
      onLock: jest.fn(),
      onSyncDetails: jest.fn(),
      onRefresh: jest.fn(),
      groupLabel: (g: VaultDoc) => g.name || '',
      onCopyUsername: jest.fn(),
      onCopyPassword: jest.fn(),
      onCopyTotp: jest.fn(),
      onOpenHealthCheck: jest.fn(),
    };

    afterEach(async () => {
      await act(async () => renderer?.unmount());
    });

    it('renders floating extended FAB for adding accounts without blocking content', async () => {
      await act(async () => {
        renderer = create(<VaultHome {...defaultProps} />);
      });
      const fab = renderer.root.findByProps({ accessibilityLabel: '新增账号' });
      expect(fab).toBeDefined();

      await act(async () => {
        fab.props.onPress();
      });
      expect(defaultProps.onAddAccount).toHaveBeenCalledTimes(1);
    });

    it('renders filter chips including All, Favorites, and groups', async () => {
      await act(async () => {
        renderer = create(<VaultHome {...defaultProps} />);
      });
      const root = renderer.root;
      const texts = root.findAllByType(Text).map(t => t.props.children);
      expect(texts).toContain('全部');
      expect(texts).toContain('收藏');
      expect(texts).toContain('工作');
      expect(texts).toContain('个人');
    });

    it('supports clicking sync pill to navigate to sync details', async () => {
      await act(async () => {
        renderer = create(<VaultHome {...defaultProps} />);
      });
      const syncPill = renderer.root.findByProps({
        accessibilityLabel: '查看同步状态，已同步 10:50',
      });
      expect(syncPill).toBeDefined();

      await act(async () => {
        syncPill.props.onPress();
      });
      expect(defaultProps.onSyncDetails).toHaveBeenCalledTimes(1);
    });

    it('supports locking vault from the top header', async () => {
      await act(async () => {
        renderer = create(<VaultHome {...defaultProps} />);
      });
      const lockButton = renderer.root.findByProps({
        accessibilityLabel: '锁定密码库',
      });
      expect(lockButton).toBeDefined();

      await act(async () => {
        lockButton.props.onPress();
      });
      expect(defaultProps.onLock).toHaveBeenCalledTimes(1);
    });
  });

  describe('UI 2.0 Theme Resolution & Haptic System', () => {
    it('resolves light and dark themes correctly', () => {
      const { resolveThemeColors } = require('../src/ui/theme');
      const lightResult = resolveThemeColors('light', 'dark');
      expect(lightResult.background).toBe('#F7F9FC');
      expect(lightResult.surface).toBe('#FFFFFF');

      const darkResult = resolveThemeColors('dark', 'light');
      expect(darkResult.background).toBe('#0B1220');
      expect(darkResult.surface).toBe('#121D30');

      const systemLightResult = resolveThemeColors('system', 'light');
      expect(systemLightResult.background).toBe('#F7F9FC');

      const systemDarkResult = resolveThemeColors('system', 'dark');
      expect(systemDarkResult.background).toBe('#0B1220');
    });

    it('adapts to Material You dynamic colors when supported and enabled', () => {
      const { resolveThemeColors } = require('../src/ui/theme');
      const dynamicPalette = {
        supported: true,
        primary: '#006C50',
        primaryContainer: '#85F8CD',
        surface: '#FBFDFA',
      };

      const result = resolveThemeColors('light', 'light', dynamicPalette, true);
      expect(result.primary).toBe('#006C50');
      expect(result.primaryContainer).toBe('#85F8CD');

      // When user disables dynamic colors, it should keep default
      const disabledResult = resolveThemeColors('light', 'light', dynamicPalette, false);
      expect(disabledResult.primary).toBe('#193450');
    });

    it('controls haptic feedback via setEnabled', () => {
      const { feedback } = require('../src/ui/feedback');
      expect(feedback.isEnabled()).toBe(true);

      feedback.setEnabled(false);
      expect(feedback.isEnabled()).toBe(false);

      // calls should not throw even when disabled
      expect(() => {
        feedback.light();
        feedback.medium();
        feedback.warning();
      }).not.toThrow();

      feedback.setEnabled(true);
      expect(feedback.isEnabled()).toBe(true);
    });
  });
});
