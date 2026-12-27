import React from 'react';
import {
  Platform,
  requireNativeComponent,
  StyleSheet,
  UIManager,
  View,
  type ViewProps,
} from 'react-native';
import { DEFAULT_LIQUID_GLASS_PARAMS } from '../design-system/theme/types';
import { useTheme } from './theme';

export interface QmLiquidGlassViewProps extends ViewProps {
  glassRole?: 'lens' | 'surface' | 'raw';
  cornerRadius?: number;
  refractionHeight?: number;
  refractionOffset?: number;
  blurRadius?: number;
  dispersion?: number;
  tintAlpha?: number;
  tintColorRed?: number;
  tintColorGreen?: number;
  tintColorBlue?: number;
  sourceViewTag?: number;
  targetDepth?: number;
  allowGlassTarget?: boolean;
  fallbackColor?: string;
}

const VIEW_NAME = 'QmLiquidGlassView';

const hasNativeManager =
  Platform.OS === 'android' &&
  typeof UIManager.getViewManagerConfig === 'function' &&
  UIManager.getViewManagerConfig(VIEW_NAME) != null;

const NativeQmLiquidGlassView = hasNativeManager
  ? requireNativeComponent<QmLiquidGlassViewProps>(VIEW_NAME)
  : null;

export function QmLiquidGlassView({
  glassRole = 'lens',
  fallbackColor,
  style,
  children,
  ...rest
}: QmLiquidGlassViewProps) {
  const { preferences, isDark } = useTheme();
  const gp = preferences.glassParams ?? DEFAULT_LIQUID_GLASS_PARAMS;
  const disableNativeGlass =
    preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const effectiveProps: QmLiquidGlassViewProps =
    glassRole === 'lens'
      ? {
          ...rest,
          refractionHeight: rest.refractionHeight ?? gp.refractionHeight,
          refractionOffset: rest.refractionOffset ?? gp.refractionOffset,
          dispersion: rest.dispersion ?? gp.dispersion,
          blurRadius: rest.blurRadius ?? gp.blurRadius,
          tintAlpha: rest.tintAlpha ?? gp.tintAlpha,
        }
      : rest;

  const highlightAlpha = Math.max(
    0,
    Math.min(1, gp.edgeHighlight ?? DEFAULT_LIQUID_GLASS_PARAMS.edgeHighlight),
  );
  const rimRadius = Math.max(0, effectiveProps.cornerRadius ?? 32);
  const topLeftRim = isDark
    ? `rgba(226, 232, 240, ${(highlightAlpha * 0.36).toFixed(2)})`
    : `rgba(255, 255, 255, ${(highlightAlpha * 0.62).toFixed(2)})`;
  const bottomRightRim = isDark
    ? `rgba(148, 163, 184, ${(highlightAlpha * 0.10).toFixed(2)})`
    : `rgba(255, 255, 255, ${(highlightAlpha * 0.18).toFixed(2)})`;
  const rimOverlay =
    highlightAlpha > 0 ? (
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: rimRadius,
            borderTopWidth: 1.25,
            borderLeftWidth: 0.9,
            borderRightWidth: 0.6,
            borderBottomWidth: 0.4,
            borderTopColor: topLeftRim,
            borderLeftColor: topLeftRim,
            borderRightColor: bottomRightRim,
            borderBottomColor: bottomRightRim,
          },
        ]}
      />
    ) : null;

  if (!NativeQmLiquidGlassView || disableNativeGlass) {
    return (
      <View
        style={[
          style,
          fallbackColor ? { backgroundColor: fallbackColor } : null,
        ]}
        pointerEvents={effectiveProps.pointerEvents}
      >
        {children}
        {rimOverlay}
      </View>
    );
  }

  return (
    <NativeQmLiquidGlassView style={style} {...effectiveProps}>
      {children}
      {rimOverlay}
    </NativeQmLiquidGlassView>
  );
}
