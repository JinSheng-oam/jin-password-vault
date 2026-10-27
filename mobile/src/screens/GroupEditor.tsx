import React from 'react'
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { native, vault } from "../vault";
import { Button, Field } from "../ui/controls";
import { ModalScreen } from "../ui/ScreenLayout";
import type { VaultDoc } from "../../public-types";
import { Report } from '../vaultPresentation'
import { s } from '../ui/appStyles'
import { GroupPicker } from './GroupPicker'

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
          onPress={() =>
            Alert.alert('删除分组？', '分组必须没有账号和子分组。', [
              { text: '取消' },
              {
                text: '删除',
                style: 'destructive',
                onPress: () =>
                  report(async () => {
                    await vault.remove(original);
                    close();
                  }),
              },
            ])
          }
        />
      ) : null}
    </ModalScreen>
  );
}
