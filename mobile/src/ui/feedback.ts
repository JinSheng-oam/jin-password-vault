import { NativeModules, Platform } from 'react-native';

let isHapticsEnabled = true;

function perform(kind: 'tick' | 'light' | 'medium' | 'warning') {
  if (!isHapticsEnabled || Platform.OS !== 'android') return;
  try {
    NativeModules.VaultNative?.performHaptic?.(kind);
  } catch (_) {}
}

/**
 * 轻量化触觉反馈辅助模块 (遵循 UI 2.0 规范 3.3 节)
 * 在 Android 平台提供轻量按压与成功操作振动反馈，失败或不支持时平稳静默降级
 */
export const feedback = {
  isEnabled: () => isHapticsEnabled,
  setEnabled: (enabled: boolean) => {
    isHapticsEnabled = enabled;
  },
  tick: () => perform('tick'),
  light: () => perform('light'),
  medium: () => perform('medium'),
  warning: () => perform('warning'),
};
