import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import type { BackgroundPresetId } from '../design-system/theme/types';

export interface BackgroundPresetSpec {
  id: Exclude<BackgroundPresetId, 'custom'>;
  label: string;
  lightBase: string;
  darkBase: string;
  lightOrbs: [string, string, string];
  darkOrbs: [string, string, string];
}

export const BACKGROUND_PRESETS: BackgroundPresetSpec[] = [
  {
    id: 'default',
    label: '默认流光',
    lightBase: '#F6F9FD',
    darkBase: '#0A0F1D',
    lightOrbs: [
      'rgba(96, 165, 250, 0.16)',
      'rgba(56, 189, 248, 0.12)',
      'rgba(129, 140, 248, 0.14)',
    ],
    darkOrbs: [
      'rgba(59, 130, 246, 0.22)',
      'rgba(6, 182, 212, 0.18)',
      'rgba(139, 92, 246, 0.20)',
    ],
  },
  {
    id: 'ocean-aurora',
    label: '海湾极光',
    lightBase: '#EEF8FB',
    darkBase: '#071722',
    lightOrbs: [
      'rgba(20, 184, 166, 0.22)',
      'rgba(14, 165, 233, 0.18)',
      'rgba(59, 130, 246, 0.16)',
    ],
    darkOrbs: [
      'rgba(20, 184, 166, 0.28)',
      'rgba(14, 165, 233, 0.24)',
      'rgba(37, 99, 235, 0.22)',
    ],
  },
  {
    id: 'sunset-amber',
    label: '落日余晖',
    lightBase: '#FFF7F2',
    darkBase: '#1C1014',
    lightOrbs: [
      'rgba(251, 146, 60, 0.24)',
      'rgba(244, 114, 182, 0.18)',
      'rgba(245, 158, 11, 0.18)',
    ],
    darkOrbs: [
      'rgba(234, 88, 12, 0.28)',
      'rgba(219, 39, 119, 0.22)',
      'rgba(217, 119, 6, 0.22)',
    ],
  },
  {
    id: 'mint-forest',
    label: '翡翠森林',
    lightBase: '#F1FAF5',
    darkBase: '#091913',
    lightOrbs: [
      'rgba(16, 185, 129, 0.22)',
      'rgba(52, 211, 153, 0.18)',
      'rgba(20, 184, 166, 0.16)',
    ],
    darkOrbs: [
      'rgba(16, 185, 129, 0.28)',
      'rgba(5, 150, 105, 0.24)',
      'rgba(13, 148, 136, 0.22)',
    ],
  },
  {
    id: 'lavender-mist',
    label: '暮色紫雾',
    lightBase: '#F7F4FE',
    darkBase: '#130E22',
    lightOrbs: [
      'rgba(168, 85, 247, 0.20)',
      'rgba(236, 72, 153, 0.14)',
      'rgba(99, 102, 241, 0.18)',
    ],
    darkOrbs: [
      'rgba(147, 51, 234, 0.28)',
      'rgba(219, 39, 119, 0.20)',
      'rgba(99, 102, 241, 0.24)',
    ],
  },
  {
    id: 'midnight-indigo',
    label: '午夜星河',
    lightBase: '#EFF3FA',
    darkBase: '#050814',
    lightOrbs: [
      'rgba(79, 70, 229, 0.20)',
      'rgba(37, 99, 235, 0.18)',
      'rgba(14, 116, 144, 0.16)',
    ],
    darkOrbs: [
      'rgba(79, 70, 229, 0.34)',
      'rgba(37, 99, 235, 0.28)',
      'rgba(6, 182, 212, 0.20)',
    ],
  },
];

const PRESET_MAP = new Map(BACKGROUND_PRESETS.map(item => [item.id, item]));

interface AmbientBackdropProps {
  isDark?: boolean;
  preset?: BackgroundPresetId;
  customUri?: string;
  dimOpacity?: number;
}

export function AmbientBackdrop({
  isDark = false,
  preset = 'default',
  customUri,
  dimOpacity = 0.25,
}: AmbientBackdropProps) {
  if (preset === 'custom' && customUri) {
    const scrimAlpha = Math.max(0, Math.min(0.7, dimOpacity));
    const scrimColor = isDark
      ? `rgba(8, 13, 24, ${Math.max(0.25, scrimAlpha)})`
      : `rgba(246, 249, 253, ${scrimAlpha})`;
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
        <Image
          source={{ uri: customUri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
        {scrimAlpha > 0 ? (
          <View
            style={[StyleSheet.absoluteFill, { backgroundColor: scrimColor }]}
          />
        ) : null}
      </View>
    );
  }

  const spec = PRESET_MAP.get(
    preset === 'custom' ? 'default' : preset,
  ) ?? BACKGROUND_PRESETS[0];
  const baseColor = isDark ? spec.darkBase : spec.lightBase;
  const [orb1, orb2, orb3] = isDark ? spec.darkOrbs : spec.lightOrbs;

  return (
    <View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: baseColor,
          overflow: 'hidden',
        },
      ]}
    >
      <View style={StyleSheet.absoluteFill}>
        {/* 顶部柔和主光晕 */}
        <View
          style={[
            styles.orb,
            {
              width: 320,
              height: 320,
              borderRadius: 160,
              top: -80,
              right: -50,
              backgroundColor: orb1,
            },
          ]}
        />

        {/* 中腰微光过渡 */}
        <View
          style={[
            styles.orb,
            {
              width: 240,
              height: 240,
              borderRadius: 120,
              top: '36%',
              left: -70,
              backgroundColor: orb2,
            },
          ]}
        />

        {/* 底部柔和雾霭：轻抚底部悬浮胶囊 */}
        <View
          style={[
            styles.orb,
            {
              width: 320,
              height: 320,
              borderRadius: 160,
              bottom: 20,
              right: -40,
              backgroundColor: orb3,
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
