import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppIcon } from './icons';
import { QmLiquidGlassView } from './QmLiquidGlassView';
import { feedback } from './feedback';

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
    Animated.spring(scale, {
      toValue: interacting ? 1 : 0.88,
      useNativeDriver: true,
      damping: 18,
      stiffness: 300,
      mass: 0.7,
    }).start();
  }, [interacting, scale]);

  const screen = Dimensions.get('window');
  const minX = -(screen.width - 176);
  const maxX = 8;
  const minY = -(screen.height - bottomOffset - 160);
  const maxY = Math.max(0, bottomOffset - 24);

  const clamp = (val: number, min: number, max: number) =>
    Math.min(max, Math.max(min, val));

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          movedRef.current = false;
          pressingRef.current = true;
          draggingActiveRef.current = false;
          syncInteracting();
          feedback.light();
        },
        onPanResponderMove: (_, g) => {
          if (!movedRef.current && (Math.abs(g.dx) > 10 || Math.abs(g.dy) > 10)) {
            movedRef.current = true;
            draggingActiveRef.current = true;
          }
          if (movedRef.current) {
            const nextX = clamp(offset.current.x + g.dx, minX, maxX);
            const nextY = clamp(offset.current.y + g.dy, minY, maxY);
            pan.setValue({ x: nextX, y: nextY });
          }
        },
        onPanResponderRelease: (_, g) => {
          const didDrag =
            movedRef.current || Math.abs(g.dx) > 10 || Math.abs(g.dy) > 10;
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

  const buttonBg = isGlass
    ? isDark
      ? '#3B82F6'
      : '#2563EB'
    : primaryColor;

  const glassActive = isGlass && interacting;
  const contentColor = glassActive
    ? isDark
      ? '#EFF6FF'
      : '#1D4ED8'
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
          styles.glassOuter,
          {
            borderWidth: glassActive ? 1.2 : 1,
            borderColor: glassActive
              ? isDark
                ? 'rgba(147, 197, 253, 0.55)'
                : 'rgba(37, 99, 235, 0.42)'
              : isDark
                ? 'rgba(191, 219, 254, 0.38)'
                : 'rgba(30, 64, 175, 0.35)',
          },
          glassActive ? styles.activeGlassShadow : styles.glassShadow,
        ]}
      >
        <View collapsable={false} pointerEvents="none" style={StyleSheet.absoluteFill}>
          {glassActive ? (
            <QmLiquidGlassView
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              targetDepth={3}
              sourceViewTag={sourceViewTag}
              cornerRadius={24}
              refractionHeight={22}
              refractionOffset={-45}
              blurRadius={0.01}
              dispersion={0.75}
              tintAlpha={isDark ? 0.08 : 0.03}
              tintColorRed={isDark ? 0.14 : 1}
              tintColorGreen={isDark ? 0.25 : 1}
              tintColorBlue={isDark ? 0.45 : 1}
              fallbackColor={
                isDark ? 'rgba(59, 130, 246, 0.24)' : 'rgba(255, 255, 255, 0.28)'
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
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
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
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    right: 20,
    zIndex: 15,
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
  activeGlassShadow: {
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 16,
    elevation: 10,
  },
  fabInner: {
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  materialFab: {
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
  },
  fabText: {
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: { opacity: 0.72 },
});
