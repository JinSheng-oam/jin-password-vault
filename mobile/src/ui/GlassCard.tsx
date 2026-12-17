// src/ui/GlassCard.tsx
// FlClash 风格液态玻璃卡片：真实背景模糊/折射 + 高光描边，降级为半透明毛玻璃底。

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import { useTheme } from './theme';

export interface GlassCardProps {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
}

export function GlassCard({ children, style, radius = 22 }: GlassCardProps) {
  const { currentTheme, preferences } = useTheme();
  const isGlass = currentTheme.id === 'liquid-glass';
  const opaque =
    preferences.reduceTransparency || preferences.glassQuality === 'eco';
  if (!isGlass || opaque) {
    return <View style={style}>{children}</View>;
  }
  const dark = currentTheme.dark;
  const bg = dark ? 'rgba(22, 34, 56, 0.72)' : 'rgba(255, 255, 255, 0.78)';
  const border = dark
    ? 'rgba(191, 219, 254, 0.28)'
    : 'rgba(255, 255, 255, 0.92)';

  return (
    <QmLiquidGlassView
      glassRole="surface"
      style={[
        styles.card,
        style,
        {
          borderRadius: radius,
          borderColor: border,
          backgroundColor: bg,
        },
      ]}
      cornerRadius={radius}
      refractionHeight={12}
      refractionOffset={-35}
      blurRadius={22}
      dispersion={0.32}
      tintAlpha={dark ? 0.2 : 0.26}
      tintColorRed={dark ? 0.14 : 1}
      tintColorGreen={dark ? 0.2 : 1}
      tintColorBlue={dark ? 0.34 : 1}
      fallbackColor={bg}
    >
      {children}
    </QmLiquidGlassView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    overflow: 'hidden',
  },
});
