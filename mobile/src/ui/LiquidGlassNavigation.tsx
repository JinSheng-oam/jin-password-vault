import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import type { GlassQuality } from '../design-system/theme/types';

interface LiquidGlassNavigationProps {
  quality: GlassQuality;
  dark: boolean;
  reduceTransparency: boolean;
  bottomInset: number;
  lensX: Animated.Value | Animated.AnimatedInterpolation<number>;
  lensWidth: number;
  interacting?: boolean;
  children: React.ReactNode;
}

/**
 * Floating iOS 26-style Liquid Glass navigation bar + interactive refracting
 * lens indicator powered by QmDeve/AndroidLiquidGlassView.
 * The outer capsule stays frosted (non-pure-transparent); the active tab lens
 * defaults to a shrunk flat pill and expands into pure transparent Liquid Glass
 * while pressed or dragged.
 */
export function LiquidGlassNavigation({
  quality,
  dark,
  reduceTransparency,
  bottomInset,
  lensX,
  lensWidth,
  interacting = false,
  children,
}: LiquidGlassNavigationProps) {
  const opaque = reduceTransparency || quality === 'eco';
  const enhanced = quality === 'enhanced' && !opaque;
  const lensScale = useRef(new Animated.Value(interacting ? 1 : 0.86)).current;

  useEffect(() => {
    Animated.spring(lensScale, {
      toValue: interacting ? 1 : 0.86,
      useNativeDriver: true,
      damping: 18,
      stiffness: 300,
      mass: 0.7,
    }).start();
  }, [interacting, lensScale]);

  if (opaque) {
    return (
      <View
        style={[
          styles.fallback,
          {
            bottom: bottomInset,
            backgroundColor: dark
              ? 'rgba(18, 28, 46, 0.96)'
              : 'rgba(248, 251, 255, 0.96)',
            borderColor: dark
              ? 'rgba(191, 219, 254, 0.24)'
              : 'rgba(255, 255, 255, 0.96)',
          },
          dark ? styles.shadowDark : styles.shadowLight,
        ]}
      >
        <View style={styles.content}>{children}</View>
      </View>
    );
  }

  return (
    <>
      <QmLiquidGlassView
        glassRole="surface"
        pointerEvents="box-none"
        style={[
          styles.surface,
          { bottom: bottomInset },
          dark ? styles.shadowDark : styles.shadowLight,
        ]}
        cornerRadius={32}
        refractionHeight={12}
        refractionOffset={-32}
        blurRadius={22}
        dispersion={0.18}
        tintAlpha={dark ? 0.22 : 0.24}
        tintColorRed={dark ? 0.12 : 1}
        tintColorGreen={dark ? 0.18 : 1}
        tintColorBlue={dark ? 0.30 : 1}
        fallbackColor={dark ? 'rgba(18, 30, 52, 0.72)' : 'rgba(255, 255, 255, 0.65)'}
      >
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            styles.barRim,
            {
              backgroundColor: dark
                ? 'rgba(20, 32, 54, 0.14)'
                : 'rgba(255, 255, 255, 0.16)',
              borderColor: dark
                ? 'rgba(191, 219, 254, 0.28)'
                : 'rgba(255, 255, 255, 0.78)',
            },
          ]}
        />
        <View style={styles.content}>{children}</View>
      </QmLiquidGlassView>

      {lensWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.lensHolder,
            {
              bottom: bottomInset - 6,
              width: lensWidth,
              transform: [{ translateX: lensX }, { scale: lensScale }],
            },
          ]}
        >
          {interacting ? (
            <QmLiquidGlassView
              pointerEvents="none"
              style={styles.lensGlass}
              targetDepth={1}
              allowGlassTarget
              cornerRadius={38}
              refractionHeight={enhanced ? 13 : 11}
              refractionOffset={-45}
              blurRadius={0.01}
              dispersion={enhanced ? 0.92 : 0.75}
              tintAlpha={dark ? 0.04 : 0.01}
              tintColorRed={dark ? 0.25 : 1}
              tintColorGreen={dark ? 0.42 : 1}
              tintColorBlue={dark ? 0.75 : 1}
              fallbackColor={
                dark ? 'rgba(96, 165, 250, 0.18)' : 'rgba(255, 255, 255, 0.24)'
              }
            />
          ) : (
            <View
              style={[
                styles.lensIdle,
                {
                  backgroundColor: dark
                    ? 'rgba(147, 197, 253, 0.16)'
                    : 'rgba(37, 99, 235, 0.11)',
                  borderColor: dark
                    ? 'rgba(147, 197, 253, 0.22)'
                    : 'rgba(37, 99, 235, 0.16)',
                },
              ]}
            />
          )}
        </Animated.View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  surface: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 8,
    height: 64,
    zIndex: 20,
    borderRadius: 32,
  },
  barRim: {
    borderRadius: 32,
    borderWidth: 1.5,
  },
  content: {
    flex: 1,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  lensHolder: {
    position: 'absolute',
    left: 20,
    height: 76,
    zIndex: 25,
    borderRadius: 38,
  },
  lensGlass: {
    flex: 1,
    borderRadius: 38,
  },
  lensIdle: {
    flex: 1,
    marginVertical: 8,
    borderRadius: 30,
    borderWidth: 1,
  },
  lensShadowLight: {
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 14,
    elevation: 10,
  },
  lensShadowDark: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 12,
  },
  glassTintOverlay: {
    borderRadius: 32,
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1.5,
    borderRadius: 999,
  },
  fallback: {
    position: 'absolute',
    left: 20,
    right: 20,
    bottom: 8,
    height: 64,
    zIndex: 20,
    borderRadius: 32,
    borderWidth: 1.2,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  shadowLight: {
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
    elevation: 8,
  },
  shadowDark: {
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.42,
    shadowRadius: 20,
    elevation: 10,
  },
});
