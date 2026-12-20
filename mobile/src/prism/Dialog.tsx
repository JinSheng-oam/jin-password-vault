// src/prism/Dialog.tsx
// 模态对话框：淡入遮罩 + 居中圆角卡片。

import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { PrismButton, type PrismButtonVariant } from './Button';
import { withAlpha } from './color';
import { PrismText } from './PrismText';
import { usePrismTheme } from './theme';

export interface PrismDialogAction {
  label: string;
  onPress: () => void;
  variant?: PrismButtonVariant;
  disabled?: boolean;
  testID?: string;
}

export interface PrismDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  children?: React.ReactNode;
  actions?: PrismDialogAction[];
  onRequestClose: () => void;
  dismissOnBackdropPress?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function PrismDialog({
  visible,
  title,
  message,
  children,
  actions,
  onRequestClose,
  dismissOnBackdropPress = true,
  style,
  testID,
}: PrismDialogProps) {
  const { scheme, radii, spacing } = usePrismTheme();
  const resolvedActions: PrismDialogAction[] = actions ?? [
    { label: '好的', onPress: onRequestClose, variant: 'filled' },
  ];
  const cardBackground =
    scheme.brightness === 'dark'
      ? scheme.surfaceContainerHigh
      : scheme.surfaceBright;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onRequestClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={[
          styles.overlay,
          {
            padding: spacing.xxl,
            backgroundColor: withAlpha(scheme.scrim, 0.42),
          },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityRole={dismissOnBackdropPress ? 'button' : undefined}
          accessibilityLabel={dismissOnBackdropPress ? '关闭对话框' : undefined}
          accessible={dismissOnBackdropPress}
          disabled={!dismissOnBackdropPress}
          onPress={dismissOnBackdropPress ? onRequestClose : undefined}
        />
        <View
          testID={testID}
          accessibilityViewIsModal
          style={[
            {
              width: '100%',
              maxWidth: 380,
              maxHeight: '86%',
              backgroundColor: cardBackground,
              borderRadius: radii.sheet,
              padding: spacing.xxl,
              gap: spacing.md,
              shadowColor: scheme.shadow,
              shadowOpacity: 0.22,
              shadowRadius: 24,
              shadowOffset: { width: 0, height: 12 },
              elevation: 12,
            },
            style,
          ]}
        >
          <PrismText variant="title" align="center">
            {title}
          </PrismText>
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: spacing.md }}
          >
            {message ? (
              <PrismText
                variant="callout"
                color={scheme.onSurfaceVariant}
                align="center"
              >
                {message}
              </PrismText>
            ) : null}
            {children}
          </ScrollView>
          <View style={[styles.actions, { marginTop: spacing.sm }]}>
            {resolvedActions.map((action, index) => (
              <PrismButton
                key={`${action.label}-${index}`}
                testID={action.testID}
                title={action.label}
                onPress={action.onPress}
                variant={action.variant ?? 'plain'}
                disabled={action.disabled}
                size="medium"
              />
            ))}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
});
