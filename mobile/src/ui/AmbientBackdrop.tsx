import React from 'react';
import { StyleSheet, View } from 'react-native';

interface AmbientBackdropProps {
  isDark?: boolean;
}

export function AmbientBackdrop({ isDark = false }: AmbientBackdropProps) {
  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: isDark ? '#0A0F1D' : '#F6F9FD',
          overflow: 'hidden',
        },
      ]}
    >
      <View style={StyleSheet.absoluteFill}>
        {/* 顶部柔和天蓝光晕：清澈透亮，不与互补色混浊 */}
        <View
          style={[
            styles.orb,
            {
              width: 320,
              height: 320,
              borderRadius: 160,
              top: -80,
              right: -50,
              backgroundColor: isDark
                ? 'rgba(59, 130, 246, 0.22)'
                : 'rgba(96, 165, 250, 0.16)',
            },
          ]}
        />

        {/* 中腰微光冰青：赋予玻璃边缘微妙折射感 */}
        <View
          style={[
            styles.orb,
            {
              width: 240,
              height: 240,
              borderRadius: 120,
              top: '36%',
              left: -70,
              backgroundColor: isDark
                ? 'rgba(6, 182, 212, 0.18)'
                : 'rgba(56, 189, 248, 0.12)',
            },
          ]}
        />

        {/* 底部柔和紫罗兰薄雾：轻抚底部悬浮胶囊 */}
        <View
          style={[
            styles.orb,
            {
              width: 320,
              height: 320,
              borderRadius: 160,
              bottom: 20,
              right: -40,
              backgroundColor: isDark
                ? 'rgba(139, 92, 246, 0.20)'
                : 'rgba(129, 140, 248, 0.14)',
            },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  orb: {
    position: 'absolute',
  },
});
