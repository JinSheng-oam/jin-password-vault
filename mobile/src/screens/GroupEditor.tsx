import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import { native, vault } from "../vault";
import { Button, Field, SectionHeading } from "../ui/controls";
import { ModalScreen } from "../ui/ScreenLayout";
import type { VaultDoc } from "../../public-types";
import { Report } from '../vaultPresentation';
import { useAppStyles } from '../ui/appStyles';
import { GroupPicker } from './GroupPicker';
import { feedback } from '../ui/feedback';

export function GroupEditor({
  doc,
  docs,
  close,
  report,
}: {
  doc: VaultDoc;
  docs: VaultDoc[];
  close: () => void;
  report: Report;
}) {
  const s = useAppStyles();
  const [draft, setDraft] = useState(doc);
  const [saving, setSaving] = useState(false);
  const original = docs.find(d => d._id === doc._id);
  return (
    <ModalScreen
      title={original ? '编辑分组' : '新增分组'}
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <SectionHeading title={original ? '分组设置' : '创建新分组'} icon="folder" />
        <Field
          label="分组名称"
          value={draft.name || ''}
          onChange={name => setDraft({ ...draft, name })}
        />
        <GroupPicker
          docs={docs}
          value={draft.parentId || ''}
          allowRoot
          exclude={doc._id}
          onChange={parentId => setDraft({ ...draft, parentId })}
        />
      </View>
      <Button
        title={saving ? '正在保存…' : '保存分组'}
        disabled={saving}
        onPress={() =>
          report(async () => {
            setSaving(true);
            try {
              await vault.saveGroup(draft, original);
              feedback.light();
              close();
            } finally {
              setSaving(false);
            }
          })
        }
      />
      {original ? (
        <Button
          danger
          disabled={saving}
          title="删除空分组"
          onPress={() => {
            feedback.medium();
            Alert.alert('删除分组？', '分组必须没有账号和子分组。', [
              { text: '取消', style: 'cancel' },
              {
                text: '删除',
                style: 'destructive',
                onPress: () =>
                  report(async () => {
                    setSaving(true);
                    try {
                      await vault.remove(original);
                      close();
                    } finally {
                      setSaving(false);
                    }
                  }),
              },
            ]);
          }}
        />
      ) : null}
    </ModalScreen>
  );
}
