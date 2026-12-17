// src/prism/Feedback.tsx
// 骨架屏占位与加载指示器。

import React, { useEffect, useRef } from 'react';
import {
  ActivityIndicator,
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismSkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  radius?: number;
  animated?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismSkeleton({
  width = '100%',
  height = 16,
  radius = 8,
  animated = true,
  style,
  testID,
}: PrismSkeletonProps) {
  const { scheme, motion } = usePrismTheme();
  const opacity = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    if (!animated || motion.reduceMotion) {
      opacity.setValue(0.55);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.9,
          duration: 700,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.55,
          duration: 700,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => {
      loop.stop();
    };
  }, [animated, motion.reduceMotion, opacity]);

  return (
    <Animated.View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width,
          height,
          borderRadius: radius,
          backgroundColor: scheme.surfaceContainerHighest,
          opacity,
        },
        style,
      ]}
    />
  );
}

export interface PrismSpinnerProps {
  size?: 'small' | 'large';
  label?: string;
  color?: string;
  style?: StyleProp<ViewStyle>;
}

export function PrismSpinner({
  size = 'small',
  label,
  color,
  style,
}: PrismSpinnerProps) {
  const { scheme, spacing } = usePrismTheme();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityLabel={label ?? '加载中'}
      style={[{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, style]}
    >
      <ActivityIndicator size={size} color={color ?? scheme.primary} />
      {label ? (
        <PrismText variant="footnote" color={scheme.onSurfaceVariant}>
          {label}
        </PrismText>
      ) : null}
    </View>
  );
}

export const PrismDivider = ({
  inset = 0,
  style,
}: {
  inset?: number;
  style?: StyleProp<ViewStyle>;
}) => {
  const { scheme } = usePrismTheme();
  return (
    <View
      style={[
        {
          height: StyleSheet.hairlineWidth,
          backgroundColor: scheme.outlineVariant,
          marginLeft: inset,
        },
        style,
      ]}
    />
  );
};
