import React from 'react';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, ToastAndroid, View } from 'react-native';
import { native, vault } from "../vault";
import { colors as C, radius, spacing } from "../ui/theme";
import { Button, Field, SectionHeading } from "../ui/controls";
import { ModalScreen } from "../ui/ScreenLayout";
import type { VaultDoc } from "../../public-types";
import { Report } from '../vaultPresentation';
import { s } from '../ui/appStyles';
import { GroupPicker } from './GroupPicker';
import { feedback } from '../ui/feedback';
import { entryTags } from '../../../public/entry-tags';
import { savedLocally } from '../../../public/save-status';
import { typeLabel } from '../../../public/entry-policy';

export function AccountEditor({
  doc,
  original,
  docs,
  close,
  report,
}: {
  doc: VaultDoc;
  original?: VaultDoc;
  docs: VaultDoc[];
  close: () => void;
  report: Report;
}) {
  const [draft, setDraft] = useState(doc);
  const [shown, setShown] = useState(false);
  const [historyShown, setHistoryShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [otp, setOtp] = useState({ code: '', remaining: 0 });
  const [otpError, setOtpError] = useState('');
  const update = (field: string, value: unknown) =>
    setDraft(current => ({ ...current, [field]: value }));
  useEffect(() => {
    if (!draft.totp || draft.totp.startsWith('otpauth://')) {
      setOtp({ code: '', remaining: 0 });
      setOtpError('');
      return;
    }
    let cancelled = false;
    const refresh = async () => {
      try {
        const next = JSON.parse(await native.totp(draft.totp || ''));
        if (!cancelled) {
          setOtp(prev =>
            prev.code === next.code && prev.remaining === next.remaining
              ? prev
              : next,
          );
          setOtpError('');
        }
      } catch (_) {
        if (!cancelled) {
          setOtpError('验证码密钥无效');
        }
      }
    };
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [draft.totp]);
  const save = () =>
    report(async () => {
      setSaving(true);
      try {
        let next = draft;
        if (next.totp?.startsWith('otpauth://')) {
          const uri = new URL(next.totp);
          if (
            uri.hostname !== 'totp' ||
            (uri.searchParams.get('algorithm') || 'SHA1').toUpperCase() !==
              'SHA1' ||
            Number(uri.searchParams.get('digits') || 6) !== 6 ||
            Number(uri.searchParams.get('period') || 30) !== 30
          ) {
            throw new Error('首版支持 SHA1、6 位、30 秒 TOTP');
          }
          next = { ...next, totp: uri.searchParams.get('secret') || '' };
        }
        await vault.saveAccount(next);
        ToastAndroid.show(savedLocally(vault.coordinator.getStatus()), ToastAndroid.SHORT);
        close();
      } finally {
        setSaving(false);
      }
    });
  const templateType = Object.prototype.hasOwnProperty.call(draft, 'templateType') ? draft.templateType : 'login';
  return (
    <ModalScreen
      title={original ? '账号详情' : '新增账号'}
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <View style={editorStyles.badgeRow}>
          <View style={editorStyles.typeBadge}>
            <Text style={editorStyles.typeBadgeText}>{typeLabel(draft)}</Text>
          </View>
          {entryTags(draft).map(tag => (
            <View key={tag} style={editorStyles.tagBadge}>
              <Text style={editorStyles.tagBadgeText}>#{tag}</Text>
            </View>
          ))}
        </View>

        <View style={s.field}>
          <Text style={s.label}>记录模板</Text>
          <View style={s.templateChips}>
            {[
              { id: 'login', label: '账号密码' },
              { id: 'card', label: '银行卡' },
              { id: 'note', label: '安全便签' },
            ].filter(t => original ? t.id === templateType : t.id === 'login').map(t => {
              const isSelected = templateType === t.id;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="button"
                  accessibilityLabel={'切换模板为' + t.label}
                  accessibilityState={{ selected: isSelected }}
                  hitSlop={4}
                  onPress={() => update('templateType', t.id)}
                  style={[s.templateChip, isSelected && s.selectedTemplateChip]}
                >
                  <Text
                    style={[
                      s.templateChipText,
                      isSelected && s.selectedTemplateChipText,
                    ]}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {templateType === 'card' ? (
          <>
            <Field
              label="卡片 / 银行机构名称"
              value={draft.title || ''}
              onChange={v => update('title', v)}
            />
            <Field
              label="银行卡号"
              value={draft.username || ''}
              onChange={v => update('username', v)}
            />
            <Button
              secondary
              title="复制银行卡号"
              onPress={() => report(() => native.copy(draft.username || ''))}
            />
            <Field
              label="CVV / 安全码 (3-4位)"
              value={draft.password || ''}
              onChange={v => update('password', v)}
              secret={!shown}
              keyboardType="number-pad"
            />
            <View style={s.row}>
              <View style={s.grow}>
                <Button
                  secondary
                  title={shown ? '隐藏 CVV' : '显示 CVV'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.grow}>
                <Button
                  secondary
                  title="复制 CVV"
                  onPress={() =>
                    report(() => native.copy(draft.password || ''))
                  }
                />
              </View>
            </View>
            <Field
              label="发卡机构 / 网银地址"
              value={draft.link || ''}
              onChange={v => update('link', v)}
              keyboardType="url"
            />
            <Field
              label="有效期 / 持卡人姓名 / 备注"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
            />
          </>
        ) : templateType === 'note' ? (
          <>
            <Field
              label="便签标题"
              value={draft.title || ''}
              onChange={v => update('title', v)}
            />
            <Field
              label="保密便签正文"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
              secret={!shown}
            />
            <View style={s.row}>
              <View style={s.grow}>
                <Button
                  secondary
                  title={shown ? '遮罩便签正文' : '明文查看正文'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.grow}>
                <Button
                  secondary
                  title="复制便签正文"
                  onPress={() => report(() => native.copy(draft.remark || ''))}
                />
              </View>
            </View>
            <Field
              label="关联网址 / 来源说明 (可选)"
              value={draft.link || ''}
              onChange={v => update('link', v)}
              keyboardType="url"
            />
            <Field
              label="关联口令 / 密码 (可选)"
              value={draft.password || ''}
              onChange={v => update('password', v)}
              secret
            />
          </>
        ) : (
          <>
            <Field
              label="账号名称"
              value={draft.title || ''}
              onChange={v => update('title', v)}
            />
            <Field
              label="用户名"
              value={draft.username || ''}
              onChange={v => update('username', v)}
            />
            <Button
              secondary
              title="复制用户名"
              onPress={() => report(() => native.copy(draft.username || ''))}
            />
            <Field
              label="密码"
              value={draft.password || ''}
              onChange={v => update('password', v)}
              secret={!shown}
            />
            <View style={s.row}>
              <View style={s.grow}>
                <Button
                  secondary
                  title={shown ? '隐藏密码' : '显示密码'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.grow}>
                <Button
                  secondary
                  title="复制密码"
                  onPress={() =>
                    report(() => native.copy(draft.password || ''))
                  }
                />
              </View>
            </View>
            <Button
              secondary
              title="生成 20 位随机密码"
              onPress={() =>
                report(async () =>
                  update('password', await native.generatePassword(20)),
                )
              }
            />
            <Field
              label="网址"
              value={draft.link || ''}
              onChange={v => update('link', v)}
              keyboardType="url"
            />
            <Field
              label="备注"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
            />
          </>
        )}
      </View>

      <View style={s.card}>
        <SectionHeading title="分组与归档" icon="folder" />
        <GroupPicker
          docs={docs}
          value={draft.groupId || ''}
          onChange={v => update('groupId', v)}
        />
        <View style={s.switchRow}>
          <Text style={s.label}>设为常用收藏</Text>
          <Switch
            trackColor={{ false: C.line, true: C.accent }}
            thumbColor="#FFFFFF"
            accessibilityLabel="收藏账号"
            value={!!draft.favorite}
            onValueChange={v => {
              feedback.light();
              update('favorite', v);
            }}
          />
        </View>
      </View>

      {templateType === 'login' ? (
        <View style={s.card}>
          <Field
            label="TOTP 密钥（或 otpauth 地址）"
            value={draft.totp || ''}
            onChange={v => update('totp', v)}
            secret
          />
          {otp.code ? (
            <View style={s.otpBox}>
              <View style={s.otpHeaderRow}>
                <Text style={s.otp}>{otp.code}</Text>
                <View style={s.otpBadge}>
                  <Text style={s.otpBadgeText}>{otp.remaining} 秒后更新</Text>
                </View>
              </View>
              <Button
                secondary
                title="复制验证码"
                onPress={() =>
                  report(async () => {
                    feedback.light();
                    await native.copy(otp.code);
                  })
                }
              />
            </View>
          ) : null}
          {otpError ? <Text style={s.error}>{otpError}</Text> : null}
        </View>
      ) : null}
      {(draft.passwordHistory || []).length > 0 ? (
        <View style={s.card}>
          <Button
            secondary
            title={
              historyShown
                ? '隐藏密码历史'
                : `密码历史（${draft.passwordHistory!.length}）`
            }
            onPress={() => setHistoryShown(!historyShown)}
          />
          {historyShown
            ? draft.passwordHistory!.map((entry, i) => (
                <View key={i} style={s.history}>
                  <Text style={s.muted}>
                    {new Date(entry.updateAt).toLocaleString()}
                  </Text>
                  <Text style={s.body}>••••••••••••</Text>
                  <Button
                    secondary
                    title="复制此历史密码"
                    onPress={() =>
                      report(async () => {
                        feedback.light();
                        await native.copy(entry.value);
                      })
                    }
                  />
                </View>
              ))
            : null}
        </View>
      ) : null}
      <Button
        title={saving ? '正在保存…' : '保存账号'}
        disabled={saving}
        onPress={save}
      />
      {original ? (
        <Button
          danger
          title="删除账号"
          disabled={saving}
          onPress={() => {
            feedback.medium();
            Alert.alert('删除账号？', '删除将同步到电脑。', [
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
            ]);
          }}
        />
      ) : null}
    </ModalScreen>
  );
}

const editorStyles = StyleSheet.create({
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  typeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: C.favorite,
    borderWidth: 1,
    borderColor: C.favoriteBorder,
  },
  typeBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.primary,
  },
  tagBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: C.soft,
  },
  tagBadgeText: {
    fontSize: 11,
    color: C.muted,
  },
});
