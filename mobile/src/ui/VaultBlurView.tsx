import React from 'react';
import {
  Platform,
  View,
  ViewProps,
  requireNativeComponent,
  StyleSheet,
} from 'react-native';

interface VaultBlurViewProps extends ViewProps {
  blurRadius?: number;
}

let NativeComponent: React.ComponentType<VaultBlurViewProps> | null = null;
try {
  if (Platform.OS === 'android') {
    NativeComponent = requireNativeComponent<VaultBlurViewProps>('VaultBlurView');
  }
} catch {
  // Jest 或未原生链接环境优雅回退
  if (__DEV__) {
    console.warn('[glass] VaultBlurView native component is unavailable; using View fallback');
  }
  NativeComponent = null;
}

export function VaultBlurView({
  blurRadius = 25,
  style,
  children,
  ...props
}: VaultBlurViewProps) {
  if (NativeComponent && Platform.OS === 'android') {
    return (
      <NativeComponent blurRadius={blurRadius} style={style} {...props}>
        {children}
      </NativeComponent>
    );
  }

  return (
    <View style={style} {...props}>
      {children}
    </View>
  );
}

export const blurStyles = StyleSheet.create({
  fill: {
    ...StyleSheet.absoluteFill,
  },
});
