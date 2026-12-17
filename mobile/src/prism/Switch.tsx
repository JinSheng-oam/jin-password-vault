// src/prism/Switch.tsx
// iOS 风格开关：胶囊轨道 + 带回弹的拇指。

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { usePrismTheme } from './theme';

export const SWITCH_TRACK_WIDTH = 52;
export const SWITCH_TRACK_HEIGHT = 32;
const THUMB_SIZE = 24;
const INSET = 4;
const TRAVEL = SWITCH_TRACK_WIDTH - THUMB_SIZE - INSET * 2;

export interface PrismSwitchProps {
  value: boolean;
  onChanged?: (value: boolean) => void;
  /** React Native Switch 风格别名，便于从系统 Switch 平滑迁移。 */
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismSwitch({
  value,
  onChanged,
  onValueChange,
  disabled = false,
  accessibilityLabel,
  style,
  testID,
}: PrismSwitchProps) {
  const { scheme, motion } = usePrismTheme();
  const progress = useRef(new Animated.Value(value ? 1 : 0)).current;
  const press = useRef(new Animated.Value(0)).current;
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    if (motion.reduceMotion) {
      progress.setValue(value ? 1 : 0);
      return;
    }
    Animated.spring(progress, {
      toValue: value ? 1 : 0,
      useNativeDriver: false,
      damping: 16,
      stiffness: 220,
      mass: 0.8,
    }).start();
  }, [motion.reduceMotion, progress, value]);

  useEffect(() => {
    Animated.timing(press, {
      toValue: pressed ? 1 : 0,
      duration: motion.fast,
      useNativeDriver: false,
    }).start();
  }, [motion.fast, press, pressed]);

  const offTrack = scheme.surfaceContainerHighest;
  const onTrack = scheme.primary;
  const trackColor = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [offTrack, onTrack],
  });
  const borderColor = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [scheme.outlineVariant, onTrack],
  });
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, TRAVEL],
  });
  const thumbScale = press.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.12],
  });

  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      onPress={() => {
        const next = !value;
        onChanged?.(next);
        onValueChange?.(next);
      }}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={[styles.hitArea, disabled && styles.disabled, style]}
    >
      <Animated.View
        style={[styles.track, { backgroundColor: trackColor, borderColor }]}
      >
        <Animated.View
          style={[
            styles.thumb,
            {
              backgroundColor: scheme.surfaceBright,
              transform: [{ translateX }, { scale: thumbScale }],
            },
          ]}
        />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hitArea: {
    minHeight: 44,
    justifyContent: 'center',
  },
  track: {
    width: SWITCH_TRACK_WIDTH,
    height: SWITCH_TRACK_HEIGHT,
    borderRadius: SWITCH_TRACK_HEIGHT / 2,
    borderWidth: StyleSheet.hairlineWidth,
    padding: INSET,
    justifyContent: 'center',
  },
  thumb: {
    width: THUMB_SIZE,
    height: THUMB_SIZE,
    borderRadius: THUMB_SIZE / 2,
    elevation: 2,
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
  },
  disabled: {
    opacity: 0.45,
  },
});
