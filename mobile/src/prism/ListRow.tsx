// src/prism/ListRow.tsx
// iOS 风格分组列表：圆角卡片 + 内缩分隔线 + 可点击行。

import React from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import { withAlpha } from './color';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismListRowProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  leading?: React.ReactNode;
  trailing?: React.ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismListRow({
  title,
  subtitle,
  leading,
  trailing,
  chevron = false,
  onPress,
  destructive = false,
  disabled = false,
  accessibilityLabel,
  style,
  testID,
}: PrismListRowProps) {
  const { scheme, spacing } = usePrismTheme();
  const titleColor = destructive ? scheme.error : scheme.onSurface;
  const titleText = typeof title === 'string' ? title : undefined;

  const content = (
    <>
      {leading ? <View style={styles.leading}>{leading}</View> : null}
      <View style={styles.textColumn}>
        {typeof title === 'string' ? (
          <PrismText variant="headline" color={titleColor} numberOfLines={2}>
            {title}
          </PrismText>
        ) : (
          title
        )}
        {subtitle ? (
          typeof subtitle === 'string' ? (
            <PrismText
              variant="footnote"
              color={scheme.onSurfaceVariant}
              numberOfLines={2}
              style={{ marginTop: 2 }}
            >
              {subtitle}
            </PrismText>
          ) : (
            subtitle
          )
        ) : null}
      </View>
      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      {chevron ? (
        <PrismText
          variant="title"
          color={scheme.outline}
          style={styles.chevron}
          allowFontScaling={false}
        >
          ›
        </PrismText>
      ) : null}
    </>
  );

  if (!onPress) {
    return (
      <View
        testID={testID}
        style={[
          styles.row,
          { paddingHorizontal: spacing.lg, minHeight: 52 },
          disabled && { opacity: 0.45 },
          style,
        ]}
      >
        {content}
      </View>
    );
  }

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? titleText}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { paddingHorizontal: spacing.lg, minHeight: 52 },
        pressed && { backgroundColor: withAlpha(scheme.primary, 0.07) },
        disabled && { opacity: 0.45 },
        style,
      ]}
    >
      {content}
    </Pressable>
  );
}

export interface PrismGroupedListProps extends Omit<ViewProps, 'style' | 'children'> {
  header?: string;
  footer?: string;
  separatorInset?: number;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function PrismGroupedList({
  header,
  footer,
  separatorInset = 16,
  children,
  style,
  ...rest
}: PrismGroupedListProps) {
  const { scheme, radii, spacing } = usePrismTheme();
  const items = React.Children.toArray(children).filter(Boolean);

  return (
    <View style={style} {...rest}>
      {header ? (
        <PrismText
          variant="footnote"
          color={scheme.onSurfaceVariant}
          style={{
            marginBottom: spacing.sm,
            marginLeft: spacing.md,
            textTransform: 'uppercase',
            letterSpacing: 0.4,
          }}
        >
          {header}
        </PrismText>
      ) : null}
      <View
        style={{
          backgroundColor: scheme.surfaceBright,
          borderRadius: radii.lg,
          overflow: 'hidden',
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: withAlpha(scheme.outlineVariant, 0.7),
        }}
      >
        {items.map((item, index) => (
          <React.Fragment key={index}>
            {item}
            {index < items.length - 1 ? (
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  backgroundColor: scheme.outlineVariant,
                  marginLeft: separatorInset,
                }}
              />
            ) : null}
          </React.Fragment>
        ))}
      </View>
      {footer ? (
        <PrismText
          variant="footnote"
          color={scheme.onSurfaceVariant}
          style={{ marginTop: spacing.sm, marginHorizontal: spacing.md }}
        >
          {footer}
        </PrismText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  leading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  textColumn: {
    flex: 1,
    minWidth: 0,
  },
  trailing: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  chevron: {
    marginLeft: -4,
    marginRight: -2,
  },
});
