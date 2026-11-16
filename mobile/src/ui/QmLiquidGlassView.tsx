import React from 'react';
import {
  Platform,
  requireNativeComponent,
  UIManager,
  View,
  type ViewProps,
} from 'react-native';

export interface QmLiquidGlassViewProps extends ViewProps {
  cornerRadius?: number;
  refractionHeight?: number;
  refractionOffset?: number;
  blurRadius?: number;
  dispersion?: number;
  tintAlpha?: number;
  tintColorRed?: number;
  tintColorGreen?: number;
  tintColorBlue?: number;
  sourceViewTag?: number;
  targetDepth?: number;
  allowGlassTarget?: boolean;
  fallbackColor?: string;
}

const VIEW_NAME = 'QmLiquidGlassView';

const hasNativeManager =
  Platform.OS === 'android' &&
  typeof UIManager.getViewManagerConfig === 'function' &&
  UIManager.getViewManagerConfig(VIEW_NAME) != null;

const NativeQmLiquidGlassView = hasNativeManager
  ? requireNativeComponent<QmLiquidGlassViewProps>(VIEW_NAME)
  : null;

export function QmLiquidGlassView({
  fallbackColor,
  style,
  children,
  ...rest
}: QmLiquidGlassViewProps) {
  if (!NativeQmLiquidGlassView) {
    return (
      <View
        style={[
          style,
          fallbackColor ? { backgroundColor: fallbackColor } : null,
        ]}
        pointerEvents={rest.pointerEvents}
      >
        {children}
      </View>
    );
  }

  return (
    <NativeQmLiquidGlassView style={style} {...rest}>
      {children}
    </NativeQmLiquidGlassView>
  );
}
