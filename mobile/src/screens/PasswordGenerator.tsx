import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { native } from "../vault";
import { Button, Field, SectionHeading } from "../ui/controls";
import { ModalScreen } from "../ui/ScreenLayout";
import { Report } from '../vaultPresentation';
import { s } from '../ui/appStyles';
import { feedback } from '../ui/feedback';

export function PasswordGenerator({
  close,
  report,
}: {
  close: () => void;
  report: Report;
}) {
  const [length, setLength] = useState('20');
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);
  return (
    <ModalScreen
      title={'密码生成器'}
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <SectionHeading title="高强度随机密码" icon="key" />
        <Text style={s.body}>包含大写字母、小写字母、数字及符号。</Text>
        <View style={s.presetRow}>
          {['16', '20', '24', '32'].map(preset => {
            const active = length === preset;
            return (
              <Pressable
                key={preset}
                accessibilityRole="button"
                accessibilityLabel={`预设长度 ${preset} 位`}
                accessibilityState={{ selected: active }}
                hitSlop={4}
                onPress={() => setLength(preset)}
                style={[s.presetChip, active && s.presetChipActive]}
              >
                <Text
                  style={[s.presetChipText, active && s.presetChipTextActive]}
                >
                  {preset} 位
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Field
          label="密码长度（12–128）"
          value={length}
          onChange={setLength}
          keyboardType="number-pad"
        />
        <Button
          title="生成密码"
          onPress={() =>
            report(async () => {
              if (
                !/^\d+$/.test(length) ||
                Number(length) < 12 ||
                Number(length) > 128
              ) {
                throw new Error('请输入 12 到 128 之间的整数');
              }
              const pwd = await native.generatePassword(Number(length));
              setValue(pwd);
              setVisible(false);
              feedback.light();
            })
          }
        />
      </View>
      {value ? (
        <View style={s.card}>
          <Text style={s.label}>生成结果</Text>
          <View style={s.generatedBox}>
            <Text selectable={visible} style={s.generatedText}>
              {visible ? value : '••••••••••••••••••••'}
            </Text>
          </View>
          <View style={s.row}>
            <View style={s.grow}>
              <Button
                secondary
                title={visible ? '隐藏密码' : '显示密码'}
                onPress={() => setVisible(!visible)}
              />
            </View>
            <View style={s.grow}>
              <Button
                title="复制密码"
                onPress={() =>
                  report(async () => {
                    feedback.light();
                    await native.copy(value);
                  })
                }
              />
            </View>
          </View>
          <Text style={s.muted}>复制后 30 秒清理本次剪贴板内容。</Text>
        </View>
      ) : null}
    </ModalScreen>
  );
}
