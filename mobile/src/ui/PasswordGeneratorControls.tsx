import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { native } from '../vault';
import { Field } from './controls';
import { GlassSwitch as Switch } from '../ui/GlassSwitch';
import { useAppStyles } from './appStyles';

export interface GeneratorOptions {
  length: string;
  upper: boolean;
  lower: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
}

export const DEFAULT_GENERATOR_OPTIONS: GeneratorOptions = {
  length: '20',
  upper: true,
  lower: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: true,
};

export async function generateConfiguredPassword(
  options: GeneratorOptions,
): Promise<string> {
  const numericLength = Number(options.length);
  if (
    !/^\d+$/.test(options.length) ||
    numericLength < 8 ||
    numericLength > 128
  ) {
    throw new Error('请输入 8 到 128 之间的整数');
  }
  if (
    !options.upper &&
    !options.lower &&
    !options.digits &&
    !options.symbols
  ) {
    throw new Error('请至少保留一种字符类型');
  }
  if (typeof native.generatePasswordWithOptions === 'function') {
    return native.generatePasswordWithOptions(
      numericLength,
      options.upper,
      options.lower,
      options.digits,
      options.symbols,
      options.avoidAmbiguous,
    );
  }
  return native.generatePassword(Math.max(12, numericLength));
}

export function PasswordGeneratorControls({
  options,
  onChange,
}: {
  options: GeneratorOptions;
  onChange: (next: GeneratorOptions) => void;
}) {
  const s = useAppStyles();
  const toggles: Array<{
    key: keyof Omit<GeneratorOptions, 'length'>;
    label: string;
  }> = [
    { key: 'upper', label: '大写字母 (A-Z)' },
    { key: 'lower', label: '小写字母 (a-z)' },
    { key: 'digits', label: '数字 (0-9)' },
    { key: 'symbols', label: '特殊符号 (!@#$...)' },
    { key: 'avoidAmbiguous', label: '排除易混字符 (I/l/1/O/0)' },
  ];

  return (
    <View style={{ gap: 12 }}>
      <View style={[s.presetRow, { flexWrap: 'wrap' }]}>
        {['12', '16', '20', '24', '32'].map(preset => {
          const active = options.length === preset;
          return (
            <Pressable
              key={preset}
              accessibilityRole="button"
              accessibilityLabel={`预设长度 ${preset} 位`}
              accessibilityState={{ selected: active }}
              hitSlop={4}
              onPress={() => onChange({ ...options, length: preset })}
              style={({ pressed }) => [
                s.presetChip,
                { minWidth: 58, paddingHorizontal: 8 },
                active && s.presetChipActive,
                pressed && s.dim,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[s.presetChipText, active && s.presetChipTextActive]}
              >
                {preset} 位
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Field
        label="密码长度（8–128）"
        value={options.length}
        onChange={length => onChange({ ...options, length })}
        keyboardType="number-pad"
      />
      {toggles.map(item => (
        <View key={item.key} style={s.switchRow}>
          <Text style={[s.body, s.grow]}>{item.label}</Text>
          <Switch
            accessibilityLabel={item.label}
            value={options[item.key]}
            onValueChange={val => onChange({ ...options, [item.key]: val })}
          />
        </View>
      ))}
    </View>
  );
}
