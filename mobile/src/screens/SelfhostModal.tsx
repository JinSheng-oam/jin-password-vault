import React, {useState} from 'react';
import {Text, View} from 'react-native';
import {native, vault} from '../vault';
import type {Connection, SelfhostLogin} from '../vault';
import {Button, Field} from '../ui/controls';
import {GlassSwitch as Switch} from '../ui/GlassSwitch';
import {ModalScreen} from '../ui/ScreenLayout';
import {useAppStyles} from '../ui/appStyles';
import {useTheme} from '../ui/theme';

export function SelfhostModal({connection, setup, close, onSaved}: {
  connection?: Connection;
  setup: boolean;
  close: () => void;
  onSaved: (value: Connection) => void;
}) {
  const {colors} = useTheme();
  const s = useAppStyles();
  const bound = connection?.provider === 'selfhost';
  const [create, setCreate] = useState(false);
  const [seed, setSeed] = useState(!setup && !bound);
  const [url, setUrl] = useState(bound ? connection.url : '');
  const [username, setUsername] = useState(bound ? connection.username : '');
  const [password, setPassword] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changePassword, setChangePassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const [busyAction, setBusyAction] = useState<'none' | 'export' | 'save'>('none');
  const busy = busyAction !== 'none';

  const run = async (kind: 'export' | 'save', action: () => Promise<void>) => {
    if (busy) return;
    setBusyAction(kind); setError('');
    try { await action(); }
    catch (failure) {
      const message = failure instanceof Error ? failure.message : '无法连接自建服务器';
      if (/设置新的服务器登录密码/.test(message)) setChangePassword(true);
      setError(message);
    } finally { setBusyAction('none'); }
  };
  const save = () => run('save', async () => {
    if (create && (masterPassword.length < 8 || masterPassword !== confirmPassword)) throw new Error('请确认两次输入的主密码一致且至少 8 位');
    if (changePassword && newPassword.length < 12) throw new Error('新登录密码至少需要 12 个字符');
    const params: SelfhostLogin = {provider: 'selfhost', url, username, password, masterPassword, newPassword: changePassword ? newPassword : '', allowHttp: false, seed, confirmed};
    if (setup && create) {
      await vault.createLocalVault(masterPassword, params);
      const saved = await native.getConnection();
      if (!saved) throw new Error('请解锁本机库后重新登录服务器');
      onSaved(JSON.parse(saved));
      return;
    }
    onSaved(setup ? await vault.joinSelfhost(params) : await vault.configureSelfhost(params));
  });
  return <ModalScreen title={bound ? '重新登录自建服务器' : '自建服务器'} close={() => !busy && close()} onInteract={() => native.touch().catch(() => {})}>
    <View style={[s.card, {backgroundColor: colors.surface, borderColor: colors.line}]}>
      {setup && <View style={s.switchRow}>
        <Text style={[s.body, {color: colors.ink}]}>在服务器创建新库</Text>
        <Switch accessibilityLabel="在服务器创建新库" disabled={busy} value={create} onValueChange={setCreate} />
      </View>}
      {!setup && !bound && <View style={s.switchRow}>
        <Text style={[s.body, {color: colors.ink}]}>{seed ? '迁移到空库' : '接入同一个库'}</Text>
        <Switch accessibilityLabel="迁移到空库" disabled={busy} value={seed} onValueChange={value => {setSeed(value); setConfirmed(false);}} />
      </View>}
      <Field label="服务器地址" value={url} keyboardType="url" placeholder="https://vault.example.com" editable={!busy && !bound} onChange={setUrl} />
      <Field label="服务器账号" value={username} editable={!busy && !bound} onChange={setUsername} />
      <Field label="服务器登录密码" value={password} secret editable={!busy} onChange={setPassword} />
      <View style={s.switchRow}>
        <Text style={[s.body, {color: colors.ink}]}>更改服务器登录密码</Text>
        <Switch accessibilityLabel="更改服务器登录密码" disabled={busy} value={changePassword} onValueChange={setChangePassword} />
      </View>
      {changePassword && <Field label="新登录密码" value={newPassword} secret editable={!busy} onChange={setNewPassword} />}
      <Field label="密码库主密码" value={masterPassword} secret editable={!busy} onChange={setMasterPassword} />
      {setup && create && <Field label="确认主密码" value={confirmPassword} secret editable={!busy} onChange={setConfirmPassword} />}
      {seed && <>
        <Button secondary disabled={busy} title={busyAction === 'export' ? '正在导出…' : '导出加密备份'} onPress={() => run('export', async () => {
          if (connection?.url) await vault.sync();
          if (await native.exportBackupFile(await vault.exportEncryptedBackup())) setConfirmed(true);
        })} />
        <View style={s.switchRow}>
          <Text style={[s.body, {color: colors.ink}]}>已完成源端同步并保存加密备份</Text>
          <Switch accessibilityLabel="已完成源端同步并保存加密备份" disabled={busy} value={confirmed} onValueChange={setConfirmed} />
        </View>
      </>}
      {error ? (
        <View style={s.errorBanner}>
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[s.error, {color: colors.danger}]}>{error}</Text>
        </View>
      ) : null}
      <Button icon="cloud" title={busyAction === 'save' ? '正在验证…' : bound ? '重新登录' : '确认连接'} onPress={save}
        disabled={busy || !url.trim() || !username.trim() || !password || !masterPassword || (seed && !confirmed)} />
    </View>
  </ModalScreen>;
}
