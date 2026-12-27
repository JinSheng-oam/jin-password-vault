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
import { colors, pageInset, useTheme } from './theme';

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
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass' && !onBack;
  const glassHeaderBg = currentTheme.dark
    ? 'rgba(10, 15, 29, 0.72)'
    : 'rgba(246, 249, 253, 0.78)';

  const glassBtnBg = currentTheme.dark
    ? 'rgba(51, 65, 85, 0.68)'
    : 'rgba(23, 52, 91, 0.08)';
  const glassBtnBorder = currentTheme.dark
    ? 'rgba(191, 219, 254, 0.34)'
    : 'rgba(23, 52, 91, 0.22)';

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: isGlass ? glassHeaderBg : c.surface,
          borderColor: isGlass ? glassBtnBorder : c.line,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
        onBack && styles.detailHeader,
      ]}
    >
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={4}
          onPress={onBack}
          style={({ pressed }) => [
            styles.iconButton,
            {
              backgroundColor: currentTheme.dark ? 'rgba(51, 65, 85, 0.62)' : '#EAF0F8',
              borderColor: currentTheme.dark ? 'rgba(166, 200, 255, 0.32)' : 'rgba(25, 52, 80, 0.22)',
            },
            pressed && styles.pressed,
          ]}
        >
          <AppIcon name="left" size={20} color={c.primary} />
        </Pressable>
      ) : null}
      <View style={styles.heading}>
        <View style={styles.titleRow}>
          <Text
            accessibilityRole="header"
            style={[styles.title, { color: c.ink }, onBack && styles.detailTitle]}
          >
            {title}
          </Text>
          {subtitle ? (
            <View
              style={[
                styles.subtitleBadge,
                {
                  backgroundColor: isGlass ? glassBtnBg : c.favorite,
                  borderColor: isGlass ? glassBtnBorder : c.favoriteBorder,
                },
              ]}
            >
              <Text style={[styles.subtitle, { color: c.primary }]}>{subtitle}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {onLock ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="锁定密码库"
          hitSlop={6}
          onPress={onLock}
          style={({ pressed }) => [
            styles.iconButton,
            {
              backgroundColor: isGlass
                ? glassBtnBg
                : currentTheme.dark
                ? 'rgba(51, 65, 85, 0.62)'
                : '#EAF0F8',
              borderColor: isGlass
                ? glassBtnBorder
                : currentTheme.dark
                ? 'rgba(166, 200, 255, 0.32)'
                : 'rgba(25, 52, 80, 0.22)',
              borderRadius: isGlass ? 18 : 12,
              width: isGlass ? 36 : 40,
              height: isGlass ? 36 : 40,
            },
            pressed && styles.pressed,
          ]}
        >
          <AppIcon name="lock" size={18} color={c.primary} />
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
  const { currentTheme } = useTheme();
  const bg = currentTheme.colors.background;
  return (
    <Modal
      visible
      animationType={currentTheme.motion.springEnabled ? 'slide' : 'none'}
      onRequestClose={close}
    >
      <SafeAreaProvider>
        <KeyboardAvoidingView
          style={[styles.full, { backgroundColor: bg }]}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <SafeAreaView style={[styles.full, { backgroundColor: bg }]} onTouchStart={onInteract}>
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
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailHeader: { paddingTop: 12, paddingBottom: 12, paddingLeft: 14 },
  heading: { flex: 1, justifyContent: 'center' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 24, lineHeight: 32, fontWeight: '800', color: colors.ink },
  detailTitle: { fontSize: 19, lineHeight: 27, fontWeight: '700' },
  subtitleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  subtitle: { fontSize: 12, lineHeight: 16, fontWeight: '700', color: colors.muted },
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
