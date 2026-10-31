import React from 'react';
import { View, StyleSheet } from 'react-native';
import {
  LiquidGlassAndroidView,
  type GlassErrorPayload,
} from 'react-native-android-liquid-glass';
import type { GlassQuality } from '../design-system/theme/types';

interface LiquidGlassNavigationProps {
  quality: GlassQuality;
  dark: boolean;
  reduceTransparency: boolean;
  bottomInset: number;
  children: React.ReactNode;
}

/**
 * Keep the glass as an absolute child of the screen root. The native library
 * captures the immediate parent's subtree, so adding a layout wrapper here
 * would make it capture only the tab bar itself.
 */
export function LiquidGlassNavigation({
  quality,
  dark,
  reduceTransparency,
  bottomInset,
  children,
}: LiquidGlassNavigationProps) {
  const enhanced = quality === 'enhanced';
  const onError = React.useCallback(
    (event: { nativeEvent: GlassErrorPayload }) => {
      if (__DEV__) {
        console.warn(
          `[glass] ${event.nativeEvent.code}: ${event.nativeEvent.message}`,
        );
      }
    },
    [],
  );
  if (reduceTransparency || quality === 'eco') {
    return <View style={[styles.fallback, { bottom: bottomInset }]}>{children}</View>;
  }
  return (
    <LiquidGlassAndroidView
      pointerEvents="box-none"
      preset="floatingTabBar"
      style={[styles.surface, { bottom: bottomInset }]}
      cornerRadius={32}
      material="regular"
      overLight={!dark}
      refractionHeight={enhanced ? 72 : 42}
      bevelWidth={enhanced ? 14 : 10}
      enableDynamicBackground
      enableBackdropBlur
      useShaderPipeline={enhanced}
      enableChromaticAberration={enhanced}
      aberrationIntensity={enhanced ? 1.2 : 0}
      enableChromaticDispersion={false}
      globalDownsampleFactor={enhanced ? 0.75 : 0.5}
      enableEdgeHighlight
      enableShadow
      accessibilityMode="auto"
      onError={onError}
    >
      <View style={styles.content}>{children}</View>
    </LiquidGlassAndroidView>
  );
}

const styles = StyleSheet.create({
  surface: {
    position: 'absolute',
    left: 22,
    right: 22,
    bottom: 8,
    height: 64,
    zIndex: 20,
  },
  content: {
    flex: 1,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  fallback: {
    position: 'absolute',
    left: 22,
    right: 22,
    bottom: 8,
    minHeight: 64,
    zIndex: 20,
    borderRadius: 32,
  },
});
