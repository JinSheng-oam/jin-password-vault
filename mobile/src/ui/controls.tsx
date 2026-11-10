import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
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
  使用生物识别: 'shield',
  启用系统自动填充: 'key',
  密码安全与健康检查: 'shield',
  连接密码库: 'cloud',
  解密并连接: 'cloud',
  扫描电脑配对码: 'search',
  解锁密码库: 'lock',
  '立即同步 / 重试': 'refresh',
  处理冲突: 'warning',
  '重新连接 WebDAV': 'cloud',
  导出离线加密备份: 'copy',
  从离线加密备份恢复: 'folder',
  验证并还原密码库: 'check',
  复制用户名: 'copy',
  复制密码: 'copy',
  复制银行卡号: 'copy',
  '复制 CVV': 'copy',
  复制便签正文: 'copy',
  复制验证码: 'copy',
  复制此历史密码: 'copy',
  显示密码: 'eye',
  隐藏密码: 'eyeOff',
  '显示 CVV': 'eye',
  '隐藏 CVV': 'eyeOff',
  明文查看正文: 'eye',
  遮罩便签正文: 'eyeOff',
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
  const color = danger ? colors.danger : secondary ? colors.primary : colors.onPrimary;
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
        <AppIcon name={symbol} size={18} color={color} />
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
  editable = true,
  placeholder,
  keyboardType,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
  multiline?: boolean;
  editable?: boolean;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        style={[
          styles.input,
          multiline && styles.multiline,
          focused && styles.inputFocused,
        ]}
        value={value}
        editable={editable}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        secureTextEntry={secret}
        multiline={multiline}
        keyboardType={keyboardType}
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
      <View style={styles.sectionIconWrap}>
        <AppIcon name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.primary,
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
  secondary: {
    backgroundColor: colors.soft,
    borderColor: colors.line,
  },
  danger: {
    backgroundColor: colors.dangerSurface,
    borderColor: colors.dangerBorder,
  },
  selected: {
    backgroundColor: colors.favorite,
    borderColor: colors.primary,
  },
  dim: { opacity: 0.6 },
  field: { gap: 7 },
  label: {
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
    color: colors.ink,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.soft,
    fontSize: 15,
    lineHeight: 22,
    color: colors.ink,
  },
  inputFocused: {
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  multiline: { minHeight: 108, textAlignVertical: 'top' },
  sectionHeading: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  sectionIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: colors.favorite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    color: colors.ink,
  },
});
