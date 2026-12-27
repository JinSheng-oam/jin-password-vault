import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppIcon } from './icons';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import { feedback } from './feedback';
import { useTheme } from './theme';

interface DraggableGlassFabProps {
  label: string;
  onPress: () => void;
  isGlass: boolean;
  isDark: boolean;
  bottomOffset: number;
  primaryColor: string;
  onPrimaryColor: string;
  sourceViewTag?: number;
}

export function DraggableGlassFab({
  label,
  onPress,
  isGlass,
  isDark,
  bottomOffset,
  primaryColor,
  onPrimaryColor,
  sourceViewTag,
}: DraggableGlassFabProps) {
  const { currentTheme, preferences } = useTheme();
  const reduceMotion = !currentTheme.motion.springEnabled;
  const opaque = preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  const scale = useRef(new Animated.Value(0.88)).current;
  const offset = useRef({ x: 0, y: 0 });
  const movedRef = useRef(false);
  const pressingRef = useRef(false);
  const draggingActiveRef = useRef(false);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  const [interacting, setInteracting] = useState(false);

  const syncInteracting = useCallback(() => {
    setInteracting(pressingRef.current || draggingActiveRef.current);
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      scale.setValue(interacting ? 1 : 0.94);
      return;
    }
    Animated.spring(scale, {
      toValue: interacting ? 1 : 0.88,
      useNativeDriver: true,
      damping: 18,
      stiffness: 300,
      mass: 0.7,
    }).start();
  }, [interacting, reduceMotion, scale]);

  const screen = useWindowDimensions();
  const minX = -(screen.width - 176);
  const maxX = 8;
  const minY = -(screen.height - bottomOffset - 160);
  const maxY = Math.max(0, bottomOffset - 24);

  const clamp = (val: number, min: number, max: number) =>
    Math.min(max, Math.max(min, val));

  useEffect(() => {
    const nextX = clamp(offset.current.x, minX, maxX);
    const nextY = clamp(offset.current.y, minY, maxY);
    if (nextX !== offset.current.x || nextY !== offset.current.y) {
      offset.current = { x: nextX, y: nextY };
      pan.setValue(offset.current);
    }
  }, [maxX, maxY, minX, minY, pan]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          movedRef.current = true;
          pressingRef.current = true;
          draggingActiveRef.current = true;
          syncInteracting();
          feedback.light();
        },
        onPanResponderMove: (_, g) => {
          const nextX = clamp(offset.current.x + g.dx, minX, maxX);
          const nextY = clamp(offset.current.y + g.dy, minY, maxY);
          pan.setValue({ x: nextX, y: nextY });
        },
        onPanResponderRelease: (_, g) => {
          const didDrag =
            movedRef.current || Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8;
          if (didDrag) {
            offset.current = {
              x: clamp(offset.current.x + g.dx, minX, maxX),
              y: clamp(offset.current.y + g.dy, minY, maxY),
            };
            pan.setValue(offset.current);
          }
          movedRef.current = false;
          pressingRef.current = false;
          draggingActiveRef.current = false;
          syncInteracting();
          if (!didDrag) {
            onPressRef.current();
          }
        },
        onPanResponderTerminate: () => {
          movedRef.current = false;
          pressingRef.current = false;
          draggingActiveRef.current = false;
          syncInteracting();
        },
      }),
    [maxX, maxY, minX, minY, pan, syncInteracting],
  );

  const handlePress = () => {
    feedback.light();
    onPressRef.current();
  };

  const buttonBg = isGlass ? '#2563EB' : primaryColor;

  const glassActive = isGlass && !opaque && interacting;
  const contentColor = glassActive
    ? isDark
      ? '#EFF6FF'
      : '#0F294A'
    : isGlass
      ? '#FFFFFF'
      : onPrimaryColor;

  return (
    <Animated.View
      {...panResponder.panHandlers}
      pointerEvents="box-none"
      style={[
        styles.container,
        { bottom: bottomOffset },
        {
          transform: [
            { translateX: pan.x },
            { translateY: pan.y },
            { scale },
          ],
        },
      ]}
    >
      <View
        style={[
          styles.shadowWrap,
          isGlass && !glassActive && styles.glassShadow,
          !isGlass && styles.materialShadow,
        ]}
      >
      <View
        style={[
          styles.glassOuter,
          {
            borderWidth: glassActive ? 0 : 1,
            borderColor: isDark
              ? 'rgba(191, 219, 254, 0.38)'
              : 'rgba(30, 64, 175, 0.35)',
          },
          !isGlass && { borderWidth: 0, borderRadius: 16, backgroundColor: buttonBg },
        ]}
      >
        {isGlass && <View collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
          {glassActive ? (
            <QmLiquidGlassView
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              targetDepth={4}
              sourceViewTag={sourceViewTag}
              cornerRadius={24}
              refractionHeight={16}
              refractionOffset={-45}
              blurRadius={0.01}
              dispersion={0.75}
              tintAlpha={isDark ? 0.04 : 0.01}
              tintColorRed={1}
              tintColorGreen={1}
              tintColorBlue={1}
              fallbackColor={
                isDark ? 'rgba(30, 58, 138, 0.56)' : 'rgba(255, 255, 255, 0.68)'
              }
            />
          ) : (
            <View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                styles.idleBg,
                { backgroundColor: buttonBg },
              ]}
            />
          )}
        </View>}
        {glassActive ? (
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                backgroundColor: isDark
                  ? 'rgba(15, 23, 42, 0.36)'
                  : 'rgba(255, 255, 255, 0.52)',
                borderRadius: 24,
              },
            ]}
          />
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="点击执行操作，按住可拖动调整位置"
          android_ripple={isGlass ? undefined : { color: 'rgba(127,127,127,0.25)' }}
          onPressIn={() => {
            pressingRef.current = true;
            syncInteracting();
          }}
          onPressOut={() => {
            pressingRef.current = false;
            syncInteracting();
          }}
          onPress={handlePress}
          style={styles.fabInner}
        >
          <AppIcon name="plus" size={20} color={contentColor} />
          <Text style={[styles.fabText, { color: contentColor }]}>{label}</Text>
        </Pressable>
      </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: 20,
    zIndex: 15,
  },
  shadowWrap: {
    borderRadius: 24,
  },
  materialShadow: {
    borderRadius: 16,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
  },
  glassOuter: {
    borderRadius: 24,
    overflow: 'hidden',
  },
  idleBg: {
    borderRadius: 24,
  },
  glassShadow: {
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.34,
    shadowRadius: 12,
    elevation: 6,
  },
  fabInner: {
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fabText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
