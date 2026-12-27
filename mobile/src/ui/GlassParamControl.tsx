import React, { useRef, useState } from 'react';
import {
  findNodeHandle,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  DEFAULT_LIQUID_GLASS_PARAMS,
  type LiquidGlassParams,
} from '../design-system/theme/types';
import { Button } from './controls';
import { feedback } from './feedback';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import { useTheme } from './theme';

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  decimals: number;
  primaryColor: string;
  textColor: string;
  trackColor: string;
  onChange: (next: number) => void;
}

function clampAndRound(raw: number, min: number, max: number, step: number, decimals: number): number {
  const clamped = Math.max(min, Math.min(max, raw));
  const stepped = Math.round((clamped - min) / step) * step + min;
  const bounded = Math.max(min, Math.min(max, stepped));
  return Number(bounded.toFixed(decimals));
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  decimals,
  primaryColor,
  textColor,
  trackColor,
  onChange,
}: SliderRowProps) {
  const [trackWidth, setTrackWidth] = useState(1);
  const trackWidthRef = useRef(1);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));

  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: evt => {
        const pct = Math.max(
          0,
          Math.min(1, evt.nativeEvent.locationX / Math.max(1, trackWidthRef.current)),
        );
        onChangeRef.current(
          clampAndRound(min + pct * (max - min), min, max, step, decimals),
        );
      },
      onPanResponderMove: evt => {
        const pct = Math.max(
          0,
          Math.min(1, evt.nativeEvent.locationX / Math.max(1, trackWidthRef.current)),
        );
        onChangeRef.current(
          clampAndRound(min + pct * (max - min), min, max, step, decimals),
        );
      },
    }),
  ).current;

  return (
    <View style={styles.sliderRow}>
      <View style={styles.sliderHeader}>
        <Text style={[styles.sliderLabel, { color: textColor }]}>{label}</Text>
        <Text style={[styles.sliderValue, { color: primaryColor }]}>
          {value.toFixed(decimals)}
        </Text>
      </View>
      <View style={styles.sliderControls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`减小 ${label}`}
          hitSlop={9}
          onPress={() => {
            feedback.light();
            onChange(clampAndRound(value - step, min, max, step, decimals));
          }}
          style={({ pressed }) => [styles.stepBtn, { borderColor: trackColor }, pressed && styles.pressed]}
        >
          <Text style={[styles.stepBtnText, { color: textColor }]}>-</Text>
        </Pressable>

        <View
          {...responder.panHandlers}
          accessibilityRole="adjustable"
          accessibilityLabel={label}
          accessibilityValue={{ min, max, now: value, text: value.toFixed(decimals) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={event => {
            if (event.nativeEvent.actionName === 'increment') {
              feedback.light();
              onChange(clampAndRound(value + step, min, max, step, decimals));
            } else if (event.nativeEvent.actionName === 'decrement') {
              feedback.light();
              onChange(clampAndRound(value - step, min, max, step, decimals));
            }
          }}
          hitSlop={{ top: 9, bottom: 9 }}
          onLayout={e => {
            const w = e.nativeEvent.layout.width;
            if (w > 0) {
              trackWidthRef.current = w;
              if (w !== trackWidth) setTrackWidth(w);
            }
          }}
          style={styles.trackHit}
        >
          <View style={[styles.track, { backgroundColor: trackColor }]}>
            <View
              style={[
                styles.trackFill,
                { width: `${ratio * 100}%`, backgroundColor: primaryColor },
              ]}
            />
          </View>
          <View
            pointerEvents="none"
            style={[
              styles.thumb,
              {
                left: Math.max(0, ratio * trackWidth - 9),
                backgroundColor: primaryColor,
              },
            ]}
          />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`增大 ${label}`}
          hitSlop={9}
          onPress={() => {
            feedback.light();
            onChange(clampAndRound(value + step, min, max, step, decimals));
          }}
          style={({ pressed }) => [styles.stepBtn, { borderColor: trackColor }, pressed && styles.pressed]}
        >
          <Text style={[styles.stepBtnText, { color: textColor }]}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function GlassParamControl() {
  const { currentTheme, preferences, setGlassParams, resetGlassParams } = useTheme();
  const c = currentTheme.colors;
  const isDark = currentTheme.dark;
  const gp = preferences.glassParams ?? DEFAULT_LIQUID_GLASS_PARAMS;
  const previewRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const [previewTag, setPreviewTag] = useState<number | undefined>(undefined);

  const applyPreset = (preset: LiquidGlassParams) => {
    feedback.light();
    setGlassParams(preset);
  };

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: c.ink }]}>液态玻璃参数微调</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="恢复默认液态玻璃参数"
          hitSlop={8}
          onPress={() => {
            feedback.light();
            resetGlassParams();
          }}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <Text style={[styles.resetText, { color: c.primary }]}>恢复默认</Text>
        </Pressable>
      </View>

      {/* 实时预览区域 */}
      <View
        collapsable={false}
        style={[
          styles.previewBox,
          {
            backgroundColor: isDark ? '#0B1325' : '#EBF3FE',
            borderColor: c.line,
          },
        ]}
      >
        <View
          ref={previewRef}
          collapsable={false}
          pointerEvents="none"
          onLayout={() => {
            const tag = findNodeHandle(previewRef.current);
            if (tag && tag !== previewTag) setPreviewTag(tag);
          }}
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDark ? '#0B1325' : '#EBF3FE' },
          ]}
        >
          <View
            style={[
              styles.previewOrb,
              {
                width: 90,
                height: 90,
                borderRadius: 45,
                left: 16,
                top: -14,
                backgroundColor: isDark
                  ? 'rgba(59, 130, 246, 0.55)'
                  : 'rgba(59, 130, 246, 0.45)',
              },
            ]}
          />
          <View
            style={[
              styles.previewOrb,
              {
                width: 82,
                height: 82,
                borderRadius: 41,
                right: 22,
                bottom: -18,
                backgroundColor: isDark
                  ? 'rgba(168, 85, 247, 0.50)'
                  : 'rgba(236, 72, 153, 0.40)',
              },
            ]}
          />
          <View
            style={[
              styles.previewStripe,
              {
                left: '17%',
                top: 32,
                backgroundColor: isDark
                  ? 'rgba(34, 211, 238, 0.38)'
                  : 'rgba(14, 165, 233, 0.35)',
              },
            ]}
          />
        </View>
        <View style={styles.previewLensWrap}>
          <QmLiquidGlassView
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            sourceViewTag={previewTag}
            targetDepth={1}
            cornerRadius={23}
            tintColorRed={1}
            tintColorGreen={1}
            tintColorBlue={1}
            fallbackColor={
              isDark ? 'rgba(59, 130, 246, 0.20)' : 'rgba(255, 255, 255, 0.35)'
            }
          />
          <Text style={[styles.previewLabel, { color: isDark ? '#EFF6FF' : '#1E3A8A' }]}>
            实时液态玻璃预览
          </Text>
        </View>
      </View>

      {/* 快捷参数预设 */}
      <View style={styles.presetRow}>
        <View style={styles.presetBtn}>
          <Button
            secondary
            title="水晶通透"
            onPress={() =>
              applyPreset({
                refractionHeight: 16,
                refractionOffset: -52,
                dispersion: 0.85,
                blurRadius: 0.01,
                tintAlpha: 0.01,
                edgeHighlight: 0.45,
              })
            }
          />
        </View>
        <View style={styles.presetBtn}>
          <Button
            secondary
            title="强折射棱镜"
            onPress={() =>
              applyPreset({
                refractionHeight: 24,
                refractionOffset: -68,
                dispersion: 1.0,
                blurRadius: 0.01,
                tintAlpha: 0.02,
                edgeHighlight: 0.7,
              })
            }
          />
        </View>
        <View style={styles.presetBtn}>
          <Button
            secondary
            title="轻柔磨砂"
            onPress={() =>
              applyPreset({
                refractionHeight: 12,
                refractionOffset: -36,
                dispersion: 0.45,
                blurRadius: 8,
                tintAlpha: 0.08,
                edgeHighlight: 0.25,
              })
            }
          />
        </View>
      </View>

      <SliderRow
        label="边缘折射高度"
        value={gp.refractionHeight}
        min={4}
        max={32}
        step={1}
        decimals={0}
        primaryColor={c.primary}
        textColor={c.ink}
        trackColor={c.line}
        onChange={refractionHeight => setGlassParams({ refractionHeight })}
      />
      <SliderRow
        label="折射深度偏移"
        value={gp.refractionOffset}
        min={-90}
        max={0}
        step={5}
        decimals={0}
        primaryColor={c.primary}
        textColor={c.ink}
        trackColor={c.line}
        onChange={refractionOffset => setGlassParams({ refractionOffset })}
      />
      <SliderRow
        label="色散强度"
        value={gp.dispersion}
        min={0}
        max={1}
        step={0.05}
        decimals={2}
        primaryColor={c.primary}
        textColor={c.ink}
        trackColor={c.line}
        onChange={dispersion => setGlassParams({ dispersion })}
      />
      <SliderRow
        label="透镜模糊度"
        value={gp.blurRadius}
        min={0.01}
        max={20}
        step={1}
        decimals={2}
        primaryColor={c.primary}
        textColor={c.ink}
        trackColor={c.line}
        onChange={blurRadius => setGlassParams({ blurRadius })}
      />
      <SliderRow
        label="着色透明度"
        value={gp.tintAlpha}
        min={0}
        max={0.3}
        step={0.01}
        decimals={2}
        primaryColor={c.primary}
        textColor={c.ink}
        trackColor={c.line}
        onChange={tintAlpha => setGlassParams({ tintAlpha })}
      />
      <SliderRow
        label="边缘高光强度"
        value={gp.edgeHighlight ?? DEFAULT_LIQUID_GLASS_PARAMS.edgeHighlight}
        min={0}
        max={1}
        step={0.05}
        decimals={2}
        primaryColor={c.primary}
        textColor={c.ink}
        trackColor={c.line}
        onChange={edgeHighlight => setGlassParams({ edgeHighlight })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 12 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { fontSize: 15, fontWeight: '700' },
  resetText: { fontSize: 13, fontWeight: '600' },
  previewBox: {
    height: 82,
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewOrb: { position: 'absolute' },
  previewStripe: {
    position: 'absolute',
    width: '65%',
    height: 18,
    borderRadius: 9,
    transform: [{ rotate: '-10deg' }],
  },
  previewLensWrap: {
    width: '72%',
    height: 46,
    borderRadius: 23,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewLabel: { fontSize: 13, fontWeight: '700' },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetBtn: { flex: 1 },
  sliderRow: { gap: 4 },
  sliderHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sliderLabel: { fontSize: 13, fontWeight: '600' },
  sliderValue: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sliderControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { fontSize: 16, fontWeight: '700', lineHeight: 18 },
  trackHit: {
    flex: 1,
    height: 30,
    justifyContent: 'center',
  },
  track: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 3,
  },
  thumb: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  pressed: { opacity: 0.65 },
});
