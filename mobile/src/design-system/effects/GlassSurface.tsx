// src/design-system/effects/GlassSurface.tsx
// Android 自定义 Liquid Glass 分层模拟玻璃表面组件

import React, { PropsWithChildren } from 'react';
import { View, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import type { SemanticColors } from '../theme/types';

interface GlassSurfaceProps extends PropsWithChildren<{
  colors: SemanticColors;
  reduceTransparency?: boolean;
  highlight?: boolean;
  pill?: boolean;
  style?: StyleProp<ViewStyle>;
}> {
  role?: 'control' | 'navigation' | 'sheet' | 'sensitive' | 'content';
}

export function GlassSurface({
  colors,
  reduceTransparency = false,
  highlight = false,
  pill = false,
  role = 'control',
  style,
  children,
}: GlassSurfaceProps) {
  // 安全铁律：敏感内容或普通内容一律使用不透明背景，绝对禁止透出或模糊
  if (role === 'sensitive' || role === 'content') {
    return (
      <View
        style={[
          styles.opaqueBase,
          {
            backgroundColor: role === 'sensitive' ? colors.criticalContent : colors.surface,
            borderColor: colors.outline,
          },
          pill && styles.pill,
          style,
        ]}
      >
        {children}
      </View>
    );
  }

  // 减少透明度或省电回退
  const backgroundColor = reduceTransparency
    ? colors.surfaceElevated
    : colors.glassTint;
  const borderColor = colors.glassStroke;

  return (
    <View
      style={[
        styles.glassBase,
        {
          backgroundColor,
          borderColor,
          borderRadius: pill ? 999 : 20,
        },
        highlight && styles.highlightGlow,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  opaqueBase: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  glassBase: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    // 柔和微弱阴影（避免重阴影破坏玻璃通透感）
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  pill: {
    borderRadius: 999,
  },
  highlightGlow: {
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 4,
  },
});
