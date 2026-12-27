import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
} from 'react-native';
import type { VaultDoc } from '../../public-types';
import {
  type MigratedTotpItem,
  type RootTotpProbeResult,
  type RootTotpReadResult,
  itemDisplayTitle,
  itemDisplayUsername,
  mergeMigratedItems,
  normalizeSecret,
  parseAliyunBridgeJson,
  parseGoogleMigrationUri,
  parseMigrationTextInput,
  parseOtpauthUri,
  parseSteamGuardInput,
  suggestBindAccount,
  toTotpConfig,
} from '../totpMigration';
import { core, native, vault } from '../vault';
import { ModalScreen, PageHeader } from '../ui/ScreenLayout';
import { Button, Field, SectionHeading } from '../ui/controls';
import { AppIcon } from '../ui/icons';
import { feedback } from '../ui/feedback';
import { radius, spacing, useTheme } from '../ui/theme';
import { GroupPicker } from './GroupPicker';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

export interface TotpImportModalProps {
  visible: boolean;
  docs: VaultDoc[];
  summaries: VaultDoc[];
  groups: VaultDoc[];
  defaultGroupId?: string;
  close: () => void;
  onImported?: (count: number) => void;
}

interface ImportRowState {
  selected: boolean;
  mode: 'create' | 'bind';
  targetAccountId: string;
  digits: 5 | 6 | 8;
  algorithm: 'SHA1' | 'SHA256' | 'SHA512';
  encoder: 'totp' | 'steam';
  duplicateId?: string;
}

function showToast(message: string) {
  if (Platform.OS === 'android' && ToastAndroid?.show) {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  }
}

export function TotpImportModal({
  visible,
  docs,
  summaries,
  groups,
  defaultGroupId,
  close,
  onImported,
}: TotpImportModalProps) {
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  const isDark = currentTheme.dark;

  const rawAccounts = useMemo(
    () => docs.filter(doc => doc._id.startsWith('account/')),
    [docs],
  );
  const loginSummaries = useMemo(
    () => summaries.filter(doc => (doc.templateType || 'login') === 'login'),
    [summaries],
  );
  const [existingTotpMap, setExistingTotpMap] = useState<Map<string, string>>(
    () => new Map(),
  );

  useEffect(() => {
    if (!visible) {
      setExistingTotpMap(new Map());
      return;
    }
    let cancelled = false;
    const withTotp = rawAccounts.filter(doc => Boolean(doc.totp && doc.totp.trim()));
    if (!withTotp.length) {
      setExistingTotpMap(new Map());
      return;
    }
    (async () => {
      const map = new Map<string, string>();
      await Promise.all(
        withTotp.map(async doc => {
          try {
            const plain = await vault.decrypt(doc);
            if (plain.totp) {
              const norm = normalizeSecret(plain.totp);
              if (norm) map.set(norm, doc._id);
            }
          } catch {
            // Skip unreadable entries during duplicate hint check.
          }
        }),
      );
      if (!cancelled) {
        setExistingTotpMap(map);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rawAccounts, visible]);

  const [step, setStep] = useState<'source' | 'preview'>('source');
  const [pasteText, setPasteText] = useState('');
  const [items, setItems] = useState<MigratedTotpItem[]>([]);
  const [rowStates, setRowStates] = useState<Record<string, ImportRowState>>({});
  const [warnings, setWarnings] = useState<string[]>([]);
  const [scannedBatches, setScannedBatches] = useState<number[]>([]);
  const [batchTotal, setBatchTotal] = useState(0);
  const [groupId, setGroupId] = useState(
    () => defaultGroupId || groups[0]?._id || '',
  );
  const [probe, setProbe] = useState<RootTotpProbeResult | null>(null);
  const [busy, setBusy] = useState('');
  const [waitingXposed, setWaitingXposed] = useState<'steam' | 'aliyun' | null>(null);
  const [error, setError] = useState('');
  const [bindPickerKey, setBindPickerKey] = useState<string | null>(null);
  const [bindQuery, setBindQuery] = useState('');

  const cardStyle = useMemo(
    () => ({
      backgroundColor: c.surface,
      borderColor: c.line,
      borderRadius: isGlass ? 20 : 16,
    }),
    [c.line, c.surface, isGlass],
  );

  const rawAccountById = useMemo(() => {
    const map = new Map<string, VaultDoc>();
    for (const doc of rawAccounts) {
      map.set(doc._id, doc);
    }
    return map;
  }, [rawAccounts]);
  const summaryById = useMemo(() => {
    const map = new Map<string, VaultDoc>();
    for (const doc of summaries) {
      map.set(doc._id, doc);
    }
    return map;
  }, [summaries]);

  const filteredBindCandidates = useMemo(() => {
    const q = bindQuery.trim().toLowerCase();
    return loginSummaries.filter(doc => {
      if (!q) return true;
      return (
        (doc.title || '').toLowerCase().includes(q) ||
        (doc.username || '').toLowerCase().includes(q)
      );
    });
  }, [bindQuery, loginSummaries]);

  const applyIncomingItems = useCallback(
    (
      incoming: MigratedTotpItem[],
      incomingWarnings: string[],
      replace = false,
    ) => {
      const merged = replace
        ? mergeMigratedItems([], incoming)
        : mergeMigratedItems(items, incoming);
      setItems(merged);
      setRowStates(prev => {
        const next: Record<string, ImportRowState> = replace ? {} : { ...prev };
        for (const item of merged) {
          if (next[item.key]) continue;
          const dupId = existingTotpMap.get(normalizeSecret(item.secret));
          const suggested = dupId ? undefined : suggestBindAccount(item, loginSummaries);
          next[item.key] = {
            selected: !dupId,
            mode: suggested ? 'bind' : 'create',
            targetAccountId: suggested?._id || '',
            digits: item.digits,
            algorithm: item.algorithm,
            encoder: item.encoder === 'steam' ? 'steam' : 'totp',
            duplicateId: dupId,
          };
        }
        return next;
      });
      setWarnings(prev =>
        Array.from(new Set(replace ? incomingWarnings : [...prev, ...incomingWarnings])),
      );
      setStep('preview');
    },
    [existingTotpMap, items, loginSummaries],
  );

  const consumeXposedBridge = useCallback(async () => {
    if (!visible || typeof native.takePendingXposedTotpImport !== 'function') return;
    try {
      const raw = await native.takePendingXposedTotpImport();
      if (!raw) return;
      const packet = JSON.parse(raw) as { source?: string; payload?: string };
      if (!packet.payload) return;
      const parsed =
        packet.source === 'steam'
          ? parseSteamGuardInput(packet.payload, 'steam-xposed')
          : parseAliyunBridgeJson(packet.payload);
      setWaitingXposed(null);
      setError('');
      applyIncomingItems(parsed.items, parsed.warnings, false);
      feedback.light();
      showToast(`已从 ${packet.source === 'steam' ? 'Steam' : '阿里云'} 接收 ${parsed.items.length} 条密钥`);
    } catch (err) {
      setWaitingXposed(null);
      setError(err instanceof Error ? err.message : '解析 LSPosed 回传数据失败');
    }
  }, [applyIncomingItems, visible]);

  useEffect(() => {
    if (!visible || typeof native.takePendingXposedTotpImport !== 'function') return;
    consumeXposedBridge();
    const evtSub = DeviceEventEmitter.addListener('VaultTotpBridgeReady', () => {
      consumeXposedBridge();
    });
    const appSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        consumeXposedBridge();
      }
    });
    return () => {
      evtSub.remove();
      appSub.remove();
    };
  }, [consumeXposedBridge, visible]);

  if (!visible) return null;

  const handleLaunchXposed = async (source: 'steam' | 'aliyun') => {
    if (busy || typeof native.launchXposedTotpImport !== 'function') return;
    setBusy(`xposed-${source}`);
    setError('');
    try {
      await native.launchXposedTotpImport(source);
      setWaitingXposed(source);
      feedback.light();
    } catch (err) {
      setWaitingXposed(null);
      setError(err instanceof Error ? err.message : '无法启动目标应用');
    } finally {
      setBusy('');
    }
  };

  const handleCancelXposed = async () => {
    setWaitingXposed(null);
    await native.cancelXposedTotpImport?.().catch(() => {});
  };

  const resetAndClose = () => {
    setPasteText('');
    setItems([]);
    setRowStates({});
    setWarnings([]);
    setScannedBatches([]);
    setBatchTotal(0);
    setError('');
    setBusy('');
    setWaitingXposed(null);
    native.cancelXposedTotpImport?.().catch(() => {});
    setBindPickerKey(null);
    setBindQuery('');
    setStep('source');
    close();
  };

  const handleScanQr = async () => {
    if (busy || typeof native.scanTotp !== 'function') return;
    setBusy('scanning');
    setError('');
    try {
      const raw = await native.scanTotp();
      await native.touch?.().catch(() => {});
      const trimmed = raw.trim();
      if (/^otpauth-migration:\/\//i.test(trimmed)) {
        const parsed = parseGoogleMigrationUri(trimmed);
        if (!parsed.items.length) {
          throw new Error(
            parsed.warnings[0] || '该迁移二维码中不包含可导入的 TOTP 条目',
          );
        }
        if (parsed.batch && parsed.batch.batchSize > 1) {
          setBatchTotal(parsed.batch.batchSize);
          setScannedBatches(prev =>
            prev.includes(parsed.batch!.batchIndex)
              ? prev
              : [...prev, parsed.batch!.batchIndex].sort((a, b) => a - b),
          );
        }
        applyIncomingItems(parsed.items, parsed.warnings, false);
        feedback.light();
        showToast(`已识别 ${parsed.items.length} 条动态码`);
      } else if (/^otpauth:\/\//i.test(trimmed)) {
        const single = parseOtpauthUri(trimmed);
        applyIncomingItems([single], [], false);
        feedback.light();
        showToast('已识别 1 条动态码');
      } else {
        throw new Error('请扫描 otpauth-migration:// 或 otpauth:// 二维码');
      }
    } catch (err) {
      const scanErr = err as { code?: string; message?: string };
      if (scanErr?.code !== 'TOTP_SCAN_CANCELLED') {
        setError(scanErr?.message || '识别二维码失败');
      }
    } finally {
      setBusy('');
    }
  };

  const handleParseText = () => {
    if (busy) return;
    setError('');
    try {
      const parsed = parseMigrationTextInput(pasteText);
      if (parsed.batch && parsed.batch.batchSize > 1) {
        setBatchTotal(parsed.batch.batchSize);
        setScannedBatches(prev =>
          prev.includes(parsed.batch!.batchIndex)
            ? prev
            : [...prev, parsed.batch!.batchIndex].sort((a, b) => a - b),
        );
      }
      setPasteText('');
      applyIncomingItems(parsed.items, parsed.warnings, false);
      feedback.light();
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析失败');
    }
  };

  const handleProbeRoot = async () => {
    if (busy || typeof native.probeTotpImportSources !== 'function') return;
    setBusy('probing');
    setError('');
    try {
      const res = JSON.parse(
        await native.probeTotpImportSources(),
      ) as RootTotpProbeResult;
      setProbe(res);
      if (!res.rooted) {
        setError(res.message || '未获取 Root 权限');
      } else {
        feedback.light();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '检测 Root 权限失败');
    } finally {
      setBusy('');
    }
  };

  const handleReadRoot = async (source: 'google' | 'microsoft' | 'steam') => {
    if (busy || typeof native.readRootTotpAccounts !== 'function') return;
    setBusy(`reading-${source}`);
    setError('');
    try {
      const res = JSON.parse(
        await native.readRootTotpAccounts(source),
      ) as RootTotpReadResult;
      if (!res.items.length) {
        throw new Error(
          res.warnings[0] ||
            (source === 'google'
              ? 'Google Authenticator 中未找到可导入的 TOTP 密钥'
              : source === 'steam'
              ? 'Steam 中未找到明文令牌文件'
              : 'Microsoft Authenticator 中未找到明文 TOTP 密钥'),
        );
      }
      applyIncomingItems(res.items, res.warnings, false);
      feedback.light();
      showToast(`已读取 ${res.items.length} 条动态码`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取验证器数据失败');
    } finally {
      setBusy('');
    }
  };

  const handlePickFile = async () => {
    if (busy || typeof native.pickTotpImportFile !== 'function') return;
    setBusy('picking');
    setError('');
    try {
      const content = await native.pickTotpImportFile();
      await native.touch?.().catch(() => {});
      if (!content) return;
      const trimmed = content.replace(/^\uFEFF/, '').trim();
      const parsed =
        trimmed.startsWith('{') || trimmed.startsWith('[')
          ? parseSteamGuardInput(trimmed, 'steam-file')
          : parseMigrationTextInput(trimmed);
      applyIncomingItems(parsed.items, parsed.warnings, false);
      feedback.light();
      showToast(`已识别 ${parsed.items.length} 条动态码`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取导入文件失败');
    } finally {
      setBusy('');
    }
  };

  const updateRow = (key: string, patch: Partial<ImportRowState>) => {
    setRowStates(prev => {
      const current = prev[key];
      if (!current) return prev;
      return { ...prev, [key]: { ...current, ...patch } };
    });
  };

  const selectedItems = items.filter(item => rowStates[item.key]?.selected);

  const handleImport = async () => {
    if (busy || !selectedItems.length) return;
    const effectiveGroupId = groupId || groups[0]?._id || '';
    const needGroup = selectedItems.some(
      item => rowStates[item.key]?.mode !== 'bind' || !rowStates[item.key]?.targetAccountId,
    );
    if (needGroup && !effectiveGroupId) {
      setError('请先选择用于新建账号的分组');
      return;
    }

    setBusy('importing');
    setError('');
    let importedCount = 0;
    const errors: string[] = [];
    try {
      let sortBase = rawAccounts.filter(doc => doc.groupId === effectiveGroupId).length;
      for (const item of selectedItems) {
        const state = rowStates[item.key];
        const totpConfig = toTotpConfig({
          ...item,
          digits: state?.digits || item.digits,
          algorithm: state?.algorithm || item.algorithm,
          encoder: state?.encoder || item.encoder,
        });
        try {
          if (state?.mode === 'bind' && state.targetAccountId) {
            const target = rawAccountById.get(state.targetAccountId);
            if (!target) {
              throw new Error(`找不到目标账号`);
            }
            const plain = await vault.decrypt(target);
            await vault.saveAccount({
              ...plain,
              totp: item.secret,
              totpConfig,
              _base: core.stable(target),
            });
          } else {
            const id = await native.randomId();
            await vault.saveAccount({
              _id: `account/${id}`,
              templateType: 'login',
              title: itemDisplayTitle(item),
              username: itemDisplayUsername(item),
              password: '',
              groupId: effectiveGroupId,
              sort: sortBase,
              totp: item.secret,
              totpConfig,
            });
            sortBase += 1;
          }
          importedCount += 1;
        } catch (err) {
          errors.push(
            `${itemDisplayTitle(item)}：${err instanceof Error ? err.message : '保存失败'}`,
          );
        }
      }
      if (importedCount > 0) {
        feedback.light();
        onImported?.(importedCount);
      }
      if (errors.length > 0) {
        setError(`成功 ${importedCount} 条，失败 ${errors.length} 条：\n${errors.slice(0, 3).join('\n')}`);
        return;
      }
      showToast(`已导入 ${importedCount} 条动态验证码`);
      resetAndClose();
    } finally {
      setBusy('');
    }
  };

  const toggleAll = (selected: boolean) => {
    setRowStates(prev => {
      const next: Record<string, ImportRowState> = {};
      for (const item of items) {
        const current = prev[item.key];
        if (current) {
          next[item.key] = { ...current, selected };
        }
      }
      return next;
    });
  };

  const canScan = typeof native.scanTotp === 'function';
  const canPickFile = typeof native.pickTotpImportFile === 'function';
  const canRoot = typeof native.probeTotpImportSources === 'function';
  const canXposed = typeof native.launchXposedTotpImport === 'function';

  return (
    <ModalScreen
      title="迁移导入验证码"
      close={resetAndClose}
      onInteract={() => native.touch?.().catch(() => {})}
    >
      {error ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[
            styles.banner,
            {
              backgroundColor: c.dangerSurface,
              borderColor: c.dangerBorder,
            },
          ]}
        >
          <AppIcon name="warning" size={16} color={c.danger} />
          <Text style={[styles.bannerText, { color: c.danger }]}>{error}</Text>
        </View>
      ) : null}

      {step === 'source' ? (
        <>
          <View style={[styles.card, cardStyle]}>
            <SectionHeading title="二维码或链接导入（免 Root）" icon="search" />
            <Text style={[styles.desc, { color: c.muted }]}>
              支持 Google 迁移码（otpauth-migration://）、标准 otpauth://totp/、Steam .maFile 文件与 Base64 shared_secret。
            </Text>
            {canScan ? (
              <Button
                title={busy === 'scanning' ? '正在打开相机…' : '扫描迁移二维码'}
                disabled={Boolean(busy)}
                icon="search"
                onPress={handleScanQr}
              />
            ) : null}
            {canPickFile ? (
              <Button
                secondary
                title={busy === 'picking' ? '正在读取文件…' : '选择 Steam .maFile / JSON 文件'}
                disabled={Boolean(busy)}
                icon="folder"
                onPress={handlePickFile}
              />
            ) : null}
            <Field
              label="粘贴迁移链接、.maFile JSON 或密钥"
              value={pasteText}
              onChange={setPasteText}
              placeholder="otpauth-migration://... 或 { &quot;shared_secret&quot;: ... }"
              multiline
              maxHeight={120}
            />
            <Button
              secondary
              title="解析粘贴内容"
              disabled={Boolean(busy) || !pasteText.trim()}
              icon="check"
              onPress={handleParseText}
            />
          </View>

          {canXposed ? (
            <View style={[styles.card, cardStyle]}>
              <SectionHeading title="LSPosed / Vector 进程内导入" icon="key" />
              <Text style={[styles.desc, { color: c.muted }]}>
                用于新版 Steam（Android Keystore）和阿里云 App（SecurityGuard）。首次使用需在 Vector / LSPosed 中启用「墨匣」模块、勾选对应应用并重启目标应用。
              </Text>
              {waitingXposed ? (
                <View
                  style={[
                    styles.sourceRow,
                    { borderColor: c.primary, backgroundColor: c.soft },
                  ]}
                >
                  <View style={styles.sourceMeta}>
                    <Text style={[styles.sourceTitle, { color: c.primary }]}>
                      等待 {waitingXposed === 'steam' ? 'Steam' : '阿里云 App'} 回传…
                    </Text>
                    <Text style={[styles.sourceSub, { color: c.muted }]}>
                      请打开{waitingXposed === 'steam' ? '「令牌 / Steam Guard」' : '「虚拟 MFA」'}页，完成后自动返回预览。后台锁定设为「立即」时会清空等待窗口。
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="取消等待回传"
                    onPress={handleCancelXposed}
                    style={[
                      styles.inlineBtn,
                      { backgroundColor: c.surface, borderColor: c.line },
                    ]}
                  >
                    <Text style={[styles.inlineBtnText, { color: c.muted }]}>
                      取消
                    </Text>
                  </Pressable>
                </View>
              ) : null}
              <View style={styles.rowBtns}>
                <View style={styles.flex1}>
                  <Button
                    secondary
                    title={busy === 'xposed-steam' ? '正在启动…' : '导入 Steam'}
                    disabled={Boolean(busy)}
                    onPress={() => handleLaunchXposed('steam')}
                  />
                </View>
                <View style={styles.flex1}>
                  <Button
                    secondary
                    title={busy === 'xposed-aliyun' ? '正在启动…' : '导入阿里云 MFA'}
                    disabled={Boolean(busy)}
                    onPress={() => handleLaunchXposed('aliyun')}
                  />
                </View>
              </View>
            </View>
          ) : null}

          {canRoot ? (
            <View style={[styles.card, cardStyle]}>
              <SectionHeading title="Root 直接读取本机验证器" icon="shield" />
              <Text style={[styles.desc, { color: c.muted }]}>
                仅在点击下方按钮时申请 su 权限，读取后立即删除临时副本。
              </Text>
              <Button
                secondary
                title={busy === 'probing' ? '正在检测 Root…' : probe?.rooted ? '重新检测本机应用' : '申请 Root 并检测'}
                disabled={Boolean(busy)}
                icon="shield"
                onPress={handleProbeRoot}
              />

              {probe?.rooted ? (
                <View style={styles.sourceList}>
                  <View
                    style={[
                      styles.sourceRow,
                      { borderColor: c.line, backgroundColor: c.soft },
                    ]}
                  >
                    <View style={styles.sourceMeta}>
                      <Text style={[styles.sourceTitle, { color: c.ink }]}>
                        Google Authenticator
                      </Text>
                      <Text style={[styles.sourceSub, { color: c.muted }]}>
                        {probe.apps.google
                          ? '已检测到本地数据库'
                          : '未检测到本地数据库'}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="读取 Google Authenticator"
                      disabled={!probe.apps.google || Boolean(busy)}
                      onPress={() => handleReadRoot('google')}
                      style={({ pressed }) => [
                        styles.inlineBtn,
                        {
                          backgroundColor: probe.apps.google
                            ? c.primary
                            : c.surface,
                          borderColor: probe.apps.google ? c.primary : c.line,
                          opacity: !probe.apps.google || busy ? 0.5 : pressed ? 0.7 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineBtnText,
                          { color: probe.apps.google ? c.onPrimary : c.muted },
                        ]}
                      >
                        {busy === 'reading-google' ? '读取中…' : '读取'}
                      </Text>
                    </Pressable>
                  </View>

                  <View
                    style={[
                      styles.sourceRow,
                      { borderColor: c.line, backgroundColor: c.soft },
                    ]}
                  >
                    <View style={styles.sourceMeta}>
                      <Text style={[styles.sourceTitle, { color: c.ink }]}>
                        Microsoft Authenticator
                      </Text>
                      <Text style={[styles.sourceSub, { color: c.muted }]}>
                        {probe.apps.microsoft
                          ? '已检测到 PhoneFactor 数据库'
                          : '未检测到本地数据库'}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="读取 Microsoft Authenticator"
                      disabled={!probe.apps.microsoft || Boolean(busy)}
                      onPress={() => handleReadRoot('microsoft')}
                      style={({ pressed }) => [
                        styles.inlineBtn,
                        {
                          backgroundColor: probe.apps.microsoft
                            ? c.primary
                            : c.surface,
                          borderColor: probe.apps.microsoft ? c.primary : c.line,
                          opacity: !probe.apps.microsoft || busy ? 0.5 : pressed ? 0.7 : 1,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.inlineBtnText,
                          { color: probe.apps.microsoft ? c.onPrimary : c.muted },
                        ]}
                      >
                        {busy === 'reading-microsoft' ? '读取中…' : '读取'}
                      </Text>
                    </Pressable>
                  </View>

                  <View
                    style={[
                      styles.sourceRow,
                      { borderColor: c.line, backgroundColor: c.soft },
                    ]}
                  >
                    <View style={styles.sourceMeta}>
                      <Text style={[styles.sourceTitle, { color: c.ink }]}>
                        Steam Guard
                      </Text>
                      <Text style={[styles.sourceSub, { color: c.muted }]}>
                        {probe.apps.steam
                          ? '已检测到旧版 Steamguard 明文文件'
                          : probe.apps.steamEncrypted
                          ? '检测到新版 Steam App（v3.x），密钥经 Android Keystore 加密存储于 SecureStore 中。请使用上方「LSPosed / Vector 进程内导入」或选择 .maFile 导入。'
                          : '未检测到本地 Steam 令牌'}
                      </Text>
                    </View>
                    {probe.apps.steam ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="读取 Steam Guard"
                        disabled={Boolean(busy)}
                        onPress={() => handleReadRoot('steam')}
                        style={({ pressed }) => [
                          styles.inlineBtn,
                          {
                            backgroundColor: c.primary,
                            borderColor: c.primary,
                            opacity: busy ? 0.5 : pressed ? 0.7 : 1,
                          },
                        ]}
                      >
                        <Text style={[styles.inlineBtnText, { color: c.onPrimary }]}>
                          {busy === 'reading-steam' ? '读取中…' : '读取'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.sourceRow,
                      { borderColor: c.line, backgroundColor: c.soft },
                    ]}
                  >
                    <View style={styles.sourceMeta}>
                      <Text style={[styles.sourceTitle, { color: c.ink }]}>
                        阿里云 App 虚拟 MFA
                      </Text>
                      <Text style={[styles.sourceSub, { color: c.muted }]}>
                        {probe.apps.aliyun
                          ? '已检测到数据目录，但 OTP_USER_LIST 经阿里云安全保镖（SecurityGuard）加密。请使用上方「LSPosed / Vector 进程内导入」或重新绑定扫码录入。'
                          : '未检测到阿里云 App 本地数据'}
                      </Text>
                    </View>
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}

          {items.length > 0 ? (
            <Button
              title={`返回预览（已识别 ${items.length} 条）`}
              onPress={() => setStep('preview')}
            />
          ) : null}
        </>
      ) : (
        <>
          <View style={[styles.card, cardStyle]}>
            <View style={styles.previewHeader}>
              <Text style={[styles.previewTitle, { color: c.ink }]}>
                已识别 {items.length} 条 · 已勾选 {selectedItems.length} 条
              </Text>
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="全选"
                  onPress={() => toggleAll(true)}
                  hitSlop={6}
                >
                  <Text style={[styles.linkText, { color: c.primary }]}>全选</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="全不选"
                  onPress={() => toggleAll(false)}
                  hitSlop={6}
                >
                  <Text style={[styles.linkText, { color: c.muted }]}>清空</Text>
                </Pressable>
              </View>
            </View>

            {batchTotal > 1 ? (
              <Text style={[styles.desc, { color: c.primary }]}>
                分批迁移码进度：{scannedBatches.length} / {batchTotal} 张
              </Text>
            ) : null}

            {warnings.map((w, i) => (
              <Text key={`${i}-${w}`} style={[styles.warnText, { color: c.warning }]}>
                • {w}
              </Text>
            ))}

            <View style={styles.rowBtns}>
              {canScan ? (
                <View style={styles.flex1}>
                  <Button
                    secondary
                    title={busy === 'scanning' ? '正在打开相机…' : '继续扫码'}
                    disabled={Boolean(busy)}
                    onPress={handleScanQr}
                  />
                </View>
              ) : null}
              <View style={styles.flex1}>
                <Button
                  secondary
                  title="添加其他来源"
                  disabled={Boolean(busy)}
                  onPress={() => setStep('source')}
                />
              </View>
            </View>
          </View>

          {selectedItems.some(
            item => rowStates[item.key]?.mode !== 'bind' || !rowStates[item.key]?.targetAccountId,
          ) && groups.length > 0 ? (
            <View style={[styles.card, cardStyle]}>
              <SectionHeading title="新建账号默认分组" icon="folder" />
              <GroupPicker
                docs={docs}
                value={groupId || groups[0]?._id || ''}
                onChange={setGroupId}
              />
            </View>
          ) : null}

          <View style={styles.itemList}>
            {items.map(item => {
              const state = rowStates[item.key];
              if (!state) return null;
              const title = itemDisplayTitle(item);
              const username = itemDisplayUsername(item);
              const targetDoc = state.targetAccountId
                ? summaryById.get(state.targetAccountId)
                : undefined;
              return (
                <View
                  key={item.key}
                  style={[
                    styles.itemCard,
                    cardStyle,
                    state.selected && { borderColor: c.primary },
                  ]}
                >
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: state.selected }}
                    accessibilityLabel={`选择 ${title}`}
                    onPress={() => {
                      feedback.light();
                      updateRow(item.key, { selected: !state.selected });
                    }}
                    style={styles.itemTop}
                  >
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: state.selected ? c.primary : c.line,
                          backgroundColor: state.selected ? c.primary : 'transparent',
                        },
                      ]}
                    >
                      {state.selected ? (
                        <AppIcon name="check" size={14} color={c.onPrimary} />
                      ) : null}
                    </View>
                    <View style={styles.itemMeta}>
                      <Text style={[styles.itemTitle, { color: c.ink }]} numberOfLines={1}>
                        {title}
                      </Text>
                      {username ? (
                        <Text style={[styles.itemSub, { color: c.muted }]} numberOfLines={1}>
                          {username}
                        </Text>
                      ) : null}
                      <View style={styles.badgeRow}>
                        <Text style={[styles.metaChip, { color: c.muted, backgroundColor: c.soft }]}>
                          {state.encoder === 'steam'
                            ? 'Steam · 5 位'
                            : `${state.algorithm} · ${state.digits} 位`}
                        </Text>
                        {state.duplicateId ? (
                          <Text
                            style={[
                              styles.metaChip,
                              {
                                color: c.warning,
                                backgroundColor: isDark
                                  ? 'rgba(245, 158, 11, 0.16)'
                                  : '#FEF3C7',
                              },
                            ]}
                          >
                            已存在相同密钥
                          </Text>
                        ) : null}
                      </View>
                      {item.warning ? (
                        <Text style={[styles.warnText, { color: c.warning }]}>
                          {item.warning}
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>

                  {state.selected ? (
                    <View style={[styles.itemControls, { borderTopColor: c.line }]}>
                      <View style={styles.chipRow}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            updateRow(item.key, { mode: 'create', targetAccountId: '' })
                          }
                          style={[
                            styles.smallChip,
                            {
                              backgroundColor:
                                state.mode === 'create' ? c.primary : c.soft,
                              borderColor:
                                state.mode === 'create' ? c.primary : c.line,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              { color: state.mode === 'create' ? c.onPrimary : c.muted },
                            ]}
                          >
                            新建账号
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            if (!loginSummaries.length) {
                              Alert.alert('没有可绑定的账号', '当前密码库没有登录凭证账号，将改为新建账号。');
                              return;
                            }
                            if (state.targetAccountId) {
                              updateRow(item.key, { mode: 'bind' });
                            } else {
                              setBindQuery('');
                              setBindPickerKey(item.key);
                            }
                          }}
                          style={[
                            styles.smallChip,
                            {
                              backgroundColor:
                                state.mode === 'bind' ? c.primary : c.soft,
                              borderColor:
                                state.mode === 'bind' ? c.primary : c.line,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallChipText,
                              { color: state.mode === 'bind' ? c.onPrimary : c.muted },
                            ]}
                          >
                            绑定已有
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="切换验证码格式"
                          onPress={() => {
                            if (state.encoder === 'steam') {
                              updateRow(item.key, { encoder: 'totp', digits: 6, algorithm: 'SHA1' });
                            } else if (state.digits === 6) {
                              updateRow(item.key, { encoder: 'totp', digits: 8 });
                            } else {
                              updateRow(item.key, { encoder: 'steam', digits: 5, algorithm: 'SHA1' });
                            }
                          }}
                          style={[
                            styles.smallChip,
                            { backgroundColor: c.soft, borderColor: c.line },
                          ]}
                        >
                          <Text style={[styles.smallChipText, { color: c.ink }]}>
                            {state.encoder === 'steam' ? 'Steam 5 位' : `${state.digits} 位`}
                          </Text>
                        </Pressable>

                        {state.encoder !== 'steam' ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="切换哈希算法"
                            onPress={() =>
                              updateRow(item.key, {
                                algorithm:
                                  state.algorithm === 'SHA1'
                                    ? 'SHA256'
                                    : state.algorithm === 'SHA256'
                                    ? 'SHA512'
                                    : 'SHA1',
                              })
                            }
                            style={[
                              styles.smallChip,
                              { backgroundColor: c.soft, borderColor: c.line },
                            ]}
                          >
                            <Text style={[styles.smallChipText, { color: c.ink }]}>
                              {state.algorithm}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>

                      {state.mode === 'bind' ? (
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            setBindQuery('');
                            setBindPickerKey(item.key);
                          }}
                          style={[
                            styles.targetRow,
                            { backgroundColor: c.soft, borderColor: c.line },
                          ]}
                        >
                          <Text style={[styles.targetText, { color: c.ink }]} numberOfLines={1}>
                            {targetDoc
                              ? `绑定至：${targetDoc.title}${targetDoc.username ? `（${targetDoc.username}）` : ''}${targetDoc.totp ? ' [将覆盖原验证码]' : ''}`
                              : '点击选择要绑定的已有账号'}
                          </Text>
                          <AppIcon name="right" size={14} color={c.muted} />
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>

          <Button
            title={
              busy === 'importing'
                ? '正在导入…'
                : `导入所选 (${selectedItems.length})`
            }
            disabled={Boolean(busy) || selectedItems.length === 0}
            icon="check"
            onPress={handleImport}
          />
        </>
      )}

      {bindPickerKey ? (
        <Modal
          visible
          animationType={currentTheme.motion.springEnabled ? 'slide' : 'none'}
          onRequestClose={() => setBindPickerKey(null)}
        >
          <SafeAreaProvider>
            <KeyboardAvoidingView
              style={[styles.pickerFull, { backgroundColor: c.background }]}
              behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            >
              <SafeAreaView style={[styles.pickerFull, { backgroundColor: c.background }]}>
                <PageHeader
                  title="选择要绑定的账号"
                  onBack={() => setBindPickerKey(null)}
                />
                <View style={styles.pickerBody}>
                  <Field
                    label="搜索已有账号"
                    value={bindQuery}
                    onChange={setBindQuery}
                    placeholder="输入账号名称或用户名"
                  />
                  <FlatList
                    data={filteredBindCandidates}
                    keyExtractor={doc => doc._id}
                    contentContainerStyle={styles.pickerList}
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    ListEmptyComponent={
                      <Text style={[styles.desc, { color: c.muted }]}>
                        没有匹配的登录凭证账号
                      </Text>
                    }
                    renderItem={({ item: doc }) => (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          updateRow(bindPickerKey, {
                            mode: 'bind',
                            targetAccountId: doc._id,
                          });
                          setBindPickerKey(null);
                        }}
                        style={[
                          styles.pickerItem,
                          { backgroundColor: c.surface, borderColor: c.line },
                        ]}
                      >
                        <Text style={[styles.itemTitle, { color: c.ink }]} numberOfLines={1}>
                          {doc.title || '未命名账号'}
                        </Text>
                        <Text style={[styles.itemSub, { color: c.muted }]} numberOfLines={1}>
                          {[doc.username, doc.totp ? '已有验证码（选择后覆盖）' : '']
                            .filter(Boolean)
                            .join(' · ') || '登录凭证'}
                        </Text>
                      </Pressable>
                    )}
                  />
                </View>
              </SafeAreaView>
            </KeyboardAvoidingView>
          </SafeAreaProvider>
        </Modal>
      ) : null}
    </ModalScreen>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  card: {
    borderWidth: 1,
    padding: spacing.md,
    gap: 12,
  },
  desc: {
    fontSize: 13,
    lineHeight: 19,
  },
  warnText: {
    fontSize: 12,
    lineHeight: 17,
  },
  sourceList: {
    gap: 8,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  sourceMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sourceTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  sourceSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  inlineBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 36,
    justifyContent: 'center',
  },
  inlineBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: '700',
    flexShrink: 1,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 14,
  },
  linkText: {
    fontSize: 13,
    fontWeight: '600',
  },
  rowBtns: {
    flexDirection: 'row',
    gap: 10,
  },
  flex1: {
    flex: 1,
  },
  itemList: {
    gap: 10,
  },
  itemCard: {
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  itemMeta: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  itemSub: {
    fontSize: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaChip: {
    fontSize: 11,
    fontWeight: '600',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  itemControls: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  smallChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  smallChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  targetText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  pickerFull: {
    flex: 1,
  },
  pickerBody: {
    flex: 1,
    padding: spacing.md,
    gap: 12,
  },
  pickerList: {
    gap: 8,
    paddingBottom: 24,
  },
  pickerItem: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 3,
  },
});
