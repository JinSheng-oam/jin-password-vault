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
  '打开多端同步中心': 'cloud',
  处理冲突: 'warning',
  返回密码库: 'left',
  '重新连接 WebDAV': 'cloud',
  导出离线加密备份: 'copy',
  从离线加密备份恢复: 'folder',
  验证并还原密码库: 'check',
  复制用户名: 'copy',
  复制密码: 'copy',
  复制银行卡号: 'copy',
  '复制 CVV': 'copy',
  复制便签正文: 'copy',
  复制笔记正文: 'copy',
  复制验证码: 'copy',
  复制此历史密码: 'copy',
  显示密码: 'eye',
  隐藏密码: 'eyeOff',
  '显示 CVV': 'eye',
  '隐藏 CVV': 'eyeOff',
  明文查看正文: 'eye',
  遮罩便签正文: 'eyeOff',
  遮罩笔记正文: 'eyeOff',
};

export function Button({
  title,
  onPress,
  secondary = false,
  danger = false,
  disabled = false,
  selected = false,
  loading: explicitLoading,
  icon,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  selected?: boolean;
  loading?: boolean;
  icon?: IconName;
}) {
  const { currentTheme, preferences } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  const isDark = currentTheme.dark;
  const opaque = preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const reduceMotion = !currentTheme.motion.springEnabled;
  const [pressing, setPressing] = useState(false);
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduceMotion) {
      scale.setValue(pressing && !disabled ? 0.98 : 1);
      return;
    }
    Animated.spring(scale, {
      toValue: pressing && !disabled ? 0.97 : 1,
      useNativeDriver: true,
      damping: 20,
      stiffness: 340,
      mass: 0.65,
    }).start();
  }, [disabled, pressing, reduceMotion, scale]);

  const loading = Boolean(explicitLoading ?? (disabled && title.startsWith('正在')));
  const symbol = icon || actionIcons[title];
  const glassActive = isGlass && !opaque && pressing && !disabled;
  const color = glassActive
    ? danger
      ? isDark
        ? '#FCA5A5'
        : '#B91C1C'
      : secondary
        ? isDark
          ? '#F1F5F9'
          : '#0F294A'
        : '#FFFFFF'
    : danger
      ? secondary
        ? c.danger
        : isDark
          ? '#FF9AA5'
          : '#B42332'
      : selected
        ? isDark
          ? '#DCEBFF'
          : '#0F294A'
        : secondary
          ? isDark
            ? '#DCEBFF'
            : '#142A45'
          : isGlass
            ? '#FFFFFF'
            : c.onPrimary;

  if (isGlass) {
    const idleBg = danger
      ? isDark
        ? 'rgba(153, 27, 27, 0.42)'
        : 'rgba(254, 226, 226, 0.95)'
      : selected
        ? isDark
          ? 'rgba(59, 130, 246, 0.34)'
          : 'rgba(219, 234, 254, 0.95)'
        : secondary
          ? isDark
            ? 'rgba(51, 65, 85, 0.72)'
            : 'rgba(23, 52, 91, 0.08)'
          : '#2563EB';
    const borderColor = glassActive
      ? danger
        ? isDark
          ? 'rgba(248, 113, 113, 0.55)'
          : 'rgba(185, 28, 28, 0.42)'
        : isDark
          ? 'rgba(147, 197, 253, 0.50)'
          : 'rgba(23, 52, 91, 0.32)'
      : danger
        ? isDark
          ? 'rgba(255, 132, 145, 0.48)'
          : 'rgba(180, 35, 50, 0.36)'
        : selected
          ? isDark
            ? 'rgba(147, 197, 253, 0.60)'
            : 'rgba(37, 99, 235, 0.48)'
          : secondary
            ? isDark
              ? 'rgba(191, 219, 254, 0.36)'
              : 'rgba(23, 52, 91, 0.24)'
            : isDark
              ? 'rgba(191, 219, 254, 0.42)'
              : 'rgba(30, 64, 175, 0.38)';

    return (
      <Animated.View
        collapsable={false}
        style={[
          styles.glassShell,
          { borderColor, transform: [{ scale }] },
          disabled && styles.dim,
        ]}
      >
        {!glassActive || (!secondary && !danger) ? (
          <View
            collapsable={false}
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: idleBg,
                borderRadius: 16,
              },
            ]}
          />
        ) : null}
        <View collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
          {glassActive && (secondary || danger) ? (
            <QmLiquidGlassView
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              targetDepth={3}
              cornerRadius={16}
              refractionHeight={14}
              refractionOffset={-45}
              blurRadius={0.01}
              dispersion={0.75}
              tintAlpha={isDark ? 0.06 : 0.04}
              tintColorRed={danger ? 0.95 : 0.92}
              tintColorGreen={danger ? 0.25 : 0.95}
              tintColorBlue={danger ? 0.25 : 1}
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
            ellipsizeMode="tail"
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
            ? isDark
              ? 'rgba(127, 29, 29, 0.34)'
              : '#FEECEC'
            : selected
              ? c.primaryContainer
              : secondary
                ? isDark
                  ? 'rgba(51, 65, 85, 0.62)'
                  : '#EAF0F8'
                : c.primary,
          borderColor: danger
            ? isDark
              ? 'rgba(255, 132, 145, 0.50)'
              : 'rgba(180, 35, 50, 0.38)'
            : selected
              ? c.primary
              : secondary
                ? isDark
                  ? 'rgba(166, 200, 255, 0.34)'
                  : 'rgba(25, 52, 80, 0.26)'
                : c.primary,
        },
        pressed && !disabled && styles.pressed,
        disabled && styles.dim,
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
  returnKeyType,
  onSubmitEditing,
  maxHeight,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  secret?: boolean;
  multiline?: boolean;
  editable?: boolean;
  placeholder?: string;
  keyboardType?: TextInputProps['keyboardType'];
  returnKeyType?: TextInputProps['returnKeyType'];
  onSubmitEditing?: TextInputProps['onSubmitEditing'];
  maxHeight?: number;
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
          maxHeight ? { maxHeight } : null,
        ]}
        value={value}
        editable={editable}
        onChangeText={onChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        secureTextEntry={secret && !multiline}
        multiline={multiline}
        keyboardType={keyboardType}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        importantForAutofill="no"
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
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  return (
    <View style={styles.sectionHeading}>
      <View style={[styles.sectionIconWrap, { backgroundColor: c.favorite }]}>
        <AppIcon name={icon} size={18} color={c.primary} />
      </View>
      <Text style={[styles.sectionTitle, { color: c.ink }]}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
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
    borderRadius: 16,
    borderWidth: 1.2,
    overflow: 'hidden',
  },
  glassButtonInner: {
    minHeight: 48,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  glassButtonText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    textAlign: 'center',
    flexShrink: 1,
  },
  buttonText: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '700',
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
  pressed: { opacity: 0.78 },
  dim: { opacity: 0.45 },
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
