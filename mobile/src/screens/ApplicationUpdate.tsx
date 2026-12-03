import React, {useEffect, useState} from 'react';
import {Alert, NativeModules, Text, View} from 'react-native';
import {checkRelease} from '../../../public/release-update';
import type {UpdateCheck} from '../../../public/release-update';
import {Button, SectionHeading} from '../ui/controls';
import {useAppStyles} from '../ui/appStyles';

const updateNative = NativeModules.VaultUpdate as {
  getInfo(): Promise<{version: string; supported: boolean}>;
  install(version: string, sha256: string, size: number): Promise<'permission' | 'installer'>;
} | undefined;

export function ApplicationUpdate() {
  const s = useAppStyles();
  const [current, setCurrent] = useState('');
  const [update, setUpdate] = useState<UpdateCheck | null>(null);
  const [status, setStatus] = useState('');
  const [action, setAction] = useState('');
  useEffect(() => {
    let active = true;
    updateNative?.getInfo().then(info => { if (active) setCurrent(info.version); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const run = async (name: string, work: () => Promise<void>) => {
    setAction(name);
    setStatus('');
    try { await work(); }
    catch (failure) { setStatus(failure instanceof Error ? failure.message : '更新失败，请重试'); }
    finally { setAction(''); }
  };

  const check = () => run('check', async () => {
    setUpdate(null);
    if (!updateNative) throw new Error('此构建缺少应用内更新组件');
    const info = await updateNative.getInfo();
    if (!info.supported) {
      setStatus('应用内安装适用于 Android ARM64 正式签名版');
      return;
    }
    const result = await checkRelease(info.version, 'android');
    setUpdate(result);
    if (result.status === 'current') setStatus('已是最新稳定版');
    else if (result.status === 'missing') setStatus(`v${result.version} 的签名安装包尚未就绪`);
    else if (result.status === 'unsupported') setStatus('此版本不在正式更新通道');
  });

  const install = () => {
    if (!updateNative || update?.status !== 'available') return;
    Alert.alert(`安装 v${update.version}？`, '下载完成后由 Android 确认安装。请保持应用在前台。', [
      {text: '取消', style: 'cancel'},
      {text: '下载并安装', onPress: () => run('install', async () => {
        const result = await updateNative.install(update.version, update.sha256, update.size);
        setStatus(result === 'permission'
          ? '允许墨匣安装应用后，返回并再次点击「下载并安装」。'
          : '已打开 Android 安装程序');
      })},
    ]);
  };

  return <View style={s.card}>
    <SectionHeading title="应用更新" icon="cloud" />
    {current ? <Text style={s.muted}>当前版本 v{current}</Text> : null}
    <Button secondary disabled={Boolean(action)} title={action === 'check' ? '正在检查…' : '检查更新'} onPress={check} />
    {update?.status === 'available' ? <Button disabled={Boolean(action)} title={action === 'install' ? '正在下载并验证…' : `下载并安装 v${update.version}`} onPress={install} /> : null}
    {status ? <Text accessibilityLiveRegion="polite" style={s.body}>{status}</Text> : null}
  </View>;
}
