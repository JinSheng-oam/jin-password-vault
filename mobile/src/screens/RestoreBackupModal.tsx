import React from 'react'
import { useState } from 'react';
import { Alert, Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { vault } from "../vault";
import { Button, Field, SectionHeading } from "../ui/controls";
import { PageHeader } from "../ui/ScreenLayout";
import { Report } from '../vaultPresentation'
import { s } from '../ui/appStyles'

export function RestoreBackupModal({
  visible,
  close,
  report,
}: {
  visible: boolean;
  close: () => void;
  report: Report;
}) {
  const [backupText, setBackupText] = useState('');
  const [password, setPassword] = useState('');
  const [restoring, setRestoring] = useState(false);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={s.full}>
        <PageHeader title="从离线加密备份恢复" onBack={close} />
        <ScrollView
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={s.card}>
            <SectionHeading title="导入加密灾备数据" icon="shield" />
            <Text style={s.body}>
              请粘贴导出的 JSON 加密备份文本，并输入该备份对应的开门主密码。
            </Text>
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
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
