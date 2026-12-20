import React from 'react'
import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { getConflictPlaintextRows } from '../../../public/conflict-diff';
import { vault } from "../vault";
import { Button, SectionHeading } from "../ui/controls";
import type { Conflict, VaultDoc } from "../../public-types";
import { Report } from '../vaultPresentation'
import { useAppStyles } from '../ui/appStyles'

export function ConflictCard({
  conflict,
  report,
}: {
  conflict: Conflict;
  report: Report;
}) {
  const s = useAppStyles();
  const [docs, setDocs] = useState<(VaultDoc | null)[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showPlaintext, setShowPlaintext] = useState(false);
  useEffect(() => {
    setShowPlaintext(false);
    setDocs([]);
    setLoadFailed(false);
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
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [conflict]);

  const plaintextRows = showPlaintext
    ? getConflictPlaintextRows(
        conflict.entries.map((entry, idx) =>
          entry.doc
            ? (docs[idx] as Record<string, unknown> | null) || null
            : { deleted: true },
        ),
      )
    : [];

  return (
    <View style={s.card}>
      <SectionHeading title="并发修改" icon="warning" />
      <Text style={s.muted}>选择保留版本，或将账号另存以保留两版。</Text>
      {conflict.fields?.length ? (
        <Text style={s.muted}>差异字段：{conflict.fields.join('、')}</Text>
      ) : null}
      <Button
        secondary
        title={showPlaintext ? '隐藏明文差异' : '显示明文差异对比'}
        onPress={() => setShowPlaintext(prev => !prev)}
      />
      {showPlaintext ? (
        <View style={s.history}>
          {plaintextRows.length ? (
            plaintextRows.map(row => (
              <View key={row.field} style={{ marginBottom: 8 }}>
                <Text style={s.label}>
                  {row.label}
                  {row.differs ? '（存在差异）' : ''}
                </Text>
                {row.values.map((val, idx) => (
                  <Text key={idx} selectable style={s.body}>
                    版本 {idx + 1}：{val || '（空）'}
                  </Text>
                ))}
              </View>
            ))
          ) : (
            <Text style={s.muted}>未检测到可展示的字段差异。</Text>
          )}
        </View>
      ) : null}
      {conflict.entries.map((entry, i) => (
        <View key={i} style={s.history}>
          <Text style={s.label}>
            版本 {i + 1} ·{' '}
            {entry.doc
              ? docs[i]?.title || docs[i]?.name || (loadFailed ? '解密失败' : '读取中…')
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
          <Button
            title="使用此版本"
            onPress={() =>
              Alert.alert('确认选择？', '其他冲突版本将被当前选择替代。', [
                { text: '取消', style: 'cancel' },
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
