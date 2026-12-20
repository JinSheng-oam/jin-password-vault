import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { native, vault } from '../vault';
import { Button, Field, SectionHeading } from '../ui/controls';
import { ModalScreen } from '../ui/ScreenLayout';
import { Report } from '../vaultPresentation';
import { useAppStyles } from '../ui/appStyles';

export function RestoreBackupModal({
  visible,
  close,
  report,
  initialText = '',
}: {
  visible: boolean;
  close: () => void;
  report: Report;
  initialText?: string;
}) {
  const s = useAppStyles();
  const [backupText, setBackupText] = useState(initialText);
  const [password, setPassword] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof vault.previewEncryptedBackup>> | null>(null);

  if (!visible) {
    return null;
  }

  return (
    <ModalScreen
      title="从离线加密备份恢复"
      close={() => { if (!restoring) close(); }}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <SectionHeading title="离线加密备份数据" icon="folder" />
        <Field
          label="加密备份数据 (JSON)"
          placeholder='粘贴 {"type":"utpm-encrypted-backup",...}'
          value={backupText}
          editable={!restoring}
          onChange={value => { setBackupText(value); setPreview(null); }}
          multiline
          maxHeight={180}
        />
        <Field
          label="备份库主密码"
          placeholder="输入备份创建时的主密码"
          value={password}
          editable={!restoring}
          onChange={value => { setPassword(value); setPreview(null); }}
          secret
        />
        {preview ? (
          <Text style={s.body} accessibilityLiveRegion="polite">
            {`已验证备份，包含 ${preview.accounts} 个账号。${preview.merge ? '将合并到本机现有库，冲突需处理。' : '将在本机恢复密码库。'}${preview.connected ? '开启双向同步后，恢复结果可传播到其他设备。' : '当前没有同步连接。'}`}
          </Text>
        ) : null}
        <Button
          title={restoring ? '处理中…' : preview ? '确认恢复到本机' : '验证并预览备份'}
          disabled={restoring || !backupText.trim() || !password}
          onPress={() =>
            report(async () => {
              setRestoring(true);
              try {
                if (!preview) {
                  setPreview(await vault.previewEncryptedBackup(backupText, password));
                  return;
                }
                const count = await vault.importEncryptedBackup(
                  backupText,
                  password,
                );
                close();
                setBackupText('');
                setPassword('');
                setPreview(null);
                Alert.alert(
                  '恢复成功',
                  `恢复完成，本机密码库现有 ${count} 个账号。`,
                );
              } finally {
                setRestoring(false);
              }
            })
          }
        />
        <Button secondary title="取消" disabled={restoring} onPress={close} />
      </View>
    </ModalScreen>
  );
}
