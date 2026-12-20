// src/prism/Chip.tsx
// 胶囊筛选标签。

import React from 'react';
import {
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismChipProps {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: React.ReactNode;
  disabled?: boolean;
  accent?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismChip({
  label,
  selected = false,
  onPress,
  icon,
  disabled = false,
  accent = false,
  accessibilityLabel,
  style,
  testID,
}: PrismChipProps) {
  const { scheme, radii } = usePrismTheme();
  const active = selected || accent;
  const backgroundColor = active
    ? scheme.primary
    : scheme.surfaceContainerHigh;
  const foreground = active ? scheme.onPrimary : scheme.onSurface;
  const borderColor = active ? scheme.primary : scheme.outlineVariant;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: active, disabled }}
      hitSlop={4}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor,
          borderColor,
          borderRadius: radii.full,
          opacity: disabled ? 0.45 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      {icon}
      <PrismText variant="subhead" weight="600" color={foreground} numberOfLines={1}>
        {label}
      </PrismText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
});
