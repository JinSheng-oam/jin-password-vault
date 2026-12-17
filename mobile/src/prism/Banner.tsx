// src/prism/Banner.tsx
// 状态提示条：info / success / warning / error。

import React from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export type PrismBannerTone = 'info' | 'success' | 'warning' | 'error';

export interface PrismBannerAction {
  label: string;
  onPress: () => void;
}

export interface PrismBannerProps {
  tone?: PrismBannerTone;
  title?: string;
  message: string;
  action?: PrismBannerAction;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function bannerColors(
  scheme: ReturnType<typeof usePrismTheme>['scheme'],
  tone: PrismBannerTone,
): { background: string; foreground: string; accent: string } {
  switch (tone) {
    case 'success':
      return {
        background: scheme.successContainer,
        foreground: scheme.onSuccessContainer,
        accent: scheme.success,
      };
    case 'warning':
      return {
        background: scheme.warningContainer,
        foreground: scheme.onWarningContainer,
        accent: scheme.warning,
      };
    case 'error':
      return {
        background: scheme.errorContainer,
        foreground: scheme.onErrorContainer,
        accent: scheme.error,
      };
    case 'info':
    default:
      return {
        background: scheme.primaryContainer,
        foreground: scheme.onPrimaryContainer,
        accent: scheme.primary,
      };
  }
}

export function PrismBanner({
  tone = 'info',
  title,
  message,
  action,
  style,
  testID,
}: PrismBannerProps) {
  const { scheme, radii, spacing } = usePrismTheme();
  const palette = bannerColors(scheme, tone);

  return (
    <View
      testID={testID}
      accessibilityRole="alert"
      style={[
        styles.banner,
        {
          backgroundColor: palette.background,
          borderRadius: radii.md,
          padding: spacing.md,
        },
        style,
      ]}
    >
      <View
        style={[styles.dot, { backgroundColor: palette.accent }]}
        importantForAccessibility="no"
      />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? (
          <PrismText variant="subhead" weight="700" color={palette.foreground}>
            {title}
          </PrismText>
        ) : null}
        <PrismText variant="footnote" color={palette.foreground}>
          {message}
        </PrismText>
      </View>
      {action ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.label}
          hitSlop={8}
          onPress={action.onPress}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <PrismText variant="subhead" weight="700" color={palette.accent}>
            {action.label}
          </PrismText>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 1,
    alignSelf: 'flex-start',
  },
});
