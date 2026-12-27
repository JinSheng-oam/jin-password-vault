// @refresh reset
// Recreate gesture and animation state together when editing this control.
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { RailLens, railLensStyle } from './RailLens';
import { feedback } from './feedback';
import { useTheme } from './theme';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  accessibilityLabel?: string;
}

interface LiquidGlassSegmentedControlProps<T extends string | number> {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  isGlass: boolean;
  dark: boolean;
  opaque?: boolean;
  enhanced?: boolean;
  primaryColor?: string;
}

/**
 * Horizontal draggable iOS 26-style Liquid Glass segmented control.
 * Mirrors LiquidGlassNavigation: a frosted translucent track contains all labels,
 * while the floating lens sits above it (`zIndex: 25`). Idle state is shrunk
 * with a simple flat pill; pressing or dragging enlarges the lens and mounts
 * pure-transparent QmLiquidGlassView for real edge refraction & dispersion.
 */
export function LiquidGlassSegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  isGlass,
  dark,
  opaque = false,
  primaryColor = '#2563EB',
}: LiquidGlassSegmentedControlProps<T>) {
  const count = Math.max(1, options.length);
  const currentIndex = Math.max(
    0,
    options.findIndex(item => item.value === value),
  );

  const [trackWidth, setTrackWidth] = useState(0);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const padding = 4;
  const usableWidth = Math.max(0, trackWidth - padding * 2);
  const slotWidth = usableWidth / count;
  const lensWidth = slotWidth > 0 ? Math.max(slotWidth + 6, 62) : 0;

  const lensXForIndex = useCallback(
    (index: number) =>
      padding + index * slotWidth + (slotWidth - lensWidth) / 2,
    [lensWidth, slotWidth],
  );

  const { currentTheme } = useTheme();
  const reduceMotion = !currentTheme.motion.springEnabled;
  const lensX = useRef(new Animated.Value(0)).current;
  const lensScale = useRef(new Animated.Value(0.86)).current;
  const pressingRef = useRef(false);
  const draggingRef = useRef(false);
  const [interacting, setInteracting] = useState(false);

  const syncInteracting = useCallback(() => {
    setInteracting(pressingRef.current || draggingRef.current);
  }, []);

  useEffect(() => {
    if (trackWidth <= 0) return;
    if (reduceMotion) {
      lensX.setValue(lensXForIndex(currentIndex));
      return;
    }
    Animated.spring(lensX, {
      toValue: lensXForIndex(currentIndex),
      useNativeDriver: true,
      damping: 18,
      stiffness: 240,
      mass: 0.75,
    }).start();
  }, [currentIndex, lensX, lensXForIndex, reduceMotion, trackWidth]);

  useEffect(() => {
    if (reduceMotion) {
      lensScale.setValue(interacting ? 1 : 0.94);
      return;
    }
    Animated.spring(lensScale, {
      toValue: interacting ? 1 : 0.86,
      useNativeDriver: true,
      damping: 18,
      stiffness: 300,
      mass: 0.7,
    }).start();
  }, [interacting, lensScale, reduceMotion]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy) * 1.05,
        onMoveShouldSetPanResponderCapture: (_, g) =>
          Math.abs(g.dx) > 5 && Math.abs(g.dx) > Math.abs(g.dy) * 1.05,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          draggingRef.current = true;
          syncInteracting();
          feedback.light();
        },
        onPanResponderMove: (_, g) => {
          if (slotWidth <= 0) return;
          const minX = lensXForIndex(0);
          const maxX = lensXForIndex(count - 1);
          const nextX = Math.max(
            minX,
            Math.min(maxX, lensXForIndex(currentIndex) + g.dx),
          );
          lensX.setValue(nextX);
          const nearest = Math.max(
            0,
            Math.min(
              count - 1,
              Math.round((nextX - minX) / Math.max(1, slotWidth)),
            ),
          );
          setHoverIndex(nearest);
        },
        onPanResponderRelease: (_, g) => {
          draggingRef.current = false;
          setHoverIndex(null);
          syncInteracting();
          if (slotWidth <= 0) return;
          const minX = lensXForIndex(0);
          const maxX = lensXForIndex(count - 1);
          const projected = Math.max(
            minX,
            Math.min(maxX, lensXForIndex(currentIndex) + g.dx + g.vx * 45),
          );
          const targetIdx = Math.max(
            0,
            Math.min(
              count - 1,
              Math.round((projected - minX) / Math.max(1, slotWidth)),
            ),
          );
          const targetOption = options[targetIdx];
          if (targetOption && targetOption.value !== value) {
            feedback.light();
            onChange(targetOption.value);
          } else {
            Animated.spring(lensX, {
              toValue: lensXForIndex(currentIndex),
              useNativeDriver: true,
              damping: 18,
              stiffness: 240,
              mass: 0.75,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          setHoverIndex(null);
          syncInteracting();
          if (trackWidth > 0) {
            Animated.spring(lensX, {
              toValue: lensXForIndex(currentIndex),
              useNativeDriver: true,
              damping: 18,
              stiffness: 240,
              mass: 0.75,
            }).start();
          }
        },
      }),
    [
      count,
      currentIndex,
      lensX,
      lensXForIndex,
      onChange,
      options,
      slotWidth,
      syncInteracting,
      trackWidth,
      value,
    ],
  );

  const glassActive = isGlass && !opaque && interacting;
  const activeIdx = hoverIndex !== null ? hoverIndex : currentIndex;

  return (
    <View
      collapsable={false}
      onLayout={e => setTrackWidth(e.nativeEvent.layout.width)}
      style={styles.wrapper}
    >
      {/* Child 0: Frosted bar containing crisp labels (sampled by floating lens above) */}
      <View
        collapsable={false}
        accessibilityRole="tablist"
        {...panResponder.panHandlers}
        style={[
          styles.track,
          {
            backgroundColor: isGlass
              ? dark
                ? 'rgba(20, 32, 54, 0.62)'
                : 'rgba(241, 245, 249, 0.88)'
              : dark
              ? 'rgba(30, 41, 59, 0.9)'
              : '#F1F5F9',
            borderColor: isGlass
              ? dark
                ? 'rgba(191, 219, 254, 0.30)'
                : 'rgba(148, 163, 184, 0.36)'
              : dark
              ? 'rgba(148, 163, 184, 0.25)'
              : '#CBD5E1',
          },
        ]}
      >
        {options.map((option, idx) => {
          const highlighted = idx === activeIdx;
          return (
            <Pressable
              key={String(option.value)}
              accessibilityRole="tab"
              accessibilityLabel={option.accessibilityLabel || option.label}
              accessibilityState={{ selected: option.value === value }}
              onPressIn={() => {
                pressingRef.current = true;
                syncInteracting();
              }}
              onPressOut={() => {
                pressingRef.current = false;
                syncInteracting();
              }}
              onPress={() => {
                if (option.value !== value) {
                  feedback.light();
                  onChange(option.value);
                }
              }}
              style={[styles.segment, !isGlass && highlighted && {
                backgroundColor: primaryColor, borderRadius: 22,
              }]}
            >
              <Text
                numberOfLines={1}
                ellipsizeMode="tail"
                style={[
                  styles.segmentText,
                  {
                    color: highlighted
                      ? isGlass
                        ? dark
                          ? '#93C5FD'
                          : '#1D4ED8'
                        : currentTheme.colors.onPrimary
                      : dark
                      ? '#CBD5E1'
                      : '#334155',
                    fontWeight: highlighted ? '700' : '600',
                  },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Child 1: Floating lens above the track (identical shader profile to LiquidGlassNavigation) */}
      {isGlass && lensWidth > 0 ? (
        <Animated.View
          collapsable={false}
          pointerEvents="none"
          style={[
            styles.lensHolder,
            glassActive && railLensStyle(dark),
            {
              width: lensWidth,
              transform: [{ translateX: lensX }, { scale: lensScale }],
            },
          ]}
        >
          {glassActive ? (
            <RailLens
              x={lensX}
              width={lensWidth}
              height={60}
              railWidth={trackWidth}
              dark={dark}
            />
          ) : (
            <View
              style={[
                styles.lensIdle,
                {
                  backgroundColor: isGlass
                    ? dark
                      ? 'rgba(147, 197, 253, 0.16)'
                      : 'rgba(37, 99, 235, 0.11)'
                    : dark
                    ? 'rgba(147, 197, 253, 0.18)'
                    : 'rgba(37, 99, 235, 0.13)',
                  borderColor: isGlass
                    ? dark
                      ? 'rgba(147, 197, 253, 0.22)'
                      : 'rgba(37, 99, 235, 0.16)'
                    : dark
                    ? 'rgba(147, 197, 253, 0.30)'
                    : 'rgba(37, 99, 235, 0.24)',
                },
              ]}
            />
          )}
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'relative',
    justifyContent: 'center',
    minHeight: 52,
  },
  track: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 4,
    paddingVertical: 4,
    borderRadius: 26,
    borderWidth: 1,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    paddingVertical: 4,
  },
  segmentText: {
    fontSize: 12.5,
  },
  lensHolder: {
    position: 'absolute',
    left: 0,
    top: -4,
    height: 60,
    borderRadius: 30,
    zIndex: 25,
  },
  lensIdle: {
    flex: 1,
    marginVertical: 7,
    borderRadius: 23,
    borderWidth: 1,
  },
});
