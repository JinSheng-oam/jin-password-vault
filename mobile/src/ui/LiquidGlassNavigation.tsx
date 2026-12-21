// @refresh reset
import { RailLens, railLensStyle } from './RailLens';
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
  railWidth: number;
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
  railWidth,
  interacting = false,
  children,
}: LiquidGlassNavigationProps) {
  const opaque = reduceTransparency || (quality === 'eco' && !interacting);
  const showLens = interacting && !opaque;
  // Extend past the rail caps while keeping the resting pill centered.
  const extra = showLens ? 16 : 0;
  const width = lensWidth + extra * 2;
  const x = React.useMemo(() => Animated.subtract(lensX, extra), [lensX, extra]);
  const expanded = showLens;
  const lensScale = useRef(new Animated.Value(expanded ? 1 : 0.92)).current;

  useEffect(() => {
    Animated.spring(lensScale, {
      toValue: expanded ? 1 : 0.92,
      useNativeDriver: true,
      damping: 18,
      stiffness: 300,
      mass: 0.7,
    }).start();
  }, [expanded, lensScale]);

  return (
    <>
      {/* Keep the rail edges and the space on both sides in the lens source. */}
      <View
        collapsable={false}
        pointerEvents="box-none"
        style={[styles.capture, { bottom: bottomInset - 12 }]}
      >
        {opaque ? (
          <View
            pointerEvents="none"
            style={[
              styles.surface,
              {
                backgroundColor: dark ? '#121C2E' : '#F8FBFF',
              },
            ]}
          />
        ) : (
          <QmLiquidGlassView
            glassRole="surface"
            targetDepth={1}
            pointerEvents="none"
            style={styles.surface}
            cornerRadius={32}
            refractionHeight={12}
            refractionOffset={-32}
            blurRadius={22}
            dispersion={0.18}
            tintAlpha={dark ? 0.22 : 0.24}
            tintColorRed={dark ? 0.12 : 1}
            tintColorGreen={dark ? 0.18 : 1}
            tintColorBlue={dark ? 0.3 : 1}
            fallbackColor={
              dark ? 'rgba(18, 30, 52, 0.72)' : 'rgba(255, 255, 255, 0.65)'
            }
          />
        )}
        <View
          pointerEvents="none"
          style={[
            styles.barRim,
            {
              backgroundColor: dark
                ? 'rgba(40, 56, 78, 0.25)'
                : 'rgba(255, 255, 255, 0.12)',
              borderColor: dark
                ? 'rgba(191, 219, 254, 0.28)'
                : 'rgba(148, 163, 184, 0.24)',
            },
          ]}
        />
        <View style={styles.content}>{children}</View>
      </View>

      {lensWidth > 0 ? (
        <Animated.View
          collapsable={false}
          pointerEvents="none"
          style={[
            styles.lensHolder,
            showLens && railLensStyle(dark),
            {
              bottom: bottomInset - 4,
              width,
              transform: [{ translateX: x }, { scale: lensScale }],
            },
          ]}
        >
          {showLens ? (
            <RailLens
              x={x}
              width={width}
              height={72}
              railWidth={railWidth}
              dark={dark}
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
    left: 12,
    right: 12,
    top: 12,
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
  },
  capture: {
    position: 'absolute',
    left: 8,
    right: 8,
    height: 88,
    padding: 12,
    zIndex: 21,
  },
  barRim: {
    position: 'absolute',
    left: 12,
    right: 12,
    top: 12,
    bottom: 12,
    borderRadius: 32,
    borderWidth: 1,
    boxShadow: '0 5px 14px rgba(15,23,42,0.12)',
  },
  content: {
    flex: 1,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
  lensHolder: {
    position: 'absolute',
    left: 20,
    height: 72,
    zIndex: 25,

    borderRadius: 36,
    overflow: 'hidden',
  },
  lensIdle: {
    flex: 1,
    marginVertical: 7,
    borderRadius: 30,
    borderWidth: 1,
  },
});
