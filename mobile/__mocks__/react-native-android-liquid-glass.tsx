import React from 'react';
import { View } from 'react-native';

export function LiquidGlassAndroidView(props: any) {
  const { children, ...viewProps } = props;
  return <View {...viewProps}>{children}</View>;
}

export function ScrollEdgeBlurView(props: any) {
  return <View {...props} />;
}

export function GlassContainer(props: any) {
  return <View {...props} />;
}

export function getGlassCapabilities() {
  return {
    supported: false,
    deviceApiLevel: 0,
    supportsLensPipeline: false,
    supportsNativeBlur: false,
  };
}

export function isLiquidGlassSupported() {
  return false;
}

export function useGlassSupport() {
  return getGlassCapabilities();
}
