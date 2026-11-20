import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { native } from '../vault';
import { Button, SectionHeading } from '../ui/controls';
import { ModalScreen } from '../ui/ScreenLayout';
import {
  DEFAULT_GENERATOR_OPTIONS,
  PasswordGeneratorControls,
  generateConfiguredPassword,
} from '../ui/PasswordGeneratorControls';
import { Report } from '../vaultPresentation';
import { useAppStyles } from '../ui/appStyles';
import { feedback } from '../ui/feedback';

export function PasswordGenerator({
  close,
  report,
}: {
  close: () => void;
  report: Report;
}) {
  const s = useAppStyles();
  const [options, setOptions] = useState(DEFAULT_GENERATOR_OPTIONS);
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);

  return (
    <ModalScreen
      title="密码生成器"
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <SectionHeading title="可配置随机密码" icon="key" />
        <PasswordGeneratorControls options={options} onChange={setOptions} />
        <Button
          title="生成密码"
          onPress={() =>
            report(async () => {
              const pwd = await generateConfiguredPassword(options);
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
