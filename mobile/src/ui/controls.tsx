import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppIcon, type IconName } from './icons';
import { colors } from './theme';

const actionIcons: Record<string, IconName> = {
  新增账号: 'plus',
  新增分组: 'plus',
  保存账号: 'check',
  保存分组: 'check',
  生成密码: 'key',
  密码生成器: 'key',
  '生成 20 位随机密码': 'key',
  启用生物识别解锁: 'shield',
  停用生物识别: 'shield',
  连接密码库: 'cloud',
  解锁密码库: 'lock',
  '立即同步 / 重试': 'refresh',
  处理冲突: 'warning',
  '重新连接 WebDAV': 'cloud',
  复制用户名: 'copy',
  复制密码: 'copy',
  复制验证码: 'copy',
  复制此历史密码: 'copy',
  显示密码: 'eye',
  隐藏密码: 'eyeOff',
};

export function Button({
  title,
  onPress,
  secondary = false,
  danger = false,
  disabled = false,
  selected = false,
  icon,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  selected?: boolean;
  icon?: IconName;
}) {
  const loading = disabled && title.startsWith('正在');
  const symbol = icon || actionIcons[title];
  const color = danger ? colors.danger : secondary ? colors.primary : '#FFFFFF';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled, busy: loading, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondary,
        danger && styles.danger,
        selected && styles.selected,
        (pressed || disabled) && styles.dim,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : symbol ? (
        <AppIcon name={symbol} size={19} color={color} />
      ) : null}
      <Text style={[styles.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChange,
  secret = false,
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
  multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[styles.input, multiline && styles.multiline]}
        value={value}
        onChangeText={onChange}
        secureTextEntry={secret}
        multiline={multiline}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
        textContentType="none"
      />
    </View>
  );
}

export function SectionHeading({
  title,
  icon,
}: {
  title: string;
  icon: IconName;
}) {
  return (
    <View style={styles.sectionHeading}>
      <AppIcon name={icon} size={21} color={colors.primary} />
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonText: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '600',
    textAlign: 'center',
    flexShrink: 1,
  },
  secondary: { backgroundColor: colors.soft },
  danger: { backgroundColor: colors.dangerSurface },
  selected: { backgroundColor: colors.favorite },
  dim: { opacity: 0.55 },
  field: { gap: 8 },
  label: { fontSize: 14, lineHeight: 21, fontWeight: '600', color: colors.ink },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.soft,
    fontSize: 16,
    lineHeight: 24,
    color: colors.ink,
  },
  multiline: { minHeight: 112, textAlignVertical: 'top' },
  sectionHeading: { flexDirection: 'row', gap: 9, alignItems: 'center' },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 27,
    fontWeight: '700',
    color: colors.ink,
  },
});
