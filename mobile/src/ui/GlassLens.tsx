// src/ui/GlassLens.tsx
// 纯 RN 绘制的 FlClash 风格液态玻璃透镜：
// 半透明蓝色玻璃面 + 顶部高光 + 蓝紫粉棱镜描边 + 投影，不依赖原生渲染，避免模拟器黑块/闪退。

import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

export interface GlassLensProps {
  dark: boolean;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

export function GlassLens({ dark, radius = 30, style }: GlassLensProps) {
  return (
    <View
      pointerEvents="none"
      style={[
        styles.lens,
        {
          borderRadius: radius,
          backgroundColor: dark
            ? 'rgba(59, 130, 246, 0.14)'
            : 'rgba(199, 210, 254, 0.26)',
          borderTopColor: dark
            ? 'rgba(186, 230, 253, 0.85)'
            : 'rgba(255, 255, 255, 0.98)',
          borderLeftColor: dark
            ? 'rgba(147, 197, 253, 0.65)'
            : 'rgba(191, 219, 254, 0.95)',
          borderRightColor: dark
            ? 'rgba(192, 132, 252, 0.5)'
            : 'rgba(244, 114, 182, 0.42)',
          borderBottomColor: dark
            ? 'rgba(244, 114, 182, 0.42)'
            : 'rgba(167, 139, 250, 0.55)',
          shadowColor: dark ? '#1D4ED8' : '#3B82F6',
        },
        style,
      ]}
    >
      {/* 顶部大片高光 */}
      <View
        style={[
          styles.specular,
          {
            backgroundColor: dark
              ? 'rgba(255, 255, 255, 0.08)'
              : 'rgba(255, 255, 255, 0.3)',
          },
        ]}
      />
      {/* 右下蓝色折射 */}
      <View
        style={[
          styles.refract,
          {
            backgroundColor: dark
              ? 'rgba(37, 99, 235, 0.2)'
              : 'rgba(147, 197, 253, 0.18)',
          },
        ]}
      />
      {/* 底部粉紫折光 */}
      <View
        style={[
          styles.caustic,
          {
            backgroundColor: dark
              ? 'rgba(192, 132, 252, 0.14)'
              : 'rgba(244, 114, 182, 0.12)',
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  lens: {
    overflow: 'hidden',
    borderWidth: 1.2,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 8,
  },
  specular: {
    position: 'absolute',
    top: 1.5,
    left: 10,
    right: 10,
    height: '30%',
    borderRadius: 999,
  },
  refract: {
    position: 'absolute',
    right: 3,
    bottom: 2,
    width: '50%',
    height: '52%',
    borderRadius: 999,
    opacity: 0.4,
  },
  caustic: {
    position: 'absolute',
    left: 6,
    bottom: 1,
    width: '34%',
    height: '22%',
    borderRadius: 999,
    opacity: 0.4,
  },
});
