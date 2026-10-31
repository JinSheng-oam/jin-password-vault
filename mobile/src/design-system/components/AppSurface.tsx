// src/design-system/components/AppSurface.tsx
// 统一 Surface 容器组件：依据语义角色与当前主题自动适配材质

import React, { PropsWithChildren } from 'react';
import { View, StyleSheet, ViewStyle, StyleProp } from 'react-native';
import { useTheme } from '../../ui/theme';
import { GlassSurface } from '../effects/GlassSurface';

export type SurfaceRole = 'content' | 'control' | 'navigation' | 'sheet' | 'sensitive';

interface AppSurfaceProps extends PropsWithChildren<{
  role?: SurfaceRole;
  pill?: boolean;
  highlight?: boolean;
  style?: StyleProp<ViewStyle>;
}> {}

export function AppSurface({
  role = 'content',
  pill = false,
  highlight = false,
  style,
  children,
}: AppSurfaceProps) {
  const { currentTheme, preferences } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';

  // 玻璃材质只作用于控制区、导航区或浮层
  const shouldUseGlass =
    isGlass &&
    (role === 'control' || role === 'navigation' || role === 'sheet') &&
    currentTheme.renderMode !== 'material';

  if (shouldUseGlass) {
    return (
      <GlassSurface
        role={role}
        colors={c}
        reduceTransparency={preferences.reduceTransparency}
        pill={pill}
        highlight={highlight}
        style={style}
      >
        {children}
      </GlassSurface>
    );
  }

  // Material 模式或实色角色 (content / sensitive)
  const backgroundColor =
    role === 'sensitive'
      ? c.criticalContent
      : role === 'control'
      ? c.surfaceVariant
      : role === 'navigation'
      ? c.surfaceElevated
      : c.surface;

  const borderColor = c.outline;

  return (
    <View
      style={[
        styles.base,
        {
          backgroundColor,
          borderColor,
          borderRadius: pill ? 999 : currentTheme.shape.row,
        },
        role === 'navigation' && styles.navigationElevation,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: 1,
    overflow: 'hidden',
  },
  navigationElevation: {
    elevation: 3,
    shadowColor: '#000000',
    shadowOpacity: 0.08,
    shadowOffset: { width: 0, height: -2 },
    shadowRadius: 6,
  },
});
