// src/prism/SegmentedControl.tsx
// 分段控件：胶囊容器 + 弹簧滑动的选中拇指。

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismSegmentOption<T extends string | number = string> {
  label: string;
  value: T;
  icon?: React.ReactNode;
  disabled?: boolean;
  accessibilityLabel?: string;
}

export interface PrismSegmentedControlProps<T extends string | number = string> {
  options: ReadonlyArray<PrismSegmentOption<T>>;
  value: T;
  onChange?: (value: T) => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismSegmentedControl<T extends string | number = string>({
  options,
  value,
  onChange,
  disabled = false,
  accessibilityLabel,
  style,
  testID,
}: PrismSegmentedControlProps<T>) {
  const { scheme, radii, motion } = usePrismTheme();
  const [containerWidth, setContainerWidth] = useState(0);
  const selectedIndex = Math.max(
    0,
    options.findIndex(option => option.value === value),
  );
  const position = useRef(new Animated.Value(selectedIndex)).current;
  const optionsKey = options.map(option => String(option.value)).join('|');

  useEffect(() => {
    if (motion.reduceMotion) {
      position.setValue(selectedIndex);
      return;
    }
    Animated.spring(position, {
      toValue: selectedIndex,
      useNativeDriver: true,
      damping: 20,
      stiffness: 260,
      mass: 0.8,
    }).start();
  }, [motion.reduceMotion, position, selectedIndex, optionsKey]);

  const segmentWidth = useMemo(() => {
    if (containerWidth <= 0 || options.length === 0) {
      return 0;
    }
    return (containerWidth - PADDING * 2) / options.length;
  }, [containerWidth, options.length]);

  const handleLayout = (event: LayoutChangeEvent) => {
    setContainerWidth(event.nativeEvent.layout.width);
  };

  const thumbBackground = scheme.surfaceBright;
  const containerBackground = scheme.surfaceContainerHighest;

  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      onLayout={handleLayout}
      style={[
        styles.container,
        {
          backgroundColor: containerBackground,
          borderRadius: radii.full,
          opacity: disabled ? 0.45 : 1,
        },
        style,
      ]}
    >
      {segmentWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            {
              width: segmentWidth,
              backgroundColor: thumbBackground,
              borderRadius: radii.full,
              borderColor: scheme.outlineVariant,
              transform: [
                {
                  translateX: position.interpolate({
                    inputRange: [0, Math.max(1, options.length - 1)],
                    outputRange: [0, segmentWidth * (options.length - 1)],
                  }),
                },
              ],
            },
          ]}
        />
      ) : null}
      {options.map(option => {
        const selected = option.value === value;
        const itemDisabled = disabled || option.disabled;
        return (
          <Pressable
            key={String(option.value)}
            accessibilityRole="tab"
            accessibilityLabel={option.accessibilityLabel ?? option.label}
            accessibilityState={{ selected, disabled: itemDisabled }}
            disabled={itemDisabled}
            onPress={() => {
              if (!selected) {
                onChange?.(option.value);
              }
            }}
            style={({ pressed }) => [styles.segment, !selected && pressed && { opacity: 0.65 }]}
          >
            {option.icon}
            <PrismText
              numberOfLines={1}
              variant="subhead"
              weight={selected ? '600' : '500'}
              color={selected ? scheme.onSurface : scheme.onSurfaceVariant}
            >
              {option.label}
            </PrismText>
          </Pressable>
        );
      })}
    </View>
  );
}

const PADDING = 3;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    padding: PADDING,
    position: 'relative',
    minHeight: 40,
  },
  thumb: {
    position: 'absolute',
    top: PADDING,
    bottom: PADDING,
    left: PADDING,
    borderWidth: StyleSheet.hairlineWidth,
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  segment: {
    flex: 1,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    zIndex: 1,
  },
});
