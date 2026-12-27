import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import { useTheme } from './theme';

const TRACK_WIDTH = 52;
const TRACK_HEIGHT = 32;
const THUMB = 28;
const LENS = 40;
const INSET = 2;
const TRAVEL = TRACK_WIDTH - THUMB - INSET * 2;

export interface GlassSwitchProps {
  value: boolean;
  onChanged?: (next: boolean) => void;
  /** React Native Switch / Prism 兼容别名 */
  onValueChange?: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function GlassSwitch({
  value,
  onChanged,
  onValueChange,
  disabled = false,
  accessibilityLabel,
  style,
  testID,
}: GlassSwitchProps) {
  const { currentTheme, preferences } = useTheme();
  const dark = currentTheme.dark;
  const glass = currentTheme.id === 'liquid-glass';
  const opaque = !glass || preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const reduceMotion = !currentTheme.motion.springEnabled;
  const c = currentTheme.colors;

  const [pressing, setPressing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [boost, setBoost] = useState(false);
  const interacting = (pressing || dragging || boost) && !disabled;

  const progress = useRef(new Animated.Value(value ? 1 : 0)).current;
  const thumbScale = useRef(new Animated.Value(THUMB / LENS)).current;
  const valueRef = useRef(value);
  valueRef.current = value;
  const dragStartRef = useRef(0);
  const boostTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pulseGlass = () => {
    setBoost(true);
    if (boostTimerRef.current) clearTimeout(boostTimerRef.current);
    boostTimerRef.current = setTimeout(() => setBoost(false), 360);
  };

  useEffect(() => {
    return () => {
      if (boostTimerRef.current) clearTimeout(boostTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (dragging) return;
    if (reduceMotion) {
      progress.setValue(value ? 1 : 0);
      return;
    }
    Animated.spring(progress, {
      toValue: value ? 1 : 0,
      useNativeDriver: false,
      damping: 16,
      stiffness: 240,
      mass: 0.75,
    }).start();
  }, [dragging, progress, reduceMotion, value]);

  useEffect(() => {
    if (reduceMotion) {
      thumbScale.setValue(interacting && !opaque ? 1 : THUMB / LENS);
      return;
    }
    Animated.spring(thumbScale, {
      toValue: interacting && !opaque ? 1 : THUMB / LENS,
      useNativeDriver: false,
      damping: 20,
      stiffness: 320,
      mass: 0.7,
    }).start();
  }, [interacting, opaque, reduceMotion, thumbScale]);

  const emit = (next: boolean) => {
    pulseGlass();
    onChanged?.(next);
    onValueChange?.(next);
  };

  const emitRef = useRef(emit);
  emitRef.current = emit;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          !disabled && Math.abs(g.dx) > 4 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: () => {
          dragStartRef.current = (valueRef.current ? 1 : 0) * TRAVEL;
          progress.stopAnimation();
          setDragging(true);
        },
        onPanResponderMove: (_, g) => {
          const nextX = Math.max(
            0,
            Math.min(TRAVEL, dragStartRef.current + g.dx),
          );
          // progress 是 0..1 的归一化进度，不能直接写入像素值
          progress.setValue(nextX / TRAVEL);
        },
        onPanResponderRelease: (_, g) => {
          const projected = Math.max(
            0,
            Math.min(TRAVEL, dragStartRef.current + g.dx + g.vx * TRAVEL * 0.6),
          );
          const nextValue = projected >= TRAVEL / 2;
          setPressing(false);
          setDragging(false);
          Animated.spring(progress, {
            toValue: nextValue ? 1 : 0,
            useNativeDriver: false,
            damping: 16,
            stiffness: 240,
            mass: 0.75,
          }).start();
          if (nextValue !== valueRef.current) {
            emitRef.current(nextValue);
          } else {
            pulseGlass();
          }
        },
        onPanResponderTerminate: () => {
          setPressing(false);
          setDragging(false);
          Animated.spring(progress, {
            toValue: valueRef.current ? 1 : 0,
            useNativeDriver: false,
            damping: 16,
            stiffness: 240,
            mass: 0.75,
          }).start();
        },
      }),
    [disabled, progress],
  );

  const trackColor = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [
      !glass ? c.line : dark ? 'rgba(120, 120, 128, 0.42)' : 'rgba(120, 120, 128, 0.34)',
      !glass ? c.primary : dark ? '#3B82F6' : '#3984FF',
    ],
    extrapolate: 'clamp',
  });
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, TRAVEL],
    extrapolate: 'clamp',
  });
  const railOffset = Animated.multiply(translateX, -1);
  const glassOn = interacting && !opaque;
  const stretch = glassOn
    ? progress.interpolate({
        inputRange: [0, 0.5, 1],
        outputRange: [1, 1.16, 1],
        extrapolate: 'clamp',
      })
    : 1;

  return (
    <View
      {...panResponder.panHandlers}
      style={[{ opacity: disabled ? 0.45 : 1 }, style]}
    >
      <Pressable
        testID={testID}
        accessibilityRole="switch"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ checked: value, disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={() => emit(!value)}
        onPressIn={() => setPressing(true)}
        onPressOut={() => setPressing(false)}
      >
        <View style={styles.frame} collapsable={false}>
          {/* Include the space beyond the track so the lens can sample its ends. */}
          <View collapsable={false} pointerEvents="none" style={styles.source}>
            <Animated.View
              style={[styles.track, { backgroundColor: trackColor }]}
            />
          </View>
          <Animated.View
            collapsable={false}
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                transform: [
                  { translateX },
                  { scale: thumbScale },
                  { scaleX: stretch },
                ],
              },
              glass && dark && styles.darkShadow,
              !glass && {boxShadow: []},
              glassOn && {
                backgroundColor: dark
                  ? 'rgba(30,42,60,0.91)'
                  : 'rgba(255,255,255,0.94)',
              },
            ]}
          >
            {glassOn ? (
              <View style={styles.shell} collapsable={false}>
                {/* Keep the inner rail fixed in track coordinates as the lens moves. */}
                <Animated.View
                  collapsable={false}
                  style={[
                    styles.innerRail,
                    {
                      backgroundColor: trackColor,
                      transform: [{ translateX: railOffset }],
                    },
                  ]}
                >
                  <Animated.View
                    collapsable={false}
                    style={{
                      width: LENS,
                      height: LENS,
                      left: -8,
                      top: -8,
                      transform: [{ translateX }],
                    }}
                  >
                    <QmLiquidGlassView
                      glassRole="lens"
                      targetDepth={4}
                      style={styles.lens}
                      cornerRadius={LENS / 2}
                      tintColorRed={1}
                      tintColorGreen={1}
                      tintColorBlue={1}
                      fallbackColor="transparent"
                    />
                  </Animated.View>
                </Animated.View>
                <View style={styles.rim} />
              </View>
            ) : (
              <View style={[styles.solid, !glass && {
                backgroundColor: value ? c.onPrimary : c.muted,
                transform: [{scale: value ? 0.86 : 0.6}],
              }]} />
            )}
            {glass && !glassOn && <View style={styles.rim} />}
          </Animated.View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: TRACK_WIDTH, height: TRACK_HEIGHT },
  source: { position: 'absolute', top: -10, left: -10, padding: 10 },
  track: {
    width: TRACK_WIDTH,
    height: TRACK_HEIGHT,
    borderRadius: TRACK_HEIGHT / 2,
  },
  thumb: {
    position: 'absolute',
    left: INSET + (THUMB - LENS) / 2,
    top: (TRACK_HEIGHT - LENS) / 2,
    width: LENS,
    height: LENS,
    borderRadius: LENS / 2,
    boxShadow: '0 3px 6px rgba(15,23,42,0.16), 0 0 1px rgba(15,23,42,0.18)',
  },
  darkShadow: { boxShadow: '0 3px 8px rgba(0,0,0,0.44)' },
  solid: { flex: 1, borderRadius: LENS / 2, backgroundColor: '#FAFCFF' },
  shell: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: LENS / 2,
  },
  innerRail: {
    position: 'absolute',
    top: 8,
    left: 8,
    width: TRACK_WIDTH - 8,
    height: 24,
    overflow: 'hidden',
    borderRadius: 12,
  },
  lens: { flex: 1, borderRadius: LENS / 2 },
  rim: {
    ...StyleSheet.absoluteFill,
    borderRadius: LENS / 2,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.46)',
    borderTopColor: 'rgba(255,255,255,0.92)',
    borderBottomColor: 'rgba(255,255,255,0.72)',
  },
});
