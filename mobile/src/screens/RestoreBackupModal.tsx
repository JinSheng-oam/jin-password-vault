import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { native, vault } from '../vault';
import { Button, Field, SectionHeading } from '../ui/controls';
import { ModalScreen } from '../ui/ScreenLayout';
import { Report } from '../vaultPresentation';
import { s } from '../ui/appStyles';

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
  const [backupText, setBackupText] = useState(initialText);
  const [password, setPassword] = useState('');
  const [restoring, setRestoring] = useState(false);

  if (!visible) {
    return null;
  }

  return (
    <ModalScreen
      title="从离线加密备份恢复"
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <SectionHeading title="离线加密备份数据" icon="folder" />
        <Field
          label="加密备份数据 (JSON)"
          placeholder='粘贴 {"type":"utpm-encrypted-backup",...}'
          value={backupText}
          onChange={setBackupText}
          multiline
        />
        <Field
          label="备份库主密码"
          placeholder="输入备份创建时的主密码"
          value={password}
          onChange={setPassword}
          secret
        />
        <Button
          title={restoring ? '正在验证并导入…' : '验证并还原密码库'}
          disabled={restoring || !backupText.trim() || !password}
          onPress={() =>
            report(async () => {
              setRestoring(true);
              try {
                const count = await vault.importEncryptedBackup(
                  backupText,
                  password,
                );
                close();
                setBackupText('');
                setPassword('');
                Alert.alert(
                  '恢复成功',
                  `成功从加密备份中恢复 ${count} 个账号！`,
                );
              } finally {
                setRestoring(false);
              }
            })
          }
        />
        <Button secondary title="取消" onPress={close} />
      </View>
    </ModalScreen>
  );
}
