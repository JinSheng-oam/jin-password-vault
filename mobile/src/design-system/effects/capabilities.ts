// src/design-system/effects/capabilities.ts
// Android 平台渲染能力与分级策略

import { Platform } from 'react-native';
import type { GlassQuality } from '../theme/types';

export interface EffectCapabilities {
  apiLevel: number;
  supportsRenderEffect: boolean;
  supportsAGSL: boolean;
  verifiedBackdropRenderer: boolean;
  isPowerSaveMode: boolean;
  lowEndDevice: boolean;
}

export function baseAndroidCapabilities(): EffectCapabilities {
  const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : 0;
  return {
    apiLevel,
    supportsRenderEffect: apiLevel >= 31,
    supportsAGSL: apiLevel >= 33,
    // The installed Fabric library is the verified renderer. Its own runtime
    // capability gate still selects the classic path below API 33.
    verifiedBackdropRenderer: Platform.OS === 'android',
    isPowerSaveMode: false,
    lowEndDevice: false,
  };
}

export function canEnhanceGlass(
  quality: GlassQuality,
  cap: EffectCapabilities,
  reduceMotion: boolean,
  reduceTransparency: boolean,
): boolean {
  return (
    quality === 'enhanced' &&
    cap.verifiedBackdropRenderer &&
    !cap.lowEndDevice &&
    !cap.isPowerSaveMode &&
    !reduceMotion &&
    !reduceTransparency
  );
}
