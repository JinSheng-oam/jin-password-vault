import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { AppIcon, type IconName } from './icons';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import { colors, useTheme } from './theme';

const actionIcons: Record<string, IconName> = {
  新增账号: 'plus',
  新增分组: 'plus',
  保存账号: 'check',
  保存分组: 'check',
  生成密码: 'key',
  随机密码: 'key',
  生成规则: 'settings',
  收起规则: 'settings',
  收起生成规则: 'settings',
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
  const { currentTheme, preferences } = useTheme();
  const isGlass = currentTheme.id === 'liquid-glass';
  const isDark = currentTheme.dark;
  const opaque = preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const [pressing, setPressing] = useState(false);
  const scale = useRef(new Animated.Value(isGlass ? 0.95 : 1)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: isGlass ? (pressing ? 1 : 0.95) : 1,
      useNativeDriver: true,
      damping: 18,
      stiffness: 300,
      mass: 0.7,
    }).start();
  }, [isGlass, pressing, scale]);

  const loading = disabled && title.startsWith('正在');
  const symbol = icon || actionIcons[title];
  const glassActive = isGlass && !opaque && pressing && !disabled;
  const color = glassActive
    ? danger
      ? isDark
        ? '#FCA5A5'
        : '#DC2626'
      : secondary
        ? isDark
          ? '#E2E8F0'
          : '#1E3A8A'
        : isDark
          ? '#93C5FD'
          : '#1D4ED8'
    : danger
      ? colors.danger
      : secondary
        ? colors.primary
        : colors.onPrimary;

  if (isGlass) {
    const idleBg = danger
      ? isDark
        ? 'rgba(127, 29, 29, 0.36)'
        : 'rgba(254, 226, 226, 0.85)'
      : selected
        ? isDark
          ? 'rgba(59, 130, 246, 0.28)'
          : 'rgba(219, 234, 254, 0.88)'
        : secondary
          ? isDark
            ? 'rgba(30, 41, 59, 0.66)'
            : 'rgba(255, 255, 255, 0.82)'
          : isDark
            ? '#3B82F6'
            : '#2563EB';
    const borderColor = glassActive
      ? danger
        ? 'rgba(239, 68, 68, 0.36)'
        : isDark
          ? 'rgba(147, 197, 253, 0.40)'
          : 'rgba(148, 163, 184, 0.34)'
      : danger
        ? colors.dangerBorder
        : secondary
          ? isDark
            ? 'rgba(191, 219, 254, 0.24)'
            : 'rgba(148, 163, 184, 0.28)'
          : isDark
            ? 'rgba(191, 219, 254, 0.38)'
            : 'rgba(30, 64, 175, 0.30)';

    return (
      <Animated.View
        collapsable={false}
        style={[
          styles.glassShell,
          { borderColor, transform: [{ scale }] },
          disabled && styles.dim,
        ]}
      >
        <View
          collapsable={false}
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: glassActive
                ? isDark
                  ? 'rgba(30, 58, 138, 0.20)'
                  : 'rgba(241, 245, 249, 0.65)'
                : idleBg,
              borderRadius: 20,
            },
          ]}
        />
        <View collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
          {glassActive ? (
            <QmLiquidGlassView
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              targetDepth={1}
              cornerRadius={20}
              refractionHeight={9}
              refractionOffset={-24}
              blurRadius={6}
              dispersion={0.65}
              tintAlpha={isDark ? 0.14 : 0.10}
              tintColorRed={danger ? 0.95 : isDark ? 0.2 : 1}
              tintColorGreen={danger ? 0.25 : isDark ? 0.35 : 1}
              tintColorBlue={danger ? 0.25 : isDark ? 0.65 : 1}
              fallbackColor={idleBg}
            />
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={title}
          accessibilityState={{ disabled, busy: loading, selected }}
          disabled={disabled}
          onPressIn={() => setPressing(true)}
          onPressOut={() => setPressing(false)}
          onPress={onPress}
          style={styles.glassButtonInner}
        >
          {loading ? (
            <ActivityIndicator size="small" color={color} />
          ) : symbol ? (
            <AppIcon name={symbol} size={16} color={color} />
          ) : null}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.82}
            style={[styles.glassButtonText, { color }]}
          >
            {title}
          </Text>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled, busy: loading, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: danger
            ? colors.dangerSurface
            : selected
              ? currentTheme.colors.primaryContainer
              : secondary
                ? currentTheme.colors.surfaceVariant
                : currentTheme.colors.primary,
          borderColor: danger
            ? colors.dangerBorder
            : selected || !secondary
              ? currentTheme.colors.primary
              : currentTheme.colors.line,
        },
        (pressed || disabled) && styles.dim,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : symbol ? (
        <AppIcon name={symbol} size={16} color={color} />
      ) : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.82}
        style={[styles.glassButtonText, { color }]}
      >
        {title}
      </Text>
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
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: c.ink }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholder={placeholder}
        placeholderTextColor={c.muted}
        style={[
          styles.input,
          {
            color: c.ink,
            borderRadius: isGlass ? 16 : 12,
            borderWidth: 1.2,
            backgroundColor: focused
              ? c.surface
              : currentTheme.dark
                ? 'rgba(30, 41, 59, 0.72)'
                : '#F1F5F9',
            borderColor: focused
              ? c.primary
              : currentTheme.dark
                ? 'rgba(148, 163, 184, 0.36)'
                : '#CBD5E1',
          },
          multiline && styles.multiline,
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
    minHeight: 46,
    borderRadius: 16,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  glassShell: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  glassButtonInner: {
    minHeight: 46,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  glassButtonText: {
    fontSize: 13.5,
    lineHeight: 20,
    fontWeight: '600',
    textAlign: 'center',
    flexShrink: 1,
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
