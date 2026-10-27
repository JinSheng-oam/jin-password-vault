import React, { type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AppIcon } from './icons';
import { colors, pageInset } from './theme';

export function PageHeader({
  title,
  subtitle,
  onBack,
  onLock,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  onLock?: () => void;
}) {
  return (
    <View style={[styles.header, onBack && styles.detailHeader]}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={4}
          onPress={onBack}
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.pressed,
          ]}
        >
          <AppIcon name="left" size={20} color={colors.primary} />
        </Pressable>
      ) : null}
      <View style={styles.heading}>
        <Text
          accessibilityRole="header"
          style={[styles.title, onBack && styles.detailTitle]}
        >
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {onLock ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="锁定密码库"
          hitSlop={4}
          onPress={onLock}
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.pressed,
          ]}
        >
          <AppIcon name="lock" size={21} color={colors.primary} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function ModalScreen({
  title,
  close,
  onInteract,
  children,
}: {
  title: string;
  close: () => void;
  onInteract: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <SafeAreaProvider>
        <KeyboardAvoidingView
          style={styles.full}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <SafeAreaView style={styles.full} onTouchStart={onInteract}>
            <PageHeader title={title} onBack={close} />
            <ScrollView
              style={styles.grow}
              contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              {children}
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.bg },
  grow: { flex: 1 },
  header: {
    paddingHorizontal: pageInset,
    paddingTop: 16,
    paddingBottom: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailHeader: { paddingTop: 12, paddingBottom: 12, paddingLeft: 14 },
  heading: { flex: 1, gap: 3 },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '800', color: colors.ink },
  detailTitle: { fontSize: 19, lineHeight: 27, fontWeight: '700' },
  subtitle: { fontSize: 13, lineHeight: 19, color: colors.muted },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.soft,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: pageInset,
    paddingTop: 16,
    paddingBottom: 36,
    gap: 16,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  pressed: { opacity: 0.6 },
});
