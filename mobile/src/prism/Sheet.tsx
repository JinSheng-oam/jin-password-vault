// src/prism/Sheet.tsx
// 底部面板：顶部大圆角 + 拖拽指示条 + 可滚动内容。

import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { PrismButton } from './Button';
import { withAlpha } from './color';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismSheetProps {
  visible: boolean;
  title?: string;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  onRequestClose: () => void;
  dismissOnBackdropPress?: boolean;
  scrollable?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismSheet({
  visible,
  title,
  children,
  footer,
  onRequestClose,
  dismissOnBackdropPress = true,
  scrollable = true,
  style,
  testID,
}: PrismSheetProps) {
  const { scheme, radii, spacing } = usePrismTheme();
  const sheetBackground =
    scheme.brightness === 'dark'
      ? scheme.surfaceContainerHigh
      : scheme.surfaceBright;

  const body = scrollable ? (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ gap: spacing.lg, paddingBottom: spacing.sm }}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={{ gap: spacing.lg }}>{children}</View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onRequestClose}
    >
      <View style={styles.root}>
        <Pressable
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: withAlpha(scheme.scrim, 0.42) },
          ]}
          accessibilityRole="button"
          accessibilityLabel="关闭面板"
          disabled={!dismissOnBackdropPress}
          onPress={dismissOnBackdropPress ? onRequestClose : undefined}
        />
        <View
          testID={testID}
          accessibilityViewIsModal
          style={[
            {
              backgroundColor: sheetBackground,
              borderTopLeftRadius: radii.sheet,
              borderTopRightRadius: radii.sheet,
              paddingHorizontal: spacing.xl,
              paddingTop: 10,
              paddingBottom: 28,
              maxHeight: '88%',
              gap: spacing.md,
            },
            style,
          ]}
        >
          <View
            style={[
              styles.handle,
              { backgroundColor: scheme.outlineVariant, alignSelf: 'center' },
            ]}
          />
          {title ? (
            <View style={styles.header}>
              <PrismText variant="title" style={{ flex: 1 }}>
                {title}
              </PrismText>
              <PrismButton
                title="关闭"
                variant="plain"
                size="small"
                onPress={onRequestClose}
                accessibilityLabel="关闭面板按钮"
              />
            </View>
          ) : null}
          {body}
          {footer ? <View style={{ gap: spacing.sm }}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  handle: {
    width: 36,
    height: 5,
    borderRadius: 3,
    marginBottom: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
