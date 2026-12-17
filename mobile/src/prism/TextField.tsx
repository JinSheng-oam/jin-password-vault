// src/prism/TextField.tsx
// 输入框：圆角容器 + 聚焦/错误描边 + 标签与辅助文案。

import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismTextFieldProps
  extends Omit<TextInputProps, 'style'> {
  label?: string;
  helper?: string;
  error?: string;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  inputStyle?: TextInputProps['style'];
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  testID?: string;
}

export function PrismTextField({
  label,
  helper,
  error,
  leading,
  trailing,
  containerStyle,
  inputStyle,
  inputRef,
  editable = true,
  onFocus,
  onBlur,
  placeholderTextColor,
  accessibilityLabel,
  testID,
  ...rest
}: PrismTextFieldProps) {
  const { scheme, radii } = usePrismTheme();
    const [focused, setFocused] = useState(false);
    const borderColor = error
      ? scheme.error
      : focused
      ? scheme.primary
      : scheme.outlineVariant;

    return (
      <View style={containerStyle}>
        {label ? (
          <PrismText
            variant="footnote"
            weight="600"
            color={error ? scheme.error : scheme.onSurfaceVariant}
            style={{ marginBottom: 6, marginLeft: 2 }}
          >
            {label}
          </PrismText>
        ) : null}
        <View
          style={[
            styles.field,
            {
              backgroundColor: scheme.surfaceContainerLow,
              borderColor,
              borderWidth: focused || error ? 1.5 : 1,
              borderRadius: radii.md,
              opacity: editable ? 1 : 0.55,
            },
          ]}
        >
          {leading ? <View style={styles.slot}>{leading}</View> : null}
          <TextInput
            ref={inputRef}
            testID={testID}
            accessibilityLabel={accessibilityLabel ?? label}
            editable={editable}
            placeholderTextColor={placeholderTextColor ?? scheme.outline}
            selectionColor={scheme.primary}
            cursorColor={scheme.primary}
            {...rest}
            onFocus={event => {
              setFocused(true);
              onFocus?.(event);
            }}
            onBlur={event => {
              setFocused(false);
              onBlur?.(event);
            }}
            style={[
              styles.input,
              { color: scheme.onSurface },
              inputStyle,
            ]}
          />
          {trailing ? <View style={styles.slot}>{trailing}</View> : null}
        </View>
        {error || helper ? (
          <PrismText
            variant="footnote"
            color={error ? scheme.error : scheme.onSurfaceVariant}
            style={{ marginTop: 6, marginLeft: 2 }}
          >
            {error ?? helper}
          </PrismText>
        ) : null}
      </View>
    );
}

export interface PrismSearchFieldProps
  extends Omit<PrismTextFieldProps, 'leading' | 'label'> {
  onClear?: () => void;
}

export function PrismSearchField({
  value,
  onClear,
  ...rest
}: PrismSearchFieldProps) {
  const { scheme } = usePrismTheme();
  const showClear = typeof value === 'string' && value.length > 0 && !!onClear;
  return (
    <PrismTextField
      value={value}
      leading={
        <PrismText variant="callout" color={scheme.onSurfaceVariant}>
          ⌕
        </PrismText>
      }
      trailing={
        showClear ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清空搜索"
            hitSlop={10}
            onPress={onClear}
          >
            <PrismText variant="callout" color={scheme.onSurfaceVariant}>
              ✕
            </PrismText>
          </Pressable>
        ) : undefined
      }
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 14,
    gap: 8,
  },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 11,
    paddingHorizontal: 0,
    minHeight: 44,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
