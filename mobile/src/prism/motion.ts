// src/prism/motion.ts
// 按压回弹动画 hook，尊重「减少动态效果」设置。

import { useCallback, useRef } from 'react';
import { Animated } from 'react-native';
import { usePrismTheme } from './theme';

export function usePressScale(pressedScale = 0.96) {
  const { motion } = usePrismTheme();
  const scale = useRef(new Animated.Value(1)).current;

  const animateTo = useCallback(
    (toValue: number) => {
      if (motion.reduceMotion) {
        scale.setValue(toValue);
        return;
      }
      Animated.spring(scale, {
        toValue,
        useNativeDriver: true,
        damping: 18,
        stiffness: 320,
        mass: 0.7,
      }).start();
    },
    [motion.reduceMotion, scale],
  );

  const onPressIn = useCallback(() => animateTo(pressedScale), [animateTo, pressedScale]);
  const onPressOut = useCallback(() => animateTo(1), [animateTo]);
  return { scale, onPressIn, onPressOut };
}
