import React from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  WEBDAV_PRESETS,
  detectWebdavPreset,
} from '../../../public/webdav-presets';
import { useAppStyles } from './appStyles';

export function WebdavPresetBar({
  url,
  disabled = false,
  onSelect,
}: {
  url: string;
  disabled?: boolean;
  onSelect: (preset: (typeof WEBDAV_PRESETS)[number]) => void;
}) {
  const s = useAppStyles();
  const active = detectWebdavPreset(url);
  return (
    <View style={{ gap: 8 }}>
      <View style={s.presetRow}>
        {WEBDAV_PRESETS.map(preset => {
          const selected = active?.key === preset.key;
          return (
            <Pressable
              key={preset.key}
              accessibilityRole="button"
              disabled={disabled}
              accessibilityState={{ selected, disabled }}
              onPress={() => onSelect(preset)}
              style={({ pressed }) => [
                s.presetChip,
                selected && s.presetChipActive,
                (disabled || pressed) && s.dim,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[s.presetChipText, selected && s.presetChipTextActive]}
              >
                {preset.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {active?.tip ? <Text style={s.muted}>{active.tip}</Text> : null}
    </View>
  );
}
