// src/prism/Surface.tsx
// 表面层级：与 prism_ui 的 page / card / block / inset 对应。

import React from 'react';
import { View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import type { PrismColorScheme } from './color';
import { usePrismTheme } from './theme';

export type SurfaceLevel = 'page' | 'card' | 'block' | 'inset';

export function surfaceLevelColor(
  scheme: PrismColorScheme,
  level: SurfaceLevel,
): string {
  const dark = scheme.brightness === 'dark';
  switch (level) {
    case 'page':
      return dark ? scheme.surface : scheme.surfaceContainer;
    case 'card':
      return dark ? scheme.surfaceContainer : scheme.surfaceBright;
    case 'block':
      return dark
        ? scheme.surfaceContainerHigh
        : scheme.surfaceContainer;
    case 'inset':
    default:
      return scheme.surfaceContainerHighest;
  }
}

export interface PrismSurfaceProps extends ViewProps {
  level?: SurfaceLevel;
  radius?: number;
  padded?: boolean;
  bordered?: boolean;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export function PrismSurface({
  level = 'page',
  radius = 0,
  padded = false,
  bordered = false,
  style,
  children,
  ...rest
}: PrismSurfaceProps) {
  const { scheme, spacing } = usePrismTheme();
  return (
    <View
      {...rest}
      style={[
        {
          backgroundColor: surfaceLevelColor(scheme, level),
          borderRadius: radius,
        },
        padded && { padding: spacing.lg },
        bordered && {
          borderWidth: 1,
          borderColor: scheme.outlineVariant,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface PrismCardProps extends Omit<PrismSurfaceProps, 'level'> {
  gap?: number;
}

export function PrismCard({
  radius,
  padded = true,
  bordered = false,
  gap,
  style,
  children,
  ...rest
}: PrismCardProps) {
  const { radii, spacing } = usePrismTheme();
  return (
    <PrismSurface
      {...rest}
      level="card"
      radius={radius ?? radii.lg}
      padded={padded}
      bordered={bordered}
      style={[gap !== undefined ? { gap } : { gap: spacing.md }, style]}
    >
      {children}
    </PrismSurface>
  );
}
