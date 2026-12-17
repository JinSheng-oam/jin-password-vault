// src/prism/Button.tsx
// 胶囊按钮：filled / tinted / plain / destructive / glass 五种外观。

import React from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { PrismColorScheme } from './color';
import { mix, withAlpha } from './color';
import { usePressScale } from './motion';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export type PrismButtonVariant =
  | 'filled'
  | 'tinted'
  | 'plain'
  | 'destructive'
  | 'glass';
export type PrismButtonSize = 'small' | 'medium' | 'large';

export interface PrismButtonProps {
  title: string;
  onPress?: () => void;
  variant?: PrismButtonVariant;
  size?: PrismButtonSize;
  icon?: React.ReactNode;
  disabled?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

interface ButtonColors {
  background: string;
  foreground: string;
  border: string;
}

export function buttonColors(
  scheme: PrismColorScheme,
  variant: PrismButtonVariant,
): ButtonColors {
  switch (variant) {
    case 'tinted':
      return {
        background: scheme.primaryContainer,
        foreground: scheme.onPrimaryContainer,
        border: 'transparent',
      };
    case 'plain':
      return {
        background: 'transparent',
        foreground: scheme.primary,
        border: 'transparent',
      };
    case 'destructive':
      return {
        background: scheme.error,
        foreground: scheme.onError,
        border: 'transparent',
      };
    case 'glass':
      return {
        background: scheme.glassTint,
        foreground: scheme.onSurface,
        border: scheme.glassStroke,
      };
    case 'filled':
    default:
      return {
        background: scheme.primary,
        foreground: scheme.onPrimary,
        border: 'transparent',
      };
  }
}

const SIZE_SPEC = {
  small: { height: 34, paddingHorizontal: 14, fontSize: 14, lineHeight: 18, iconSize: 16 },
  medium: { height: 44, paddingHorizontal: 18, fontSize: 15, lineHeight: 20, iconSize: 18 },
  large: { height: 52, paddingHorizontal: 22, fontSize: 17, lineHeight: 22, iconSize: 20 },
} as const;

export function PrismButton({
  title,
  onPress,
  variant = 'filled',
  size = 'medium',
  icon,
  disabled = false,
  loading = false,
  fullWidth = false,
  accessibilityLabel,
  style,
  testID,
}: PrismButtonProps) {
  const { scheme, radii, motion } = usePrismTheme();
  const { scale, onPressIn, onPressOut } = usePressScale(0.96);
  const palette = buttonColors(scheme, variant);
  const spec = SIZE_SPEC[size];
  const inactive = disabled || loading;

  return (
    <Animated.View
      style={[
        fullWidth && styles.fullWidth,
        { transform: [{ scale }] },
        inactive && !loading ? { opacity: 0.45 } : null,
        style,
      ]}
    >
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title}
        accessibilityState={{ disabled: inactive, busy: loading }}
        disabled={inactive}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={({ pressed }) => [
          styles.base,
          {
            alignSelf: fullWidth ? 'stretch' : 'flex-start',
            height: spec.height,
            paddingHorizontal: spec.paddingHorizontal,
            borderRadius: radii.full,
            backgroundColor: palette.background,
            borderColor: palette.border,
            borderWidth: variant === 'glass' ? 1 : 0,
          },
          pressed && !motion.reduceMotion
            ? { backgroundColor: pressedBackground(scheme, variant) }
            : null,
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={palette.foreground} />
        ) : icon ? (
          <View style={styles.iconSlot}>{icon}</View>
        ) : null}
        <PrismText
          numberOfLines={1}
          style={{
            color: palette.foreground,
            fontSize: spec.fontSize,
            lineHeight: spec.lineHeight,
            fontWeight: '600',
          }}
        >
          {title}
        </PrismText>
      </Pressable>
    </Animated.View>
  );
}

function pressedBackground(
  scheme: PrismColorScheme,
  variant: PrismButtonVariant,
): string {
  switch (variant) {
    case 'filled':
      return mix(scheme.primary, scheme.onPrimary, 0.14);
    case 'tinted':
      return mix(scheme.primaryContainer, scheme.onPrimaryContainer, 0.1);
    case 'plain':
      return withAlpha(scheme.primary, 0.08);
    case 'destructive':
      return mix(scheme.error, scheme.onError, 0.14);
    case 'glass':
    default:
      return mix(scheme.surfaceBright, scheme.primary, 0.08);
  }
}

export interface PrismIconButtonProps {
  icon: React.ReactNode;
  accessibilityLabel: string;
  onPress?: () => void;
  variant?: 'plain' | 'tinted' | 'glass';
  size?: 'medium' | 'large';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismIconButton({
  icon,
  accessibilityLabel,
  onPress,
  variant = 'plain',
  size = 'medium',
  disabled = false,
  style,
  testID,
}: PrismIconButtonProps) {
  const { scheme, radii, motion } = usePrismTheme();
  const { scale, onPressIn, onPressOut } = usePressScale(0.92);
  const dimension = size === 'large' ? 52 : 44;
  const palette = buttonColors(scheme, variant === 'plain' ? 'plain' : variant);

  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        style={({ pressed }) => [
          styles.iconButton,
          {
            width: dimension,
            height: dimension,
            borderRadius: radii.full,
            backgroundColor: palette.background,
            borderColor: palette.border,
            borderWidth: variant === 'glass' ? 1 : 0,
          },
          pressed &&
            !motion.reduceMotion && {
              backgroundColor:
                variant === 'plain'
                  ? withAlpha(scheme.primary, 0.08)
                  : pressedBackground(scheme, variant),
            },
          disabled && { opacity: 0.45 },
          style,
        ]}
      >
        {icon}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fullWidth: { alignSelf: 'stretch' },
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'flex-start',
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
