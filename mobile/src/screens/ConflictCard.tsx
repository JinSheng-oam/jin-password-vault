import React from 'react'
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { vault } from "../vault";
import { Button, SectionHeading } from "../ui/controls";
import type { Conflict, VaultDoc } from "../../public-types";
import { Report } from '../vaultPresentation'
import { s } from '../ui/appStyles'

export function ConflictCard({
  conflict,
  report,
}: {
  conflict: Conflict;
  report: Report;
}) {
  const [docs, setDocs] = useState<(VaultDoc | null)[]>([]);
  const [shown, setShown] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all(
      conflict.entries.map(entry =>
        entry.doc?._id.startsWith('account/')
          ? vault.decrypt(entry.doc)
          : Promise.resolve(entry.doc),
      ),
    )
      .then(values => {
        if (!cancelled) {
          setDocs(values);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [conflict]);
  return (
    <View style={s.card}>
      <SectionHeading title="并发修改" icon="warning" />
      <Text style={s.muted}>选择保留版本，或将账号另存以保留两版。</Text>
      {conflict.fields?.length ? (
        <Text style={s.muted}>差异字段：{conflict.fields.join('、')}（密码与 TOTP 值不在此显示）</Text>
      ) : null}
      {conflict.entries.map((entry, i) => (
        <View key={i} style={s.history}>
          <Text style={s.label}>
            版本 {i + 1} ·{' '}
            {entry.doc
              ? docs[i]?.title || docs[i]?.name || '读取中…'
              : '删除此记录'}
          </Text>
          {docs[i]?.username ? (
            <Text style={s.body}>用户名：{docs[i]?.username}</Text>
          ) : null}
          {docs[i]?.link ? (
            <Text style={s.body}>网址：{docs[i]?.link}</Text>
          ) : null}
          {docs[i]?.remark ? (
            <Text style={s.body}>备注：{docs[i]?.remark}</Text>
          ) : null}
          {docs[i]?.password ? (
            <>
              <Text selectable style={s.body}>
                {shown === i ? docs[i]?.password : '••••••••••••'}
              </Text>
              <Button
                secondary
                title={shown === i ? '隐藏密码' : '显示此版本密码'}
                onPress={() => setShown(shown === i ? null : i)}
              />
            </>
          ) : null}
          <Button
            title="使用此版本"
            onPress={() =>
              Alert.alert('确认选择？', '其他冲突版本将被当前选择替代。', [
                { text: '取消' },
                {
                  text: '确认',
                  onPress: () => report(() => vault.resolve(conflict, i)),
                },
              ])
            }
          />
          {entry.doc &&
          conflict.id.startsWith('account/') &&
          conflict.entries.length === 2 &&
          conflict.entries[1 - i].doc ? (
            <Button
              secondary
              title="另存此版本，保留另一版"
              onPress={() => report(() => vault.resolve(conflict, 1 - i, i))}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}
