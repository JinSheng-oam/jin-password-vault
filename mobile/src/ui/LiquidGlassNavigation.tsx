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
  reduceMotion?: boolean;
  bottomInset: number;
  lensX: Animated.Value | Animated.AnimatedInterpolation<number>;
  lensStretch?: Animated.Value;
  rimLagX?: Animated.Value;
  lensWidth: number;
  railWidth: number;
  interacting?: boolean;
  children: React.ReactNode;
}

/**
 * Floating iOS 26-style Liquid Glass navigation bar + interactive refracting
 * lens indicator powered by QmDeve/AndroidLiquidGlassView.
 * - Outer capsule stays completely stationary and frosted.
 * - Refraction lens stays unskewed/unstretched for crisp pixel-accurate sampling.
 * - Separate translucent bubble rim floats above and applies fluid squash/stretch
 *   and gentle surface-tension lag while dragging.
 */
export function LiquidGlassNavigation({
  quality,
  dark,
  reduceTransparency,
  reduceMotion = false,
  bottomInset,
  lensX,
  lensStretch,
  rimLagX,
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
  const lensScale = useRef(new Animated.Value(expanded ? 1.04 : 0.92)).current;
  const fallbackStretch = useRef(new Animated.Value(0)).current;
  const fallbackLagX = useRef(new Animated.Value(0)).current;
  const activeStretch = lensStretch ?? fallbackStretch;
  const activeLagX = rimLagX ?? fallbackLagX;
  const rimTranslateX = React.useMemo(
    () => Animated.add(x, activeLagX),
    [activeLagX, x],
  );
  const rimScaleX = React.useMemo(
    () => Animated.add(1, activeStretch),
    [activeStretch],
  );
  const rimScaleY = React.useMemo(
    () => Animated.subtract(1, Animated.multiply(activeStretch, 0.5)),
    [activeStretch],
  );

  useEffect(() => {
    if (reduceMotion) {
      Animated.timing(lensScale, {
        toValue: expanded ? 1 : 0.94,
        duration: 120,
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.spring(lensScale, {
      toValue: expanded ? 1.04 : 0.92,
      useNativeDriver: true,
      damping: 14,
      stiffness: 280,
      mass: 0.68,
    }).start();
  }, [expanded, lensScale, reduceMotion]);

  return (
    <>
      {/* Outer capsule stays stationary so only the glass bubble moves and bounces. */}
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
        <>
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
                showEdge={false}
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

          {showLens ? (
            <Animated.View
              collapsable={false}
              pointerEvents="none"
              style={[
                styles.bubbleRim,
                dark ? styles.bubbleRimDark : styles.bubbleRimLight,
                {
                  bottom: bottomInset - 4,
                  width,
                  transform: [
                    { translateX: rimTranslateX },
                    { scale: lensScale },
                    { scaleX: rimScaleX },
                    { scaleY: rimScaleY },
                  ],
                },
              ]}
            />
          ) : null}
        </>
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
  bubbleRim: {
    position: 'absolute',
    left: 20,
    height: 72,
    borderRadius: 36,
    borderWidth: 1.5,
    backgroundColor: 'transparent',
    zIndex: 26,
  },
  bubbleRimLight: {
    borderColor: 'rgba(255,255,255,0.62)',
    borderTopColor: 'rgba(255,255,255,0.96)',
    borderBottomColor: 'rgba(255,255,255,0.82)',
    boxShadow: '0 4px 12px rgba(37,99,235,0.14)',
  },
  bubbleRimDark: {
    borderColor: 'rgba(191,219,254,0.44)',
    borderTopColor: 'rgba(255,255,255,0.82)',
    borderBottomColor: 'rgba(147,197,253,0.52)',
    boxShadow: '0 4px 14px rgba(0,0,0,0.34)',
  },
});
