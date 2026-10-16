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
import { SafeAreaView } from 'react-native-safe-area-context';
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
          onPress={onBack}
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.pressed,
          ]}
        >
          <AppIcon name="left" color={colors.primary} />
        </Pressable>
      ) : null}
      <View style={styles.heading}>
        <Text style={[styles.title, onBack && styles.detailTitle]}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {onLock ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="锁定密码库"
          onPress={onLock}
          style={({ pressed }) => [
            styles.iconButton,
            pressed && styles.pressed,
          ]}
        >
          <AppIcon name="lock" size={25} color={colors.primary} />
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
    </Modal>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1, backgroundColor: colors.bg },
  grow: { flex: 1 },
  header: {
    paddingHorizontal: pageInset,
    paddingTop: 40,
    paddingBottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailHeader: { paddingTop: 14, paddingBottom: 14, paddingLeft: 8 },
  heading: { flex: 1, gap: 6 },
  title: { fontSize: 28, lineHeight: 38, fontWeight: '800', color: colors.ink },
  detailTitle: { fontSize: 22, lineHeight: 31, fontWeight: '700' },
  subtitle: { fontSize: 14, lineHeight: 22, color: colors.muted },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: pageInset,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  pressed: { opacity: 0.6 },
});
