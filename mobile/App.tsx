import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  DeviceEventEmitter,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { core, native, vault } from './src/vault';
import { useAutoBiometricUnlock } from './src/useAutoBiometricUnlock';
import { VaultHome, VaultTabs } from './src/VaultHome';
import { colors as C } from './src/ui/theme';
import { AppIcon } from './src/ui/icons';
import { Button, Field, SectionHeading } from './src/ui/controls';
import { ModalScreen, PageHeader } from './src/ui/ScreenLayout';
import { HealthCheckModal } from './src/HealthCheckModal';
import type { Connection, VaultView } from './src/vault';
import type { Conflict, VaultDoc } from './public-types';

type Tab = 'vault' | 'groups' | 'settings' | 'conflicts';
type Report = (action: () => Promise<unknown>) => void;

function RestoreBackupModal({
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

function PasswordGenerator({
  close,
  report,
}: {
  close: () => void;
  report: Report;
}) {
  const [length, setLength] = useState('20');
  const [value, setValue] = useState('');
  const [visible, setVisible] = useState(false);
  return (
    <ModalScreen
      title={'密码生成器'}
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <SectionHeading title="高强度随机密码" icon="key" />
        <Text style={s.body}>包含大写字母、小写字母、数字及符号。</Text>
        <View style={s.presetRow}>
          {['16', '20', '24', '32'].map(preset => {
            const active = length === preset;
            return (
              <Pressable
                key={preset}
                accessibilityRole="button"
                accessibilityLabel={`预设长度 ${preset} 位`}
                onPress={() => setLength(preset)}
                style={[s.presetChip, active && s.presetChipActive]}
              >
                <Text
                  style={[s.presetChipText, active && s.presetChipTextActive]}
                >
                  {preset} 位
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Field label="密码长度（12–128）" value={length} onChange={setLength} />
        <Button
          title="生成密码"
          onPress={() =>
            report(async () => {
              if (
                !/^\d+$/.test(length) ||
                Number(length) < 12 ||
                Number(length) > 128
              ) {
                throw new Error('请输入 12 到 128 之间的整数');
              }
              setValue(await native.generatePassword(Number(length)));
              setVisible(false);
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
                onPress={() => report(() => native.copy(value))}
              />
            </View>
          </View>
          <Text style={s.muted}>复制后 30 秒清理本次剪贴板内容。</Text>
        </View>
      ) : null}
    </ModalScreen>
  );
}
const pathOf = (group: VaultDoc | undefined, docs: VaultDoc[]) => {
  const groups = new Map(
    docs.filter(d => d._id.startsWith('group/')).map(d => [d._id, d]),
  );
  const names: string[] = [];
  const seen = new Set<string>();
  let current = group;
  while (current && !seen.has(current._id)) {
    seen.add(current._id);
    names.unshift(current.name || '未命名分组');
    current = groups.get(current.parentId || '');
  }
  return names.join(' / ');
};
function GroupPicker({
  docs,
  value,
  onChange,
  allowRoot = false,
  exclude = '',
}: {
  docs: VaultDoc[];
  value: string;
  onChange: (id: string) => void;
  allowRoot?: boolean;
  exclude?: string;
}) {
  const [open, setOpen] = useState(false);
  const groups = docs
    .filter(d => d._id.startsWith('group/') && d._id !== exclude)
    .sort((a, b) => pathOf(a, docs).localeCompare(pathOf(b, docs)));
  return (
    <View style={s.field}>
      <Text style={s.label}>{allowRoot ? '父分组' : '所属分组'}</Text>
      <Button
        secondary
        icon="folder"
        title={
          pathOf(
            docs.find(d => d._id === value),
            docs,
          ) || (allowRoot ? '顶级分组' : '选择分组')
        }
        onPress={() => setOpen(true)}
      />
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <View style={s.scrim}>
          <SafeAreaView style={s.sheet}>
            <View style={s.sheetHandle} />
            <Text style={s.h2}>选择分组</Text>
            <ScrollView contentContainerStyle={s.pickerOptions}>
              {allowRoot ? (
                <Button
                  secondary
                  selected={!value}
                  icon={!value ? 'check' : 'folder'}
                  title="顶级分组"
                  onPress={() => {
                    onChange('');
                    setOpen(false);
                  }}
                />
              ) : null}
              {groups.map(group => (
                <Button
                  key={group._id}
                  secondary
                  selected={value === group._id}
                  icon={value === group._id ? 'check' : 'folder'}
                  title={pathOf(group, docs)}
                  onPress={() => {
                    onChange(group._id);
                    setOpen(false);
                  }}
                />
              ))}
            </ScrollView>
            <Button secondary title="返回" onPress={() => setOpen(false)} />
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}
function AccountEditor({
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
    let cancelled = false;
    const refresh = async () => {
      if (!draft.totp || draft.totp.startsWith('otpauth://')) {
        setOtp({ code: '', remaining: 0 });
        return;
      }
      try {
        const next = JSON.parse(await native.totp(draft.totp));
        if (!cancelled) {
          setOtp(next);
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
        close();
      } finally {
        setSaving(false);
      }
    });
  const templateType = draft.templateType || 'login';
  return (
    <ModalScreen
      title={original ? '账号详情' : '新增账号'}
      close={close}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View style={s.card}>
        <View style={s.field}>
          <Text style={s.label}>记录模板</Text>
          <View style={s.templateChips}>
            {[
              { id: 'login', label: '账号密码' },
              { id: 'card', label: '银行卡' },
              { id: 'note', label: '安全便签' },
            ].map(t => {
              const isSelected = templateType === t.id;
              return (
                <Pressable
                  key={t.id}
                  accessibilityRole="button"
                  accessibilityLabel={'切换模板为' + t.label}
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
            />
            <Field
              label="备注"
              value={draft.remark || ''}
              onChange={v => update('remark', v)}
              multiline
            />
          </>
        )}

        <GroupPicker
          docs={docs}
          value={draft.groupId || ''}
          onChange={v => update('groupId', v)}
        />
        <View style={s.switchRow}>
          <Text style={s.label}>收藏账号</Text>
          <Switch
            trackColor={{ false: C.line, true: C.accent }}
            thumbColor="#FFFFFF"
            accessibilityLabel="收藏账号"
            value={!!draft.favorite}
            onValueChange={v => update('favorite', v)}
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
                onPress={() => report(() => native.copy(otp.code))}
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
                    onPress={() => report(() => native.copy(entry.value))}
                  />
                </View>
              ))
            : null}
        </View>
      ) : null}
      <Text style={s.muted}>
        保存到本机后自动同步。复制内容默认 30 秒后清理。
      </Text>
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
          onPress={() =>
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
            ])
          }
        />
      ) : null}
    </ModalScreen>
  );
}
function GroupEditor({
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
        title="保存分组"
        onPress={() =>
          report(async () => {
            await vault.saveGroup(draft, original);
            close();
          })
        }
      />
      {original ? (
        <Button
          danger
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
function ConflictCard({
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
function Main() {
  const [view, setView] = useState<VaultView>(vault.view());
  const [tab, setTab] = useState<Tab>('vault');
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [summaries, setSummaries] = useState<VaultDoc[]>([]);
  const [editor, setEditor] = useState<{
    doc: VaultDoc;
    original?: VaultDoc;
  } | null>(null);
  const [groupEditor, setGroupEditor] = useState<VaultDoc | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [hasLocal, setHasLocal] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [setup, setSetup] = useState(false);
  const [password, setPassword] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [config, setConfig] = useState<Connection>({
    url: '',
    username: '',
    password: '',
    allowHttp: false,
  });
  const [bio, setBio] = useState({ available: false, enabled: false });
  const [connectionReady, setConnectionReady] = useState(false);
  const [busyFavorite, setBusyFavorite] = useState('');
  const [active, setActive] = useState(AppState.currentState === 'active');
  const operate = useCallback(async (action: () => Promise<unknown>) => {
    setWorking(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setWorking(false);
      setPassword('');
      setPairingCode('');
    }
  }, []);
  const unlockBiometric = useCallback(
    () => operate(() => vault.unlock('', true)),
    [operate],
  );
  useAutoBiometricUnlock({
    eligible:
      connectionReady &&
      hasLocal &&
      !setup &&
      !connecting &&
      bio.available &&
      bio.enabled,
    active,
    unlocked: view.unlocked,
    working,
    unlock: unlockBiometric,
  });
  const report = useCallback<Report>(action => {
    action().catch(e =>
      Alert.alert('操作未完成', e instanceof Error ? e.message : '请重试'),
    );
  }, []);
  useEffect(() => {
    const unsubscribe = vault.subscribe(setView);
    const restoreConnection = async () => {
      setConnectionReady(false);
      const value = await native.readLocal();
      const resumed = await vault.resumeConnection();
      setHasLocal(!!value);
      setSetup(!value && !resumed);
      if (resumed) {
        setConnecting(true);
      }
      const connection = await native.getConnection();
      if (connection) {
        setConfig({ ...JSON.parse(connection), password: '' });
      }
      setConnectionReady(true);
    };
    restoreConnection().catch(e =>
      setError(e instanceof Error ? e.message : '读取已保存连接失败'),
    );
    const refreshBio = () =>
      native
        .biometricStatus()
        .then(value => setBio(JSON.parse(value)))
        .catch(() => {});
    refreshBio();
    const locked = DeviceEventEmitter.addListener('VaultLocked', () => {
      vault.nativeLocked();
      setPassword('');
      setConfig(previous => ({ ...previous, password: '' }));
      setConnecting(false);
    });
    const state = AppState.addEventListener('change', next => {
      setActive(next === 'active');
      if (next !== 'active') {
        setConnectionReady(false);
        vault.lock().catch(() => {});
        setPassword('');
        setConfig(previous => ({ ...previous, password: '' }));
        setConnecting(false);
      } else {
        restoreConnection()
          .then(() => vault.schedule())
          .catch(e =>
            setError(e instanceof Error ? e.message : '恢复连接失败'),
          );
        refreshBio();
      }
    });
    const interval = setInterval(() => vault.sync().catch(() => {}), 60000);
    return () => {
      unsubscribe();
      locked.remove();
      state.remove();
      clearInterval(interval);
      vault.lock().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (!view.unlocked) {
      setEditor(null);
      setGroupEditor(null);
      setGeneratorOpen(false);
      setHealthOpen(false);
      setRestoreOpen(false);
      setSummaries([]);
      setQuery('');
      setSelectedGroup('');
      setTab('vault');
    } else {
      setHasLocal(true);
      setSetup(false);
    }
  }, [view.unlocked]);
  useEffect(() => {
    let cancelled = false;
    if (!view.unlocked) {
      return;
    }
    Promise.all(
      view.docs
        .filter(doc => doc._id.startsWith('account/'))
        .map(doc => vault.summary(doc)),
    )
      .then(docs => {
        if (!cancelled) {
          setSummaries(docs);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('账号读取失败，请重新解锁');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [view.revision, view.unlocked]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tab !== 'vault') {
        setTab('vault');
        return true;
      }
      if (selectedGroup) {
        setSelectedGroup('');
        return true;
      }
      return false;
    });
    return () => back.remove();
  }, [tab, selectedGroup]);
  const groups = useMemo(
    () =>
      view.docs
        .filter(d => d._id.startsWith('group/'))
        .sort((a, b) =>
          pathOf(a, view.docs).localeCompare(pathOf(b, view.docs)),
        ),
    [view.docs],
  );
  const q = query.trim().toLocaleLowerCase();
  const accounts = useMemo(
    () =>
      summaries
        .filter(
          doc =>
            (!selectedGroup || doc.groupId === selectedGroup) &&
            (!favorites || doc.favorite) &&
            (!q ||
              [
                doc.title,
                doc.username,
                doc.link,
                pathOf(
                  groups.find(g => g._id === doc.groupId),
                  view.docs,
                ),
              ].some(value =>
                String(value || '')
                  .toLocaleLowerCase()
                  .includes(q),
              )),
        )
        .sort(
          (a, b) =>
            Number(!!b.favorite) - Number(!!a.favorite) ||
            Number(a.sort || 0) - Number(b.sort || 0),
        ),
    [summaries, selectedGroup, favorites, q, groups, view.docs],
  );
  const openAccount = async (summary: VaultDoc) => {
    const original = view.docs.find(d => d._id === summary._id);
    if (!original) {
      throw new Error('账号已变化，请刷新');
    }
    const doc = await vault.decrypt(original);
    if (vault.view().unlocked) {
      setEditor({ doc: { ...doc, _base: core.stable(original) }, original });
    }
  };
  const addAccount = () =>
    report(async () => {
      if (!groups.length) {
        throw new Error('请先创建分组');
      }
      const id = await native.randomId();
      if (vault.view().unlocked) {
        setEditor({
          doc: {
            _id: 'account/' + id,
            title: '',
            username: '',
            password: '',
            groupId: selectedGroup || groups[0]._id,
            sort: view.docs.filter(
              d => d.groupId === (selectedGroup || groups[0]._id),
            ).length,
          },
        });
      }
    });
  const toggleFavorite = (summary: VaultDoc) =>
    report(async () => {
      if (busyFavorite) {
        return;
      }
      const original = view.docs.find(doc => doc._id === summary._id);
      if (!original) {
        throw new Error('账号已更新，请重新打开密码库');
      }
      setBusyFavorite(summary._id);
      try {
        const plain = await vault.decrypt(original);
        await vault.saveAccount({
          ...plain,
          favorite: !original.favorite,
          _base: core.stable(original),
        });
      } finally {
        setBusyFavorite('');
      }
    });
  const addGroup = () =>
    report(async () => {
      const id = await native.randomId();
      if (vault.view().unlocked) {
        setGroupEditor({
          _id: 'group/' + id,
          name: '',
          parentId: selectedGroup,
          sort: groups.length,
        });
      }
    });
  if (!view.unlocked) {
    const isSetup = setup && !connecting;
    return (
      <KeyboardAvoidingView
        style={s.full}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <SafeAreaView
          style={s.full}
          onTouchStart={() => native.touch().catch(() => {})}
        >
          <StatusBar barStyle="dark-content" />
          <ScrollView
            style={s.grow}
            contentContainerStyle={s.lockContent}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
          >
            <View style={s.lockHero}>
              <View style={s.brandRow}>
                <View style={s.brand}>
                  <AppIcon
                    name={isSetup ? 'cloud' : 'lock'}
                    size={26}
                    color="#FFFFFF"
                  />
                </View>
                <View style={s.securityBadge}>
                  <AppIcon name="shield" size={14} color={C.accent} />
                  <Text style={s.securityBadgeText}>
                    {isSetup ? 'WebDAV 同步配对' : 'AES-256-GCM 离线加密'}
                  </Text>
                </View>
              </View>
              <Text style={s.h1}>{isSetup ? '连接 WebDAV' : '解锁密码库'}</Text>
              <Text style={s.subtitle}>
                {isSetup
                  ? '连接电脑插件初始化的密码库，支持扫码快速配对'
                  : '验证开门主密码或生物识别后，即可离线查看与管理'}
              </Text>
            </View>
            {isSetup ? (
              <>
                <View style={s.card}>
                  <SectionHeading title="先在电脑启用手机同步" icon="folder" />
                  <Text style={s.body}>
                    在 uTools 设置页配置 WebDAV 并初始化，再扫描电脑配对码或手动填写同一目录。
                  </Text>
                  <Button
                    secondary
                    title="扫描电脑配对码"
                    disabled={working}
                    onPress={async () => {
                      setError('');
                      try {
                        setPairingCode(await native.scanPairing());
                      } catch (e) {
                        setError(
                          e instanceof Error ? e.message : '扫描未完成',
                        );
                      }
                    }}
                  />
                  {!pairingCode ? (
                    <Field
                      label="或直接粘贴配对码 (utpm-pair:...)"
                      placeholder="粘贴 utpm-pair: 开头的配对串"
                      value=""
                      onChange={val => {
                        if (val.trim().startsWith('utpm-pair:')) {
                          setPairingCode(val.trim());
                        }
                      }}
                    />
                  ) : null}
                </View>
                {pairingCode ? (
                  <View style={s.card}>
                    <SectionHeading title="验证加密配对码" icon="shield" />
                    <Text style={s.body}>
                      已扫描加密配对码，输入电脑密码库主密码后确认连接地址。
                    </Text>
                    <Field
                      label="配对主密码"
                      value={password}
                      secret
                      onChange={setPassword}
                    />
                    <Button
                      title="解密并连接"
                      disabled={working || !password}
                      onPress={() =>
                        operate(async () => {
                          const paired = JSON.parse(
                            await native.decodePairing(pairingCode, password),
                          );
                          core.syncUrl(
                            paired.connection.url,
                            paired.connection.allowHttp,
                          );
                          const confirmed = await new Promise<boolean>(
                            resolve =>
                              Alert.alert(
                                '确认连接电脑密码库',
                                `服务器：${paired.connection.url}\n用户名：${
                                  paired.connection.username
                                }\n${
                                  hasLocal
                                    ? '成功解锁后将替换本地库，请先备份未上传修改。'
                                    : '请核对是否为你的 WebDAV 服务。'
                                }`,
                                [
                                  {
                                    text: '取消',
                                    onPress: () => resolve(false),
                                  },
                                  {
                                    text: '连接',
                                    onPress: () => resolve(true),
                                  },
                                ],
                                { cancelable: false },
                              ),
                          );
                          if (!confirmed) {
                            return;
                          }
                          await vault.connect(paired.connection, paired);
                          setConnecting(true);
                          await vault.unlock(password);
                          await native.markPairingUsed(
                            paired.nonce,
                            paired.expiresAt,
                          );
                          setConnecting(false);
                          setConfig({ ...paired.connection, password: '' });
                        })
                      }
                    />
                    <Button
                      secondary
                      title="取消配对"
                      disabled={working}
                      onPress={() => {
                        setPairingCode('');
                        setPassword('');
                      }}
                    />
                  </View>
                ) : null}
                <View style={s.card}>
                  <SectionHeading title="手动配置 WebDAV" icon="server" />
                  <Field
                    label="WebDAV 目录地址"
                    placeholder="https://example.com/dav/vault/"
                    value={config.url}
                    onChange={url => setConfig({ ...config, url })}
                  />
                  <Field
                    label="WebDAV 用户名"
                    placeholder="输入服务器用户名"
                    value={config.username}
                    onChange={username => setConfig({ ...config, username })}
                  />
                  <Field
                    label="WebDAV 密码"
                    placeholder="输入服务器密码或应用专用密码"
                    value={config.password || ''}
                    secret
                    onChange={value =>
                      setConfig({ ...config, password: value })
                    }
                  />
                  <View style={s.switchRow}>
                    <Text style={s.body}>允许局域网 HTTP</Text>
                    <Switch
                      trackColor={{ false: C.line, true: C.accent }}
                      thumbColor="#FFFFFF"
                      accessibilityLabel="允许局域网 HTTP"
                      value={config.allowHttp}
                      onValueChange={allowHttp =>
                        setConfig({ ...config, allowHttp })
                      }
                    />
                  </View>
                  {config.allowHttp ? (
                    <Text style={s.error}>
                      HTTP 不加密，仅供受信任的局域网。
                    </Text>
                  ) : null}
                  <Button
                    title={working ? '正在检查服务…' : '连接密码库'}
                    disabled={working || !config.url}
                    onPress={() =>
                      operate(async () => {
                        await vault.connect(config);
                        if (vault.view().warning) {
                          Alert.alert('服务兼容性提示', vault.view().warning);
                        }
                        setConnecting(true);
                        setConfig({ ...config, password: '' });
                      })
                    }
                  />
                  {hasLocal ? (
                    <Button
                      secondary
                      title="返回本地密码库"
                      onPress={() => {
                        vault.cancelConnection().catch(() => {});
                        setSetup(false);
                        setConnecting(false);
                        setConfig({ ...config, password: '' });
                      }}
                    />
                  ) : null}
                </View>
              </>
            ) : (
              <View style={s.card}>
                <SectionHeading title="身份验证" icon="key" />
                <Field
                  label="密码库主密码"
                  placeholder="请输入开门主密码"
                  value={password}
                  secret
                  onChange={setPassword}
                />
                <Button
                  title={working ? '正在解锁…' : '解锁密码库'}
                  disabled={working || !password}
                  onPress={() => operate(() => vault.unlock(password))}
                />
                {bio.enabled && !connecting ? (
                  <Button
                    secondary
                    disabled={working}
                    title="使用生物识别"
                    onPress={unlockBiometric}
                  />
                ) : null}
                <Button
                  secondary
                  disabled={working}
                  title="重新连接 WebDAV"
                  onPress={() => {
                    if (hasLocal) {
                      Alert.alert(
                        '重新连接？',
                        '成功后将替换本地库。请先同步或备份未上传修改。',
                        [
                          { text: '取消' },
                          {
                            text: '继续',
                            onPress: () => {
                              setSetup(true);
                              setConnecting(false);
                              vault.lock().catch(() => {});
                            },
                          },
                        ],
                      );
                    } else {
                      setSetup(true);
                      setConnecting(false);
                      vault.lock().catch(() => {});
                    }
                  }}
                />
              </View>
            )}
            {working ? <ActivityIndicator color={C.primary} /> : null}
            {error ? (
              <View style={s.errorBanner}>
                <AppIcon name="warning" size={18} color={C.danger} />
                <Text accessibilityRole="alert" style={s.error}>
                  {error}
                </Text>
              </View>
            ) : null}
            <Text style={s.footnote}>主密码不会保存。忘记主密码无法找回。</Text>
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    );
  }
  const syncText = view.syncing
    ? '正在同步…'
    : view.error
    ? '同步失败，点击查看'
    : view.conflicts.length
    ? `${view.conflicts.length} 条冲突待处理`
    : view.pending
    ? `${view.pending} 次修改待上传`
    : view.lastSuccess
    ? '已同步 ' + new Date(view.lastSuccess).toLocaleTimeString()
    : '本地密码库';
  return (
    <SafeAreaView
      style={[s.full, tab === 'vault' && s.homeSurface]}
      onTouchStart={() => native.touch().catch(() => {})}
    >
      <StatusBar barStyle="dark-content" />
      {tab !== 'vault' ? (
        <>
          <PageHeader
            title={
              tab === 'groups'
                ? '分组'
                : tab === 'conflicts'
                ? '同步冲突'
                : '设置'
            }
            subtitle={
              tab === 'groups'
                ? `${groups.length} 个分组`
                : tab === 'conflicts'
                ? `${view.conflicts.length} 条冲突待处理`
                : '本地保存，按需同步'
            }
            onLock={() => report(() => vault.lock())}
          />
          <Pressable
            accessibilityRole="button"
            style={[
              s.syncBanner,
              (view.error || view.conflicts.length > 0) && s.syncWarning,
            ]}
            onPress={() =>
              setTab(view.conflicts.length ? 'conflicts' : 'settings')
            }
          >
            <View style={s.syncBannerLeft}>
              <AppIcon
                name={
                  view.error || view.conflicts.length > 0 ? 'warning' : 'cloud'
                }
                size={16}
                color={
                  view.error || view.conflicts.length > 0 ? C.warning : C.accent
                }
              />
              <Text style={s.syncText}>{syncText}</Text>
            </View>
            <Text style={s.syncActionText}>查看</Text>
          </Pressable>
        </>
      ) : null}
      {tab === 'vault' ? (
        <VaultHome
          accounts={accounts}
          summaries={summaries}
          groups={groups}
          query={query}
          selectedGroup={selectedGroup}
          favoritesOnly={favorites}
          syncText={syncText}
          syncWarning={!!view.error || view.conflicts.length > 0}
          syncing={view.syncing}
          busyFavorite={busyFavorite}
          onQueryChange={setQuery}
          onGroupChange={setSelectedGroup}
          onFavoritesChange={setFavorites}
          onOpenAccount={account => report(() => openAccount(account))}
          onToggleFavorite={toggleFavorite}
          onAddAccount={addAccount}
          onLock={() => report(() => vault.lock())}
          onSyncDetails={() =>
            setTab(view.conflicts.length ? 'conflicts' : 'settings')
          }
          onRefresh={() => report(() => vault.sync())}
          groupLabel={group => pathOf(group, view.docs)}
          onCopyUsername={account =>
            report(async () => {
              if (account.username) {
                await native.copy(account.username);
              }
            })
          }
          onCopyPassword={account =>
            report(async () => {
              const plain = await vault.decrypt(account);
              if (plain.password) {
                await native.copy(plain.password);
              }
            })
          }
          onCopyTotp={account =>
            report(async () => {
              if (account.totp) {
                const res = JSON.parse(await native.totp(account.totp));
                if (res.code) {
                  await native.copy(res.code);
                }
              }
            })
          }
          onOpenHealthCheck={() => setHealthOpen(true)}
        />
      ) : tab === 'groups' ? (
        <>
          <FlatList
            data={groups}
            keyExtractor={g => g._id}
            contentContainerStyle={s.list}
            ListEmptyComponent={
              <View style={s.card}>
                <Text style={s.muted}>先创建分组来整理账号。</Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={s.groupRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'查看分组 ' + (item.name || '未命名分组')}
                  style={({ pressed }) => [s.groupContent, pressed && s.dim]}
                  onPress={() => {
                    setSelectedGroup(item._id);
                    setTab('vault');
                  }}
                >
                  <View style={s.groupIcon}>
                    <AppIcon name="folder" size={22} color={C.primary} />
                  </View>
                  <View style={s.grow}>
                    <Text numberOfLines={1} style={s.accountTitle}>
                      {item.name || '未命名分组'}
                    </Text>
                    {item.parentId ? (
                      <Text numberOfLines={2} style={s.muted}>
                        {pathOf(item, view.docs)}
                      </Text>
                    ) : null}
                    <Text style={s.groupCaption}>
                      {view.docs.filter(d => d.groupId === item._id).length}{' '}
                      个账号
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'编辑分组 ' + (item.name || '未命名分组')}
                  style={({ pressed }) => [s.iconButton, pressed && s.dim]}
                  onPress={() => setGroupEditor(item)}
                >
                  <AppIcon name="edit" size={18} color={C.primary} />
                </Pressable>
              </View>
            )}
          />
          <View style={s.addBar}>
            <Button title="新增分组" onPress={addGroup} />
          </View>
        </>
      ) : tab === 'conflicts' ? (
        <ScrollView contentContainerStyle={s.content}>
          {view.conflicts.length ? (
            view.conflicts.map(conflict => (
              <ConflictCard
                key={conflict.id + core.stable(conflict.entries)}
                conflict={conflict}
                report={report}
              />
            ))
          ) : (
            <View style={s.card}>
              <Text style={s.body}>没有待处理冲突。</Text>
            </View>
          )}
          <Button
            secondary
            title="返回密码库"
            onPress={() => setTab('vault')}
          />
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.card}>
            <SectionHeading title="同步" icon="cloud" />
            <Text style={s.body}>
              待上传 {view.pending} · 冲突 {view.conflicts.length}
            </Text>
            <Text style={s.muted}>
              {view.lastSuccess
                ? '最近成功：' + new Date(view.lastSuccess).toLocaleString()
                : '尚未同步'}
            </Text>
            {view.error ? <Text style={s.error}>{view.error}</Text> : null}
            {view.reconnectRequired ? (
              <Button
                secondary
                title="连接电脑端的新同步代次"
                onPress={() =>
                  Alert.alert(
                    '重新连接密码库？',
                    `手机有 ${view.pending} 次待上传修改。成功连接后本地库会替换为电脑端新代次，请先保留需要的修改。`,
                    [
                      { text: '取消' },
                      {
                        text: '继续',
                        onPress: () =>
                          report(async () => {
                            await vault.lock();
                            setSetup(true);
                          }),
                      },
                    ],
                  )
                }
              />
            ) : null}
            {view.warning ? <Text style={s.body}>{view.warning}</Text> : null}
            <Button
              disabled={view.syncing}
              title={view.syncing ? '正在同步…' : '立即同步 / 重试'}
              onPress={() => report(() => vault.sync())}
            />
            <Button
              secondary
              title="处理冲突"
              onPress={() => setTab('conflicts')}
            />
          </View>
          <View style={s.card}>
            <SectionHeading title="安全" icon="shield" />
            <Button
              secondary
              title="启用系统自动填充"
              onPress={() => report(() => native.openAutofillSettings())}
            />
            <Text style={s.muted}>
              在系统中选择密码库。填充时需认证、选择账号并确认目标应用；目前支持标准用户名和密码框。
            </Text>
            <Button
              secondary
              title="密码生成器"
              onPress={() => setGeneratorOpen(true)}
            />
            <Button
              secondary
              title="密码安全与健康检查"
              onPress={() => setHealthOpen(true)}
            />
            <Text style={s.body}>
              进入后台立即锁定，闲置 5 分钟锁定。密码和密钥不会以明文落盘。
            </Text>
            <Button
              secondary
              disabled={!bio.available && !bio.enabled}
              title={
                bio.enabled
                  ? '停用生物识别'
                  : bio.available
                  ? '启用生物识别解锁'
                  : '设备不支持安全生物识别'
              }
              onPress={() =>
                report(async () => {
                  if (bio.enabled) {
                    await native.disableBiometric();
                  } else {
                    await native.biometric(true, '');
                  }
                  setBio(JSON.parse(await native.biometricStatus()));
                })
              }
            />
            <Text style={s.muted}>
              修改主密码需先在电脑停用双向同步，重新建立同步后再连接手机。
            </Text>
          </View>
          <View style={s.card}>
            <SectionHeading title="离线灾备与备份" icon="folder" />
            <Text style={s.body}>
              本地加密灾备备份。所有导出数据均使用当前主密码加密，绝不包含明文密码。
            </Text>
            <Button
              secondary
              title="导出离线加密备份"
              onPress={() =>
                report(async () => {
                  const backupJson = await vault.exportEncryptedBackup();
                  await native.copy(backupJson);
                  Alert.alert(
                    '离线备份已生成',
                    '加密备份数据已成功复制到剪贴板。数据由主密码多重加密，剪贴板将在 30 秒后自动清空。',
                  );
                })
              }
            />
            <Button
              secondary
              title="从离线加密备份恢复"
              onPress={() => setRestoreOpen(true)}
            />
          </View>
          <View style={s.card}>
            <SectionHeading title="连接" icon="server" />
            <Text style={s.body}>{config.url || '尚未绑定远端地址'}</Text>
            <Text style={s.muted}>{config.username}</Text>
            <Button
              secondary
              title="重新连接 WebDAV"
              onPress={() =>
                Alert.alert(
                  '重新连接？',
                  '先同步未上传修改，连接成功后将替换本地库。',
                  [
                    { text: '取消' },
                    {
                      text: '继续',
                      onPress: () =>
                        report(async () => {
                          await vault.lock();
                          setSetup(true);
                        }),
                    },
                  ],
                )
              }
            />
          </View>
          <Text style={s.footnote}>个人 Android 配套版</Text>
        </ScrollView>
      )}
      <VaultTabs tab={tab} onChange={setTab} />
      {editor ? (
        <AccountEditor
          key={editor.doc._id}
          doc={editor.doc}
          original={editor.original}
          docs={view.docs}
          close={() => setEditor(null)}
          report={report}
        />
      ) : null}
      {groupEditor ? (
        <GroupEditor
          doc={groupEditor}
          docs={view.docs}
          close={() => setGroupEditor(null)}
          report={report}
        />
      ) : null}
      {generatorOpen ? (
        <PasswordGenerator
          close={() => setGeneratorOpen(false)}
          report={report}
        />
      ) : null}
      {healthOpen ? (
        <HealthCheckModal
          visible={healthOpen}
          docs={view.docs}
          onClose={() => setHealthOpen(false)}
          onLocateAccount={account => {
            setHealthOpen(false);
            report(() => openAccount(account));
          }}
        />
      ) : null}
      {restoreOpen ? (
        <RestoreBackupModal
          visible={restoreOpen}
          close={() => setRestoreOpen(false)}
          report={report}
        />
      ) : null}
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Main />
    </SafeAreaProvider>
  );
}
const s = StyleSheet.create({
  full: { flex: 1, backgroundColor: C.bg },
  homeSurface: { backgroundColor: C.bg },
  content: { padding: 18, paddingBottom: 32, gap: 16 },
  lockContent: {
    padding: 18,
    paddingTop: 24,
    paddingBottom: 32,
    gap: 16,
    flexGrow: 1,
  },
  lockHero: {
    gap: 8,
    marginBottom: 4,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  brand: {
    width: 52,
    height: 52,
    borderRadius: 15,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  securityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: C.accentSurface,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  securityBadgeText: {
    fontSize: 12,
    fontWeight: '700',
    color: C.accent,
  },
  h1: { fontSize: 26, fontWeight: '800', color: C.ink, lineHeight: 34 },
  h2: { fontSize: 18, fontWeight: '700', color: C.ink, lineHeight: 26 },
  subtitle: { fontSize: 14, lineHeight: 21, color: C.muted },
  body: { fontSize: 14, lineHeight: 22, color: C.ink, flexShrink: 1 },
  muted: { fontSize: 13, color: C.muted, lineHeight: 20 },
  label: { fontSize: 13, fontWeight: '600', color: C.ink, lineHeight: 20 },
  field: { gap: 8 },
  pickerOptions: { gap: 8 },
  dim: { opacity: 0.6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  grow: { flex: 1 },
  card: {
    padding: 18,
    borderRadius: 16,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    gap: 14,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    borderRadius: 12,
    backgroundColor: C.dangerSurface,
    borderWidth: 1,
    borderColor: '#FECDCA',
  },
  error: { fontSize: 13, color: C.danger, lineHeight: 20, flexShrink: 1 },
  footnote: {
    fontSize: 12,
    color: C.muted,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 8,
  },
  syncBanner: {
    marginHorizontal: 18,
    marginTop: 12,
    marginBottom: 4,
    borderRadius: 12,
    backgroundColor: C.favorite,
    borderWidth: 1,
    borderColor: '#DCE7F9',
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  syncBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  syncWarning: {
    backgroundColor: C.warningSurface,
    borderColor: '#FDE68A',
  },
  syncText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.ink,
    lineHeight: 19,
    flexShrink: 1,
  },
  syncActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: C.primary,
  },
  list: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 24, gap: 10 },
  groupRow: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: C.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: C.line,
    paddingHorizontal: 14,
  },
  groupContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
  },
  groupIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: C.favorite,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: C.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: C.ink,
    lineHeight: 22,
  },
  groupCaption: { fontSize: 12, color: C.muted, lineHeight: 18, marginTop: 2 },
  addBar: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: C.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: C.line,
  },
  switchRow: {
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 44,
  },
  otpBox: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: C.accentSurface,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    gap: 12,
  },
  otpHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  otp: { fontSize: 30, color: C.accent, fontWeight: '800', letterSpacing: 4 },
  otpBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: C.surface,
  },
  otpBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.accent,
  },
  history: {
    paddingVertical: 14,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: C.line,
  },
  scrim: { flex: 1, backgroundColor: '#14283F66', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '85%',
    backgroundColor: C.surface,
    padding: 18,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    gap: 14,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.line,
    marginBottom: 2,
  },
  templateChips: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
    padding: 4,
    borderRadius: 12,
    backgroundColor: C.soft,
  },
  templateChip: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedTemplateChip: {
    backgroundColor: C.primary,
  },
  templateChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.muted,
  },
  selectedTemplateChipText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.soft,
    alignItems: 'center',
  },
  presetChipActive: {
    backgroundColor: C.favorite,
    borderColor: C.primary,
  },
  presetChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: C.muted,
  },
  presetChipTextActive: {
    color: C.primary,
    fontWeight: '700',
  },
  generatedBox: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: C.soft,
    borderWidth: 1,
    borderColor: C.line,
  },
  generatedText: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    color: C.ink,
    letterSpacing: 1,
  },
});
