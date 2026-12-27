import React, { useMemo } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { QmLiquidGlassView } from './QmLiquidGlassView';

export function railLensStyle(dark: boolean) {
  return dark ? styles.dark : styles.light;
}

type Props = {
  x: Animated.Value | Animated.AnimatedInterpolation<number>;
  width: number;
  height: number;
  railWidth: number;
  dark: boolean;
  showEdge?: boolean;
};

// The moving holder clips the stationary rail. Move the sampler back into
// lens coordinates so it always reads the content directly below the finger.
export function RailLens({ x, width, height, railWidth, dark, showEdge = true }: Props) {
  const offset = useMemo(() => Animated.multiply(x, -1), [x]);
  const inset = Math.round(height / 9);
  const innerHeight = height - inset * 2;
  const capInset = inset / 2;
  const radius = height / 2;
  return (
    <>
      <Animated.View
        collapsable={false}
        style={[
          styles.window,
          {
            left: capInset,
            width: railWidth - capInset * 2,
            top: inset,
            height: innerHeight,
            borderRadius: innerHeight / 2,
            transform: [{ translateX: offset }],
          },
        ]}
      >
        <Animated.View
          collapsable={false}
          style={{
            width,
            height,
            left: -capInset,
            top: -inset,
            transform: [{ translateX: x }],
          }}
        >
          <QmLiquidGlassView
            pointerEvents="none"
            glassRole="lens"
            style={{ flex: 1, borderRadius: radius }}
            targetDepth={3}
            cornerRadius={radius}
            tintColorRed={dark ? 0.25 : 1}
            tintColorGreen={dark ? 0.42 : 1}
            tintColorBlue={dark ? 0.75 : 1}
            fallbackColor={
              dark ? 'rgba(96, 165, 250, 0.18)' : 'rgba(255, 255, 255, 0.24)'
            }
          />
        </Animated.View>
      </Animated.View>
      {showEdge ? <View style={[styles.edge, { borderRadius: radius }]} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  light: {
    overflow: 'hidden',
    backgroundColor: 'rgba(250,247,249,0.88)',
    boxShadow: '0 4px 10px rgba(15,23,42,0.17), 0 0 1px rgba(30,41,59,0.32)',
  },
  dark: {
    overflow: 'hidden',
    backgroundColor: 'rgba(18,26,42,0.82)',
    boxShadow: '0 4px 12px rgba(0,0,0,0.48), 0 0 1px rgba(255,255,255,0.6)',
  },
  window: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(120,130,150,0.38)',
  },
  edge: {
    ...StyleSheet.absoluteFill,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.32)',
    borderTopColor: 'rgba(255,255,255,0.82)',
    borderBottomColor: 'rgba(255,255,255,0.62)',
  },
});
