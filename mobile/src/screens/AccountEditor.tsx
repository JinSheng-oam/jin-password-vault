import React from 'react';
import { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, ToastAndroid, View } from 'react-native';
import { computeTotp, native, parseTotpInput, vault } from "../vault";
import { radius, spacing, useTheme } from "../ui/theme";
import { Button, Field, SectionHeading } from "../ui/controls";
import { GlassSwitch as Switch } from '../ui/GlassSwitch';
import { LiquidGlassSegmentedControl } from "../ui/LiquidGlassSegmentedControl";
import { ModalScreen } from "../ui/ScreenLayout";
import type { VaultDoc } from "../../public-types";
import { Report } from '../vaultPresentation';
import { useAppStyles } from '../ui/appStyles';
import { GroupPicker } from './GroupPicker';
import { feedback } from '../ui/feedback';
import { entryTags, normalizeTags } from '../../../public/entry-tags';
import { savedLocally } from '../../../public/save-status';
import { entryType, normalizeTotpConfig, typeLabel } from '../../../public/entry-policy';
import { evaluatePasswordStrength } from '../../../public/password-health';
import {
  DEFAULT_GENERATOR_OPTIONS,
  PasswordGeneratorControls,
  generateConfiguredPassword,
} from '../ui/PasswordGeneratorControls';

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
  const s = useAppStyles();
  const [draft, setDraft] = useState(doc);
  const [shown, setShown] = useState(false);
  const [historyShown, setHistoryShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [otp, setOtp] = useState({ code: '', remaining: 0 });
  const [otpError, setOtpError] = useState('');
  const [tagsText, setTagsText] = useState(() => entryTags(doc).join(', '));
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [genOptions, setGenOptions] = useState(DEFAULT_GENERATOR_OPTIONS);
  const strength = draft.password ? evaluatePasswordStrength(draft.password) : null;
  const update = (field: string, value: unknown) =>
    setDraft(current => ({ ...current, [field]: value }));
  useEffect(() => {
    setOtp({ code: '', remaining: 0 });
    setOtpError('');
    if (!draft.totp || /^otpauth:\/\//i.test(draft.totp.trim())) {
      return;
    }
    let cancelled = false;
    let computing = false;
    let lastSlot = -1;
    let currentCode = '';
    const cfg = normalizeTotpConfig(draft.totpConfig);
    const period = cfg.period || 30;
    const tick = async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const slot = Math.floor(nowSec / period);
      const remaining = period - (nowSec % period);
      if (slot === lastSlot && currentCode) {
        if (!cancelled) {
          setOtp(prev => (prev.remaining === remaining ? prev : { code: currentCode, remaining }));
        }
        return;
      }
      if (computing) return;
      computing = true;
      setOtp({ code: '', remaining: 0 });
      try {
        const next = await computeTotp(draft.totp || '', draft.totpConfig);
        if (!cancelled && Math.floor(Date.now() / 1000 / period) === slot) {
          lastSlot = slot;
          currentCode = next.code;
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
      } finally {
        computing = false;
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [draft.totp, draft.totpConfig]);
  const save = () =>
    report(async () => {
      setSaving(true);
      try {
        let next: VaultDoc = {
          ...draft,
          tags: normalizeTags(tagsText.split(/[,，]/).map(item => item.trim()).filter(Boolean)),
        };
        if (next.totp?.trim()) {
          const parsed = parseTotpInput(next.totp, next.totpConfig);
          next = { ...next, totp: parsed.secret, totpConfig: parsed.totpConfig };
        } else if (next.totpConfig) {
          next = { ...next, totpConfig: normalizeTotpConfig(next.totpConfig) };
        }
        await vault.saveAccount(next);
        if (Platform.OS === 'android' && ToastAndroid?.show) {
          ToastAndroid.show(savedLocally(vault.coordinator.getStatus()), ToastAndroid.SHORT);
        }
        close();
      } finally {
        setSaving(false);
      }
    });
  const templateType = entryType(draft);
  const { currentTheme, preferences } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  return (
    <ModalScreen
      title={original ? '账号详情' : '新增账号'}
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View
        style={[
          s.card,
          {
            backgroundColor: c.surface,
            borderColor: c.line,
            borderRadius: isGlass ? 20 : 16,
          },
        ]}
      >
        <View style={editorStyles.badgeRow}>
          <View
            style={[
              editorStyles.typeBadge,
              { backgroundColor: c.favorite, borderColor: c.favoriteBorder },
            ]}
          >
            <Text style={[editorStyles.typeBadgeText, { color: c.primary }]}>
              {typeLabel(draft)}
            </Text>
          </View>
          {entryTags(draft).map(tag => (
            <View
              key={tag}
              style={[editorStyles.tagBadge, { backgroundColor: c.soft }]}
            >
              <Text style={[editorStyles.tagBadgeText, { color: c.muted }]}>
                #{tag}
              </Text>
            </View>
          ))}
        </View>

        <View style={s.field}>
          <Text style={[s.label, { color: c.ink }]}>记录模板</Text>
          {!original ? (
            <LiquidGlassSegmentedControl
              options={[
                { value: 'login', label: '登录凭证', accessibilityLabel: '切换模板为登录凭证' },
                { value: 'card', label: '银行卡', accessibilityLabel: '切换模板为银行卡' },
                { value: 'note', label: '安全笔记', accessibilityLabel: '切换模板为安全笔记' },
                { value: 'identity', label: '身份信息', accessibilityLabel: '切换模板为身份信息' },
              ]}
              value={String(templateType)}
              onChange={next => update('templateType', next)}
              isGlass={isGlass}
              dark={currentTheme.dark}
              opaque={preferences.reduceTransparency || preferences.glassQuality === 'eco'}
              enhanced={preferences.glassQuality === 'enhanced'}
              primaryColor={c.primary}
            />
          ) : (
            <View style={editorStyles.readonlyTemplatePillWrap}>
              <View
                style={[
                  editorStyles.typeBadge,
                  { backgroundColor: c.primary, borderColor: c.primary },
                ]}
              >
                <Text style={[editorStyles.typeBadgeText, { color: c.onPrimary }]}>
                  {typeLabel(draft)}
                </Text>
              </View>
            </View>
          )}
        </View>

        {templateType === 'card' ? (
          <>
            <Field
              label="卡片 / 银行机构名称"
              value={draft.title || ''}
              onChange={v => update('title', v)}
            />
            <Field
              label="持卡人姓名"
              value={draft.cardholder || ''}
              onChange={v => update('cardholder', v)}
            />
            <Field
              label="银行卡号"
              value={draft.number || ''}
              onChange={v => update('number', v)}
              secret={!shown}
              keyboardType="number-pad"
            />
            <Button
              secondary
              title="复制银行卡号"
              onPress={() => report(() => native.copy(draft.number || ''))}
            />
            <View style={s.row}>
              <View style={s.grow}>
                <Field
                  label="有效期月 (MM)"
                  value={draft.expMonth || ''}
                  onChange={v => update('expMonth', v)}
                  keyboardType="number-pad"
                />
              </View>
              <View style={s.grow}>
                <Field
                  label="有效期年 (YYYY)"
                  value={draft.expYear || ''}
                  onChange={v => update('expYear', v)}
                  keyboardType="number-pad"
                />
              </View>
            </View>
            <Field
              label="CVV / 安全码 (3-4位)"
              value={draft.cvv || ''}
              onChange={v => update('cvv', v)}
              secret={!shown}
              keyboardType="number-pad"
            />
            <Field
              label="取款 / 支付 PIN"
              value={draft.pin || ''}
              onChange={v => update('pin', v)}
              secret={!shown}
              keyboardType="number-pad"
            />
            <View style={s.row}>
              <View style={s.grow}>
                <Button
                  secondary
                  title={shown ? '隐藏敏感信息' : '显示卡号与安全码'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.grow}>
                <Button
                  secondary
                  title="复制 CVV"
                  onPress={() => report(() => native.copy(draft.cvv || ''))}
                />
              </View>
            </View>
            <Field
              label="备注"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
            />
          </>
        ) : templateType === 'note' ? (
          <>
            <Field
              label="笔记标题"
              value={draft.title || ''}
              onChange={v => update('title', v)}
            />
            {shown ? (
              <Field
                label="安全笔记正文"
                value={draft.content || ''}
                onChange={v => update('content', v)}
                multiline
              />
            ) : (
              <View style={s.field}>
                <Text style={[s.label, { color: c.ink }]}>安全笔记正文</Text>
                <View
                  accessibilityLabel="安全笔记正文已隐藏"
                  style={[
                    editorStyles.maskedNoteBox,
                    {
                      backgroundColor: currentTheme.dark
                        ? 'rgba(30, 41, 59, 0.72)'
                        : '#F1F5F9',
                      borderColor: currentTheme.dark
                        ? 'rgba(148, 163, 184, 0.36)'
                        : '#CBD5E1',
                    },
                  ]}
                >
                  <Text style={[s.muted, { color: c.muted }]}>
                    {draft.content
                      ? '••••••••••••（点击下方“明文查看正文”查看或编辑）'
                      : '正文为空，点击“明文查看正文”开始填写'}
                  </Text>
                </View>
              </View>
            )}
            <View style={s.row}>
              <View style={s.grow}>
                <Button
                  secondary
                  title={shown ? '遮罩笔记正文' : '明文查看正文'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.grow}>
                <Button
                  secondary
                  title="复制笔记正文"
                  onPress={() => report(() => native.copy(draft.content || ''))}
                />
              </View>
            </View>
            <Field
              label="备注"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
            />
          </>
        ) : templateType === 'identity' ? (
          <>
            <Field
              label="身份条目标题"
              value={draft.title || ''}
              onChange={v => update('title', v)}
            />
            <Field
              label="真实姓名"
              value={draft.fullName || ''}
              onChange={v => update('fullName', v)}
            />
            <Field
              label="证件号码"
              value={draft.idNumber || ''}
              onChange={v => update('idNumber', v)}
              secret={!shown}
            />
            <View style={s.row}>
              <View style={s.grow}>
                <Button
                  secondary
                  title={shown ? '隐藏证件号' : '显示证件号'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.grow}>
                <Button
                  secondary
                  title="复制证件号"
                  onPress={() => report(() => native.copy(draft.idNumber || ''))}
                />
              </View>
            </View>
            <Field
              label="手机号码"
              value={draft.phone || ''}
              onChange={v => update('phone', v)}
              keyboardType="phone-pad"
            />
            <Field
              label="电子邮箱"
              value={draft.email || ''}
              onChange={v => update('email', v)}
              keyboardType="email-address"
            />
            <Field
              label="常用地址"
              value={draft.address || ''}
              onChange={v => update('address', v)}
              multiline
            />
            <Field
              label="备注"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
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
            {strength ? (
              <Text
                style={[
                  s.muted,
                  {
                    color:
                      strength.score >= 3
                        ? c.accent
                        : strength.score === 2
                        ? c.primary
                        : c.danger,
                  },
                ]}
              >
                强度：{['极弱', '较弱', '一般', '强', '极强'][strength.score] || '一般'} · {strength.feedback}
              </Text>
            ) : null}
            <View style={s.row}>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  title={shown ? '隐藏密码' : '显示密码'}
                  onPress={() => setShown(!shown)}
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  title="复制密码"
                  onPress={() =>
                    report(() => native.copy(draft.password || ''))
                  }
                />
              </View>
            </View>
            <View style={s.row}>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="key"
                  title="随机密码"
                  onPress={() =>
                    report(async () => {
                      update('password', await generateConfiguredPassword(genOptions));
                      feedback.light();
                    })
                  }
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="settings"
                  title={generatorOpen ? '收起规则' : '生成规则'}
                  onPress={() => setGeneratorOpen(prev => !prev)}
                />
              </View>
            </View>
            {generatorOpen ? (
              <View style={s.history}>
                <PasswordGeneratorControls
                  options={genOptions}
                  onChange={setGenOptions}
                />
              </View>
            ) : null}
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

      <View style={[s.card, { borderRadius: isGlass ? 20 : 16 }]}>
        <SectionHeading title="分组与归档" icon="folder" />
        <GroupPicker
          docs={docs}
          value={draft.groupId || ''}
          onChange={v => update('groupId', v)}
        />
        <Field
          label="标签（逗号分隔）"
          value={tagsText}
          onChange={setTagsText}
        />
        <View style={s.switchRow}>
          <Text style={s.label}>设为常用收藏</Text>
          <Switch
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
        <View style={[s.card, { borderRadius: isGlass ? 20 : 16 }]}>
          <Field
            label="TOTP 密钥（或 otpauth 地址）"
            value={draft.totp || ''}
            onChange={v => update('totp', v)}
            secret
          />
          {typeof native?.scanTotp === 'function' ? (
            <Button
              secondary
              title="扫码添加动态验证码"
              onPress={async () => {
                try {
                  const scanned = await native.scanTotp!();
                  await native.touch?.();
                  const parsed = parseTotpInput(scanned, draft.totpConfig);
                  await computeTotp(parsed.secret, parsed.totpConfig);
                  setDraft(current => ({
                    ...current,
                    totp: parsed.secret,
                    totpConfig: parsed.totpConfig,
                  }));
                  setOtpError('');
                  feedback.light();
                  if (Platform.OS === 'android' && ToastAndroid?.show) {
                    ToastAndroid.show('已识别动态验证码，请保存', ToastAndroid.SHORT);
                  }
                } catch (err) {
                  const scanErr = err as { code?: string; message?: string };
                  if (scanErr?.code === 'TOTP_SCAN_CANCELLED') return;
                  setOtpError(scanErr?.message || '未能识别动态验证码二维码');
                }
              }}
            />
          ) : null}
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
        <View style={[s.card, { borderRadius: isGlass ? 20 : 16 }]}>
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

const editorStyles = StyleSheet.create({
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  readonlyTemplatePillWrap: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  maskedNoteBox: {
    minHeight: 108,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1.2,
    justifyContent: 'center',
  },
  typeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  typeBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  tagBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  tagBadgeText: {
    fontSize: 11,
  },
});
