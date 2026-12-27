import React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, AppState, BackHandler, DeviceEventEmitter, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StatusBar, Text, ToastAndroid, View, findNodeHandle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { syncOutcome } from '../../public/save-status';
import { entryTags } from '../../public/entry-tags';
import { computeTotp, core, native, vault } from "./vault";
import { useAutoBiometricUnlock } from "./useAutoBiometricUnlock";
import { useConnectionSetup } from './useConnectionSetup';
import { SelfhostModal } from './screens/SelfhostModal';
import { ApplicationUpdate } from './screens/ApplicationUpdate';
import { VaultHome, VaultTabs } from "./VaultHome";
import { colors as C, useTheme } from "./ui/theme";
import { feedback } from "./ui/feedback";
import { AppIcon } from "./ui/icons";
import { Button, Field, SectionHeading } from "./ui/controls";
import { PrismCard, PrismShowcase, PrismText, usePrismTheme } from './prism';
import { GlassSwitch as Switch } from './ui/GlassSwitch';
import { LiquidGlassSegmentedControl } from './ui/LiquidGlassSegmentedControl';
import { PageHeader } from "./ui/ScreenLayout";
import { HealthCheckModal } from "./HealthCheckModal";
import type { Connection, VaultView } from "./vault";
import type { VaultDoc } from "../public-types";
import { Tab, Report, createGroupPathLookup } from './vaultPresentation'
import { useAppStyles } from './ui/appStyles'
import { ConflictCard } from './screens/ConflictCard'
import { AccountEditor } from './screens/AccountEditor'
import { GroupEditor } from './screens/GroupEditor'
import { PasswordGenerator } from './screens/PasswordGenerator'
import { ChangeServerModal } from './screens/ChangeServerModal'
import { RestoreBackupModal } from './screens/RestoreBackupModal'
import mobilePkg from '../package.json'
import { SyncManagement } from './screens/SyncManagement'
import { TotpScreen } from './screens/TotpScreen'
import { TotpImportModal } from './screens/TotpImportModal'
import { AmbientBackdrop, BACKGROUND_PRESETS } from './ui/AmbientBackdrop'
import { DraggableGlassFab } from './ui/DraggableGlassFab'
import { GlassParamControl } from './ui/GlassParamControl'
import { WebdavPresetBar } from './ui/WebdavPresetBar'
import { getGlassBottomLayout } from './ui/glassLayout';

function showToast(message: string) {
  if (Platform.OS === 'android' && ToastAndroid?.show) {
    ToastAndroid.show(message, ToastAndroid.SHORT);
  }
}

export function Main() {
  const s = useAppStyles();
  const { scheme: prismScheme } = usePrismTheme();
  const {
    preferences,
    currentTheme,
    isDark,
    dynamicColorsSupported,
    setVisualTheme,
    setColorMode,
    setDynamicColor,
    setGlassQuality,
    setReduceTransparency,
    setReduceMotion,
    setPredictiveBack,
    setBackgroundPreset,
    setCustomBackground,
    setBackgroundDim,
    resetPreferences,
  } = useTheme();
  const glassLayout = getGlassBottomLayout(0);
  const [hapticsEnabled, setHapticsEnabled] = useState(feedback.isEnabled());
  const [view, setView] = useState<VaultView>(vault.view());
  const [tab, setTab] = useState<Tab>('vault');
  const mainBackdropRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const [mainBackdropTag, setMainBackdropTag] = useState<number | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [summaries, setSummaries] = useState<VaultDoc[]>([]);
  const [editor, setEditor] = useState<{
    doc: VaultDoc;
    original?: VaultDoc;
  } | null>(null);
  const [groupEditor, setGroupEditor] = useState<VaultDoc | null>(null);
  const [generatorOpen, setGeneratorOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const [totpImportOpen, setTotpImportOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [prismShowcaseOpen, setPrismShowcaseOpen] = useState(false);
  const [changeServerMode, setChangeServerMode] = useState<'change' | 'relogin' | null>(null);
  const [selfhostOpen, setSelfhostOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const [backupFileText, setBackupFileText] = useState('');
  const [hasLocal, setHasLocal] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const {setup, setSetup, restoreSetup} = useConnectionSetup();
  const lockScroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [password, setPassword] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [pairingDraft, setPairingDraft] = useState('');
  const [createMode, setCreateMode] = useState<'connect' | 'create'>('connect');
  const [newMasterPassword, setNewMasterPassword] = useState('');
  const [newMasterConfirm, setNewMasterConfirm] = useState('');
  const [createWithWebdav, setCreateWithWebdav] = useState(false);
  const [takeoverPassword, setTakeoverPassword] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [config, setConfig] = useState<Connection>({
    url: '',
    username: '',
    password: '',
    allowHttp: false,
  });
  const [bio, setBio] = useState({ available: false, enabled: false });
  const [allowScreenshots, setAllowScreenshots] = useState<boolean | null>(null);
  const [screenshotBusy, setScreenshotBusy] = useState(false);
  const [bgLockDelayMs, setBgLockDelayMs] = useState<number>(30000);
  const bgLockDelayRef = useRef<number>(30000);
  const [autofillCopyTotp, setAutofillCopyTotp] = useState(false);
  const [connectionReady, setConnectionReady] = useState(false);
  const [busyFavorite, setBusyFavorite] = useState('');
  const [active, setActive] = useState(AppState.currentState === 'active');
  const operate = useCallback(async (action: () => Promise<unknown>) => {
    setWorking(true);
    setError('');
    try {
      await action();
      setPairingCode('');
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败');
    } finally {
      setWorking(false);
      setPassword('');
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
      !restoreOpen &&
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
  const acceptPairingCode = useCallback((code: string) => {
    setSetup(true);
    setConnecting(false);
    setPairingCode(code);
    setError('');
  }, [setSetup]);
  const restorePairingScan = useCallback(async () => {
    const code = await native.takePendingPairingScan();
    if (code) acceptPairingCode(code);
  }, [acceptPairingCode]);
  useEffect(() => {
    const unsubscribe = vault.subscribe(setView);
    const restoreConnection = async () => {
      setConnectionReady(false);
      await restorePairingScan();
      const value = await native.readLocal();
      const resumed = await vault.resumeConnection();
      setHasLocal(!!value);
      const restored = restoreSetup(!!value, resumed);
      if (restored && resumed) {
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
    native.getScreenshotAllowed().then(setAllowScreenshots).catch(() => setError('无法读取截屏设置'));
    if (typeof native.getSecurityPreferences === 'function') {
      native
        .getSecurityPreferences()
        .then(raw => {
          const parsed = JSON.parse(raw);
          const delay = Number(parsed.backgroundLockDelayMs);
          if (Number.isFinite(delay)) {
            bgLockDelayRef.current = delay;
            setBgLockDelayMs(delay);
          }
          setAutofillCopyTotp(Boolean(parsed.autofillCopyTotp));
        })
        .catch(() => {});
    }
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
        if (bgLockDelayRef.current === 0) {
          vault.lock().catch(() => {});
        }
        setPassword('');
        setConfig(previous => ({ ...previous, password: '' }));
        setConnecting(false);
      } else {
        (async () => {
          if (typeof native.isSessionUnlocked === 'function') {
            const stillUnlocked = await native.isSessionUnlocked();
            if (!stillUnlocked && vault.view().unlocked) {
              vault.nativeLocked();
            }
          }
          await restoreConnection();
          vault.schedule();
        })().catch(e =>
          setError(e instanceof Error ? e.message : '恢复连接失败'),
        );
        refreshBio();
      }
    });
    const network = DeviceEventEmitter.addListener('VaultNetworkAvailable', () => vault.wake());
    const scanReady = DeviceEventEmitter.addListener('VaultPairingScanReady', () => {
      restorePairingScan().catch(() => {});
    });
    return () => {
      unsubscribe();
      locked.remove();
      state.remove();
      network.remove();
      scanReady.remove();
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
      setChangeServerMode(null);
      setSummaries([]);
      setQuery('');
      setSelectedGroup('');
      setSelectedTag('');
      setTakeoverPassword('');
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
    const accountDocs = view.docs.filter(doc => doc._id.startsWith('account/'));
    (typeof vault.summariesFor === 'function'
      ? vault.summariesFor(accountDocs)
      : Promise.all(accountDocs.map(doc => vault.summary(doc)))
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
  const canGoBackInApp = !view.unlocked
    ? Boolean(pairingCode || selfhostOpen || (setup && hasLocal))
    : Boolean(
        editor ||
          groupEditor ||
          generatorOpen ||
          healthOpen ||
          totpImportOpen ||
          changeServerMode ||
          prismShowcaseOpen ||
          restoreOpen ||
          tab !== 'vault' ||
          query ||
          favorites ||
          selectedTag ||
          selectedGroup,
      );

  const handleInAppBack = useCallback(() => {
    if (!view.unlocked) {
      if (selfhostOpen) {
        setSelfhostOpen(false);
        return true;
      }
      if (pairingCode) {
        setPairingCode('');
        setPassword('');
        return true;
      }
      if (setup && hasLocal) {
        vault.cancelConnection().catch(() => {});
        setSetup(false);
        setConnecting(false);
        return true;
      }
      return false;
    }
    if (editor) {
      setEditor(null);
      return true;
    }
    if (groupEditor) {
      setGroupEditor(null);
      return true;
    }
    if (generatorOpen) {
      setGeneratorOpen(false);
      return true;
    }
    if (healthOpen) {
      setHealthOpen(false);
      return true;
    }
    if (totpImportOpen) {
      setTotpImportOpen(false);
      return true;
    }
    if (changeServerMode) {
      setChangeServerMode(null);
      return true;
    }
    if (prismShowcaseOpen) {
      setPrismShowcaseOpen(false);
      return true;
    }
    if (restoreOpen) {
      setRestoreOpen(false);
      return true;
    }
    if (tab !== 'vault') {
      setTab('vault');
      return true;
    }
    if (query) {
      setQuery('');
      return true;
    }
    if (favorites) {
      setFavorites(false);
      return true;
    }
    if (selectedTag) {
      setSelectedTag('');
      return true;
    }
    if (selectedGroup) {
      setSelectedGroup('');
      return true;
    }
    return false;
  }, [
    view.unlocked,
    selfhostOpen,
    pairingCode,
    setup,
    hasLocal,
    editor,
    groupEditor,
    generatorOpen,
    healthOpen,
    totpImportOpen,
    changeServerMode,
    prismShowcaseOpen,
    restoreOpen,
    tab,
    query,
    favorites,
    selectedTag,
    selectedGroup,
  ]);

  const handleInAppBackRef = useRef(handleInAppBack);
  handleInAppBackRef.current = handleInAppBack;
  const predictiveProgress = useRef(new Animated.Value(0)).current;
  const [predictiveEdge, setPredictiveEdge] = useState<number>(0);

  useEffect(() => {
    native
      .setPredictiveBackState?.(preferences.predictiveBack, canGoBackInApp)
      .catch(() => {});
  }, [preferences.predictiveBack, canGoBackInApp]);

  useEffect(() => {
    if (!preferences.predictiveBack) {
      predictiveProgress.setValue(0);
      return;
    }
    const sub = DeviceEventEmitter.addListener(
      'VaultPredictiveBack',
      (evt: { phase?: string; progress?: number; edge?: number }) => {
        if (!evt) return;
        if (evt.phase === 'start') {
          setPredictiveEdge(evt.edge ?? 0);
          predictiveProgress.setValue(0);
        } else if (evt.phase === 'progress') {
          if (typeof evt.edge === 'number') setPredictiveEdge(evt.edge);
          predictiveProgress.setValue(
            Math.max(0, Math.min(1, evt.progress ?? 0)),
          );
        } else if (evt.phase === 'cancel') {
          Animated.spring(predictiveProgress, {
            toValue: 0,
            useNativeDriver: true,
            damping: 20,
            stiffness: 280,
          }).start();
        } else if (evt.phase === 'commit') {
          predictiveProgress.setValue(0);
          handleInAppBackRef.current();
        }
      },
    );
    return () => sub.remove();
  }, [preferences.predictiveBack, predictiveProgress]);

  useEffect(() => {
    if (preferences.predictiveBack && !canGoBackInApp) {
      return;
    }
    const back = BackHandler.addEventListener('hardwareBackPress', handleInAppBack);
    return () => back.remove();
  }, [preferences.predictiveBack, canGoBackInApp, handleInAppBack]);
  const { groupMeta, childrenByParent } = useMemo(() => {
    const groupPath = createGroupPathLookup(view.docs);
    const map = new Map<
      string,
      { path: string; count: number }
    >();
    const directCounts = new Map<string, number>();
    const childrenByParent = new Map<string, string[]>();
    for (const doc of view.docs) {
      if (doc._id.startsWith('account/') && doc.groupId) {
        directCounts.set(doc.groupId, (directCounts.get(doc.groupId) || 0) + 1);
      } else if (doc._id.startsWith('group/') && doc.parentId) {
        const arr = childrenByParent.get(doc.parentId) || [];
        arr.push(doc._id);
        childrenByParent.set(doc.parentId, arr);
      }
    }
    const subtreeCounts = new Map<string, number>();
    const countSubtree = (
      id: string,
      visiting: Set<string>,
    ): number => {
      const cached = subtreeCounts.get(id);
      if (cached !== undefined) return cached;
      if (visiting.has(id)) {
        return 0;
      }
      visiting.add(id);
      let count = directCounts.get(id) || 0;
      for (const childId of childrenByParent.get(id) || []) {
        count += countSubtree(childId, visiting);
      }
      visiting.delete(id);
      subtreeCounts.set(id, count);
      return count;
    };
    for (const doc of view.docs) {
      if (doc._id.startsWith('group/')) {
        map.set(doc._id, {
          path: groupPath(doc._id),
          count: countSubtree(doc._id, new Set()),
        });
      }
    }
    return { groupMeta: map, childrenByParent };
  }, [view.docs]);
  const groups = useMemo(
    () =>
      view.docs
        .filter(d => d._id.startsWith('group/'))
        .sort((a, b) =>
          (groupMeta.get(a._id)?.path || '').localeCompare(
            groupMeta.get(b._id)?.path || '',
          ),
        ),
    [view.docs, groupMeta],
  );
  const hierarchicalGroups = useMemo(() => {
    const childrenMap = new Map<string, VaultDoc[]>();
    const roots: VaultDoc[] = [];
    for (const g of groups) {
      if (g.parentId && groupMeta.has(g.parentId)) {
        const arr = childrenMap.get(g.parentId) || [];
        arr.push(g);
        childrenMap.set(g.parentId, arr);
      } else {
        roots.push(g);
      }
    }
    const result: { doc: VaultDoc; depth: number; hasChildren: boolean }[] = [];
    const seen = new Set<string>();
    const traverse = (node: VaultDoc, depth: number) => {
      if (seen.has(node._id)) return;
      seen.add(node._id);
      const children = childrenMap.get(node._id) || [];
      const hasChildren = children.length > 0;
      result.push({ doc: node, depth, hasChildren });
      if (expandedGroups[node._id]) {
        for (const child of children) {
          traverse(child, depth + 1);
        }
      }
    };
    for (const r of roots) {
      traverse(r, 0);
    }
    return result;
  }, [groups, groupMeta, expandedGroups]);
  const handleGroupLongPress = useCallback(
    (group: VaultDoc) => {
      const count = groupMeta.get(group._id)?.count ?? 0;
      Alert.alert(
        group.name || '未命名分组',
        `包含 ${count} 个账号`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '查看账号',
            onPress: () => {
              setSelectedGroup(group._id);
              setTab('vault');
            },
          },
          {
            text: '编辑分组',
            onPress: () => setGroupEditor(group),
          },
          {
            text: '删除分组',
            style: 'destructive',
            onPress: () =>
              report(async () => {
                const hasSub = groups.some(g => g.parentId === group._id);
                if (count > 0 || hasSub) {
                  throw new Error('请先移动或删除该分组下的账号与子分组');
                }
                await vault.remove(group);
              }),
          },
        ],
      );
    },
    [groupMeta, groups, report],
  );
  const q = query.trim().toLocaleLowerCase();
  const selectedGroupIds = useMemo(() => {
    if (!selectedGroup) return null;
    const ids = new Set([selectedGroup]);
    if (groupMeta.has(selectedGroup)) {
      for (const id of ids) {
        for (const child of childrenByParent.get(id) || []) ids.add(child);
      }
    }
    return ids;
  }, [childrenByParent, groupMeta, selectedGroup]);
  const accounts = useMemo(
    () =>
      summaries
        .filter(
          doc =>
            (!selectedGroupIds ||
              (doc.groupId ? selectedGroupIds.has(doc.groupId) : false)) &&
            (!favorites || doc.favorite) &&
            (!selectedTag || entryTags(doc).includes(selectedTag)) &&
            (!q ||
              [
                doc.title,
                doc.username,
                doc.link,
                doc.groupId ? groupMeta.get(doc.groupId)?.path : '',
                ...entryTags(doc),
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
    [summaries, selectedGroupIds, selectedTag, favorites, q, groupMeta],
  );
  const docsById = useMemo(
    () => new Map(view.docs.map(doc => [doc._id, doc])),
    [view.docs],
  );
  const totpAccountCount = useMemo(
    () => summaries.filter(item => Boolean(item.totp && item.totp.trim())).length,
    [summaries],
  );
  const computeTotpCode = useCallback(
    async (account: VaultDoc) => {
      const original = docsById.get(account._id) || account;
      const plain = await vault.decrypt(original);
      if (!plain.totp) {
        throw new Error('缺少动态验证码密钥');
      }
      return computeTotp(plain.totp, plain.totpConfig);
    },
    [docsById],
  );
  const openAccount = async (summary: VaultDoc) => {
    const original = docsById.get(summary._id);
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
      const original = docsById.get(summary._id);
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
    const isSetup = (setup && !connecting) || Boolean(pairingCode);
    const lockIsGlass = preferences.visualTheme === 'liquid-glass';
    const lockBgPreset = preferences.backgroundPreset ?? 'default';
    const lockShowBackdrop =
      lockIsGlass ||
      (lockBgPreset !== 'default' &&
        (lockBgPreset !== 'custom' || Boolean(preferences.customBackgroundUri)));
    return (
      <KeyboardAvoidingView
        style={s.full}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <SafeAreaView
          style={[s.full, lockShowBackdrop && { backgroundColor: 'transparent' }]}
          onTouchStart={() => native.touch().catch(() => {})}
        >
          {lockShowBackdrop ? (
            <AmbientBackdrop
              isDark={isDark}
              preset={preferences.backgroundPreset}
              customUri={preferences.customBackgroundUri}
              dimOpacity={preferences.backgroundDim}
            />
          ) : null}
          <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
          <ScrollView
            ref={lockScroll}
            style={s.grow}
            contentContainerStyle={s.lockContent}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
          >
            <View style={s.lockHero}>
              <View style={s.brandRow}>
                <Image
                  source={require('./assets/brand-mark.png')}
                  style={s.brand}
                  resizeMode="contain"
                  accessibilityLabel="密码库应用图标"
                />
                <View style={s.securityBadge}>
                  <AppIcon name="shield" size={14} color={C.accent} />
                  <Text style={s.securityBadgeText}>本地零知识加密</Text>
                </View>
              </View>
              <Text style={s.h1}>
                {pairingCode
                  ? '输入配对主密码'
                  : isSetup
                  ? createMode === 'create'
                    ? '创建新密码库'
                    : '接入已有密码库'
                  : '解锁密码库'}
              </Text>
              <Text style={s.subtitle}>
                {pairingCode
                  ? '已识别扫码配对凭据，请输入主密码完成验证'
                  : isSetup
                  ? createMode === 'create'
                    ? '直接在手机新建独立密码库，可选同步到 WebDAV'
                    : '扫码或手动连接电脑端密码库，也可以从加密备份恢复'
                  : '输入开门主密码或使用生物识别快速进入'}
              </Text>
            </View>
            {isSetup ? (
              <>
                {!pairingCode && !hasLocal ? (
                  <View style={s.presetRow}>
                    {[
                      { key: 'connect' as const, label: '连接已有密码库' },
                      { key: 'create' as const, label: '新建独立密码库' },
                    ].map(modeOption => {
                      const activeMode = createMode === modeOption.key;
                      return (
                        <Pressable
                          key={modeOption.key}
                          accessibilityRole="button"
                          accessibilityState={{ selected: activeMode }}
                          onPress={() => {
                            setCreateMode(modeOption.key);
                            setError('');
                          }}
                          style={[
                            s.presetChip,
                            activeMode && s.presetChipActive,
                          ]}
                        >
                          <Text
                            style={[
                              s.presetChipText,
                              activeMode && s.presetChipTextActive,
                            ]}
                          >
                            {modeOption.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
                {!pairingCode && !hasLocal && <Button secondary title="使用自建服务器" disabled={working} onPress={() => setSelfhostOpen(true)} />}
                {selfhostOpen && <SelfhostModal setup close={() => setSelfhostOpen(false)} onSaved={connection => {
                  setConfig(connection); setHasLocal(true); setConnecting(false); setSetup(false); setSelfhostOpen(false);
                }} />}
                {!pairingCode && createMode === 'create' && !hasLocal ? (
                  <View style={s.card}>
                    <SectionHeading title="本机新建密码库" icon="key" />
                    <Field
                      label="设置主密码（至少 8 位）"
                      placeholder="输入新的密码库主密码"
                      value={newMasterPassword}
                      secret
                      onChange={setNewMasterPassword}
                    />
                    <Field
                      label="确认主密码"
                      placeholder="再次输入主密码"
                      value={newMasterConfirm}
                      secret
                      onChange={setNewMasterConfirm}
                    />
                    <View style={s.switchRow}>
                      <Text style={s.body}>同时配置 WebDAV 云同步</Text>
                      <Switch
                        accessibilityLabel="同时配置 WebDAV 云同步"
                        value={createWithWebdav}
                        onValueChange={setCreateWithWebdav}
                      />
                    </View>
                    {createWithWebdav ? (
                      <>
                        <WebdavPresetBar
                          url={config.url}
                          onSelect={preset =>
                            setConfig({
                              ...config,
                              url: preset.url,
                              allowHttp: Boolean(preset.allowHttp),
                            })
                          }
                        />
                        <Field
                          label="WebDAV 目录地址"
                          placeholder="https://nas.example.com/dav/墨匣/"
                          value={config.url}
                          onChange={url => setConfig({ ...config, url })}
                          keyboardType="url"
                        />
                        <Field
                          label="WebDAV 用户名"
                          placeholder="输入服务器用户名"
                          value={config.username}
                          onChange={username =>
                            setConfig({ ...config, username })
                          }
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
                            accessibilityLabel="允许局域网 HTTP"
                            value={config.allowHttp}
                            onValueChange={allowHttp =>
                              setConfig({ ...config, allowHttp })
                            }
                          />
                        </View>
                      </>
                    ) : null}
                    <Button
                      title={
                        working
                          ? '正在创建…'
                          : createWithWebdav
                          ? '创建并启用同步'
                          : '创建本地密码库'
                      }
                      disabled={
                        working ||
                        newMasterPassword.length < 8 ||
                        newMasterPassword !== newMasterConfirm ||
                        (createWithWebdav && !config.url.trim())
                      }
                      onPress={() =>
                        operate(async () => {
                          const master = newMasterPassword;
                          const davConfig = createWithWebdav
                            ? { ...config }
                            : undefined;
                          await vault.createLocalVault(master, davConfig);
                          setNewMasterPassword('');
                          setNewMasterConfirm('');
                          setConfig(davConfig
                            ? { ...davConfig, password: '' }
                            : { url: '', username: '', password: '', allowHttp: false });
                          setHasLocal(true);
                          setSetup(false);
                        })
                      }
                    />
                  </View>
                ) : null}
                {!pairingCode && (createMode === 'connect' || hasLocal) ? <View style={s.card}>
                  <SectionHeading title="扫码配对" icon="folder" />
                  <Text style={s.body}>
                    在 Windows 或 uTools 的同步设置中生成配对码，再用手机扫描。
                  </Text>
                  <Button
                    secondary
                    title="扫描电脑配对码"
                    disabled={working}
                    onPress={async () => {
                      setError('');
                      try {
                        const code = await native.scanPairing();
                        await native.takePendingPairingScan().catch(() => null);
                        // Android may resume the activity before or after delivering the result.
                        acceptPairingCode(code);
                      } catch (e) {
                        const message = e instanceof Error ? e.message : '扫描未完成';
                        setError(message);
                        Alert.alert('扫描未完成', message);
                      }
                    }}
                  />
                  {!pairingCode ? (
                    <Field
                      label="或直接粘贴配对码 (utpm-pair:...)"
                      placeholder="粘贴 utpm-pair: 开头的配对串"
                      value={pairingDraft}
                      onChange={val => {
                        const trimmed = val.trim();
                        if (trimmed.startsWith('utpm-pair:')) {
                          setPairingDraft('');
                          acceptPairingCode(trimmed);
                        } else {
                          setPairingDraft(val);
                          if (trimmed.length > 0) {
                            setError('配对码须以 utpm-pair: 开头');
                          } else {
                            setError('');
                          }
                        }
                      }}
                    />
                  ) : null}
                </View> : null}
                {pairingCode ? (
                  <View style={s.card} onLayout={event => {
                    const y = event.nativeEvent.layout.y;
                    requestAnimationFrame(() => lockScroll.current?.scrollTo({y: Math.max(0, y - 18), animated: true}));
                  }}>
                    <SectionHeading title="验证加密配对码" icon="shield" />
                    <Text style={s.body}>已识别配对码，请输入电脑密码库的主密码继续。</Text>
                    {error ? <Text accessibilityRole="alert" style={s.error}>{error}</Text> : null}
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
                {!pairingCode && !hasLocal && createMode === 'connect' ? (
                  <Button secondary title="从加密备份文件恢复" disabled={working} onPress={() =>
                    report(async () => {
                      const content = await native.importBackupFile();
                      if (content !== null) {
                        setBackupFileText(content);
                        setRestoreOpen(true);
                      }
                    })
                  } />
                ) : null}
                {!pairingCode && (createMode === 'connect' || hasLocal) ? <View style={s.card}>
                  <SectionHeading title="手动配置 WebDAV" icon="server" />
                  <WebdavPresetBar
                    url={config.url}
                    onSelect={preset =>
                      setConfig({
                        ...config,
                        url: preset.url,
                        allowHttp: Boolean(preset.allowHttp),
                      })
                    }
                  />
                  <Field
                    label="WebDAV 目录地址"
                    placeholder="https://example.com/dav/vault/"
                    value={config.url}
                    onChange={url => setConfig({ ...config, url })}
                    keyboardType="url"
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
                </View> : null}
              </>
            ) : (
              <View style={s.card}>
                <Field
                  label="密码库主密码"
                  placeholder="请输入开门主密码"
                  value={password}
                  secret
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    if (!working && password) {
                      operate(() => vault.unlock(password));
                    }
                  }}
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
            {error && !pairingCode ? (
              <View style={s.errorBanner}>
                <AppIcon name="warning" size={18} color={C.danger} />
                <Text accessibilityRole="alert" style={s.error}>
                  {error}
                </Text>
              </View>
            ) : null}
            <Text style={s.footnote}>
              主密码仅在本地派生解密，忘记无法找回。
            </Text>
          </ScrollView>
          {restoreOpen ? <RestoreBackupModal visible initialText={backupFileText} close={() => { setRestoreOpen(false); setBackupFileText(''); }} report={report} /> : null}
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
  const isGlass = preferences.visualTheme === 'liquid-glass';
  const activeBgPreset = preferences.backgroundPreset ?? 'default';
  const hasCustomOrPresetBg =
    activeBgPreset !== 'default' &&
    (activeBgPreset !== 'custom' || Boolean(preferences.customBackgroundUri));
  const showBackdrop = isGlass || hasCustomOrPresetBg;
  const glassOpaque =
    preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const glassCardBg = isDark
    ? glassOpaque
      ? 'rgba(22, 34, 56, 0.94)'
      : 'rgba(22, 34, 56, 0.74)'
    : glassOpaque
    ? 'rgba(255, 255, 255, 0.94)'
    : 'rgba(255, 255, 255, 0.82)';
  const glassCardBorder = isDark
    ? 'rgba(191, 219, 254, 0.22)'
    : 'rgba(255, 255, 255, 0.96)';

  const predictiveTransform = preferences.predictiveBack
    ? {
        opacity: predictiveProgress.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 0.88],
        }),
        transform: [
          {
            scale: predictiveProgress.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0.92],
            }),
          },
          {
            translateX: predictiveProgress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, predictiveEdge === 1 ? -28 : 28],
            }),
          },
        ],
      }
    : undefined;

  return (
    <Animated.View collapsable={false} style={[s.full, predictiveTransform]}>
    <SafeAreaView
      collapsable={false}
      style={[
        s.full,
        tab === 'vault' && s.homeSurface,
        showBackdrop && { backgroundColor: 'transparent' },
      ]}
      onTouchStart={() => native.touch().catch(() => {})}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <View
        ref={mainBackdropRef}
        collapsable={false}
        onLayout={() => {
          const tag = findNodeHandle(mainBackdropRef.current);
          if (tag && tag !== mainBackdropTag) {
            setMainBackdropTag(tag);
          }
        }}
        style={[s.grow, showBackdrop && { backgroundColor: 'transparent' }]}
      >
      {showBackdrop && tab !== 'vault' ? (
        <AmbientBackdrop
          isDark={isDark}
          preset={preferences.backgroundPreset}
          customUri={preferences.customBackgroundUri}
          dimOpacity={preferences.backgroundDim}
        />
      ) : null}
      {tab !== 'vault' ? (
        <>
          <PageHeader
            title={
              tab === 'totp'
                ? '验证码'
                : tab === 'groups'
                ? '分组'
                : tab === 'conflicts'
                ? '同步冲突'
                : '设置'
            }
            subtitle={
              tab === 'totp'
                ? `${totpAccountCount}`
                : tab === 'groups'
                ? `${groups.length}`
                : tab === 'conflicts'
                ? `${view.conflicts.length} 条待处理`
                : undefined
            }
            onLock={() => report(() => vault.lock())}
          />
          {tab !== 'conflicts' && (view.error || view.conflicts.length > 0) ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'查看同步状态，' + syncText}
              style={({ pressed }) => [s.syncBanner, s.syncWarning, pressed && s.dim]}
              onPress={() =>
                setTab(view.conflicts.length ? 'conflicts' : 'settings')
              }
            >
              <View style={s.syncBannerLeft}>
                <AppIcon name="warning" size={16} color={C.warning} />
                <Text style={s.syncText}>{syncText}</Text>
              </View>
              <Text style={s.syncActionText}>查看</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
      {tab === 'vault' ? (
        <VaultHome
          accounts={accounts}
          summaries={summaries}
          groups={groups}
          query={query}
          selectedGroup={selectedGroup}
          selectedTag={selectedTag}
          favoritesOnly={favorites}
          syncText={syncText}
          syncWarning={!!view.error || view.conflicts.length > 0}
          syncing={view.syncing}
          busyFavorite={busyFavorite}
          onQueryChange={setQuery}
          onGroupChange={setSelectedGroup}
          onTagChange={setSelectedTag}
          onFavoritesChange={setFavorites}
          onOpenAccount={account => report(() => openAccount(account))}
          onToggleFavorite={toggleFavorite}
          onAddAccount={addAccount}
          onLock={() => report(() => vault.lock())}
          onSyncDetails={() =>
            setTab(view.conflicts.length ? 'conflicts' : 'settings')
          }
          onRefresh={() => report(() => vault.sync())}
          groupLabel={group => groupMeta.get(group._id)?.path || group.name || '未命名分组'}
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
              const original = docsById.get(account._id) || account;
              const plain = await vault.decrypt(original);
              if (plain.totp) {
                const res = await computeTotp(plain.totp, plain.totpConfig);
                if (res.code) {
                  await native.copy(res.code);
                }
              }
            })
          }
          onOpenHealthCheck={() => setHealthOpen(true)}
        />
      ) : tab === 'totp' ? (
        <TotpScreen
          accounts={summaries}
          bottomPadding={glassLayout.navOnlyPaddingBottom}
          groupLabel={groupId =>
            groupId ? groupMeta.get(groupId)?.path || '' : ''
          }
          computeCode={computeTotpCode}
          onOpenAccount={account => report(() => openAccount(account))}
          onAddAccount={addAccount}
          onImport={() => setTotpImportOpen(true)}
          onError={message => setError(message)}
        />
      ) : tab === 'groups' ? (
        <View style={s.grow}>
          <FlatList
            data={hierarchicalGroups}
            keyExtractor={item => item.doc._id}
            contentContainerStyle={[
              s.list,
              {
                paddingBottom: glassLayout.listPaddingBottom,
                maxWidth: 640,
                width: '100%',
                alignSelf: 'center',
              },
            ]}
            ListEmptyComponent={
              <View style={s.card}>
                <Text style={s.muted}>先创建分组来整理账号。</Text>
              </View>
            }
            renderItem={({ item }) => {
              const count = groupMeta.get(item.doc._id)?.count ?? 0;
              const isCollapsed = !expandedGroups[item.doc._id];
              return (
                <View
                  style={[
                    s.groupRowCompact,
                    isGlass && {
                      backgroundColor: glassCardBg,
                      borderColor: glassCardBorder,
                      borderRadius: 18,
                    },
                    isGlass && s.glassCardShadow,
                    item.depth > 0 && {
                      marginLeft: Math.min(item.depth * 20, 60),
                      borderColor: isGlass ? glassCardBorder : C.favoriteBorder,
                    },
                  ]}
                >
                  {item.hasChildren ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={
                        isCollapsed ? '展开子分组' : '折叠子分组'
                      }
                      accessibilityState={{ expanded: !isCollapsed }}
                      hitSlop={11}
                      onPress={() =>
                        setExpandedGroups(prev => ({
                          ...prev,
                          [item.doc._id]: !prev[item.doc._id],
                        }))
                      }
                      style={({ pressed }) => [
                        {
                          width: 26,
                          height: 26,
                          borderRadius: 8,
                          alignItems: 'center',
                          justifyContent: 'center',
                        },
                        pressed && s.dim,
                      ]}
                    >
                      <View
                        style={{
                          transform: [{ rotate: isCollapsed ? '0deg' : '90deg' }],
                        }}
                      >
                        <AppIcon name="right" size={14} color={C.muted} />
                      </View>
                    </Pressable>
                  ) : null}

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'查看分组 ' + (item.doc.name || '未命名分组')}
                    onLongPress={() => handleGroupLongPress(item.doc)}
                    style={({ pressed }) => [s.groupContent, pressed && s.dim]}
                    onPress={() => {
                      setSelectedGroup(item.doc._id);
                      setTab('vault');
                    }}
                  >
                    <View
                      style={[
                        s.groupIcon,
                        isGlass && {
                          backgroundColor: isDark
                            ? 'rgba(96, 165, 250, 0.16)'
                            : 'rgba(37, 99, 235, 0.09)',
                        },
                      ]}
                    >
                      <AppIcon
                        name="folder"
                        size={19}
                        color={isGlass ? (isDark ? '#93C5FD' : '#2563EB') : C.primary}
                      />
                    </View>
                    <Text numberOfLines={1} style={[s.accountTitle, s.grow]}>
                      {item.doc.name || '未命名分组'}
                    </Text>
                    <View
                      style={[
                        s.groupBadge,
                        isGlass && {
                          backgroundColor: isDark
                            ? 'rgba(255, 255, 255, 0.08)'
                            : 'rgba(15, 23, 42, 0.05)',
                        },
                      ]}
                    >
                      <Text style={s.groupBadgeText}>{count}</Text>
                    </View>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={'编辑分组 ' + (item.doc.name || '未命名分组')}
                    hitSlop={6}
                    style={({ pressed }) => [
                      s.iconButton,
                      {
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        backgroundColor: isGlass
                          ? isDark
                            ? 'rgba(255, 255, 255, 0.06)'
                            : 'rgba(15, 23, 42, 0.04)'
                          : C.soft,
                      },
                      pressed && s.dim,
                    ]}
                    onPress={() => setGroupEditor(item.doc)}
                  >
                    <AppIcon name="edit" size={16} color={C.primary} />
                  </Pressable>
                </View>
              );
            }}
          />
          {/* 可拖动液态玻璃新增分组按钮 */}
          <DraggableGlassFab
            label="新增分组"
            onPress={addGroup}
            isGlass={isGlass}
            isDark={isDark}
            bottomOffset={glassLayout.fabBottom}
            primaryColor={currentTheme.colors.primary}
            onPrimaryColor={currentTheme.colors.onPrimary}
            sourceViewTag={mainBackdropTag}
          />
        </View>
      ) : tab === 'conflicts' ? (
        <FlatList
          data={view.conflicts}
          keyExtractor={conflict => conflict.id}
          contentContainerStyle={[s.content, { paddingBottom: glassLayout.navOnlyPaddingBottom }]}
          ListHeaderComponent={
            view.conflicts.length > 0 ? (
              <View
                style={[
                  s.card,
                  {
                    paddingVertical: 12,
                    paddingHorizontal: 14,
                    backgroundColor: C.warningSurface,
                    borderColor: C.warningBorder,
                    gap: 4,
                  },
                ]}
              >
                <Text style={[s.label, { color: C.warning }]}>
                  共 {view.conflicts.length} 条同步冲突待处理
                </Text>
                <Text style={[s.muted, { color: C.ink }]}>
                  多台设备同时修改了同一条目。对比下方差异后，选择保留其中一个版本，或同时保留两版。
                </Text>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={[s.card, { alignItems: 'center', paddingVertical: 28, gap: 10 }]}>
              <AppIcon name="check" size={28} color={C.accent} />
              <Text style={s.h2}>没有待处理冲突</Text>
              <Text style={[s.muted, { textAlign: 'center' }]}>
                所有设备的修改都已正常合并。
              </Text>
            </View>
          }
          renderItem={({ item: conflict }) => (
            <ConflictCard conflict={conflict} report={report} />
          )}
          ListFooterComponent={
            <Button
              secondary
              icon="left"
              title="返回密码库"
              onPress={() => setTab('vault')}
            />
          }
        />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={[
            s.content,
            { paddingBottom: glassLayout.navOnlyPaddingBottom },
          ]}
        >
          {/* 一级设置分类 1：安全与隐私 */}
          <PrismText
            variant="overline"
            color={prismScheme.onSurfaceVariant}
            style={s.settingSectionHeader}
          >
            安全与隐私
          </PrismText>
          <PrismCard
            padded={false}
            radius={20}
            bordered={!isGlass}
            gap={12}
            style={[
              { padding: 14 },
              isGlass && {
                backgroundColor: glassCardBg,
                borderColor: glassCardBorder,
                borderWidth: 1,
              },
              isGlass && s.glassCardShadow,
            ]}
          >
            <View style={s.switchRow}>
              <Text style={[s.settingRowTitle, s.grow]}>允许截屏与后台预览</Text>
              <Switch
                accessibilityLabel="允许截屏"
                value={allowScreenshots === true}
                disabled={screenshotBusy || allowScreenshots === null}
                onValueChange={next =>
                  report(async () => {
                    feedback.light();
                    setScreenshotBusy(true);
                    try {
                      setAllowScreenshots(
                        await native.setScreenshotAllowed(next),
                      );
                    } finally {
                      setScreenshotBusy(false);
                    }
                  })
                }
              />
            </View>

            <View style={s.settingCardDivider} />
            <View style={{ paddingVertical: 4 }}>
              <Text style={[s.settingRowTitle, { marginBottom: 8 }]}>后台自动锁定</Text>
              <LiquidGlassSegmentedControl
                options={[
                  { value: 0, label: '立即' },
                  { value: 30000, label: '30 秒' },
                  { value: 60000, label: '1 分钟' },
                  { value: 300000, label: '5 分钟' },
                  { value: -1, label: '仅闲置' },
                ]}
                value={bgLockDelayMs}
                onChange={nextMs =>
                  report(async () => {
                    if (typeof native.setBackgroundLockDelay === 'function') {
                      await native.setBackgroundLockDelay(nextMs);
                    }
                    bgLockDelayRef.current = nextMs;
                    setBgLockDelayMs(nextMs);
                  })
                }
                isGlass={isGlass}
                dark={currentTheme.dark}
                opaque={preferences.reduceTransparency || preferences.glassQuality === 'eco'}
                enhanced={preferences.glassQuality === 'enhanced'}
                primaryColor={C.primary}
              />
            </View>

            <View style={s.settingCardDivider} />
            <View style={s.switchRow}>
              <Text style={[s.settingRowTitle, s.grow]}>自动填充后复制验证码</Text>
              <Switch
                accessibilityLabel="自动填充后复制 TOTP 验证码"
                value={autofillCopyTotp}
                onValueChange={next =>
                  report(async () => {
                    feedback.light();
                    if (typeof native.setAutofillCopyTotp === 'function') {
                      await native.setAutofillCopyTotp(next);
                    }
                    setAutofillCopyTotp(next);
                  })
                }
              />
            </View>

            <View style={s.settingCardDivider} />
            <View style={s.actionGrid}>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="key"
                  title="系统自动填充"
                  onPress={() => report(() => native.openAutofillSettings())}
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="shield"
                  disabled={!bio.available && !bio.enabled}
                  title={
                    bio.enabled
                      ? '停用生物识别'
                      : bio.available
                      ? '启用生物识别'
                      : '不支持生物识别'
                  }
                  onPress={() =>
                    report(async () => {
                      feedback.light();
                      if (bio.enabled) {
                        await native.disableBiometric();
                      } else {
                        await native.biometric(true, '');
                      }
                      setBio(JSON.parse(await native.biometricStatus()));
                    })
                  }
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="key"
                  title="密码生成器"
                  onPress={() => {
                    feedback.light();
                    setGeneratorOpen(true);
                  }}
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="shield"
                  title="密码健康检查"
                  onPress={() => {
                    feedback.light();
                    setHealthOpen(true);
                  }}
                />
              </View>
            </View>
          </PrismCard>

          {/* 多端同步中心入口 */}
          <PrismText
            variant="overline"
            color={prismScheme.onSurfaceVariant}
            style={s.settingSectionHeader}
          >
            同步与备份
          </PrismText>
          <View
            style={[
              s.syncSummaryCard,
              isGlass && {
                backgroundColor: glassCardBg,
                borderColor: glassCardBorder,
                borderRadius: 20,
              },
              isGlass && s.glassCardShadow,
            ]}
          >
            <View style={s.syncStateRow}>
              <View style={s.syncStateIcon}>
                <AppIcon
                  name={
                    view.error || view.reconnectRequired || view.epochTakeoverRequired || view.conflicts.length > 0
                      ? 'warning'
                      : 'cloud'
                  }
                  size={20}
                  color={
                    view.error || view.reconnectRequired || view.epochTakeoverRequired || view.conflicts.length > 0
                      ? C.danger
                      : C.accent
                  }
                />
              </View>
              <View style={s.grow}>
                <Text style={s.syncStateTitle}>
                  {view.epochTakeoverRequired
                    ? '云端主密码已变更，等待接管'
                    : view.reconnectRequired
                    ? '需要重新连接'
                    : syncText}
                </Text>
                <Text style={s.syncStateSubtitle}>
                  待上传 {view.pending} · 冲突 {view.conflicts.length}
                </Text>
              </View>
            </View>

            {view.epochTakeoverRequired ? (
              <View style={{ marginVertical: 8, gap: 10 }}>
                <Text style={s.body}>
                  主设备已在原 WebDAV 目录更换主密码与同步代次，输入新主密码即可自动接管。
                </Text>
                <Field
                  label="新的密码库主密码"
                  placeholder="输入更换后的主密码"
                  value={takeoverPassword}
                  secret
                  onChange={setTakeoverPassword}
                />
                <Button
                  title={working ? '正在接管…' : '输入新主密码接管同步'}
                  disabled={working || !takeoverPassword}
                  onPress={() =>
                    report(async () => {
                      const submitted = takeoverPassword;
                      setTakeoverPassword('');
                      await vault.takeoverEpoch(submitted);
                      showToast('已接管新主密码同步代次');
                    })
                  }
                />
              </View>
            ) : null}

            <SyncManagement
              status={view}
              connection={config}
              onOpen={() => feedback.light()}
              onSync={() => {
                feedback.light();
                report(async () => {
                  await vault.coordinator.syncNow();
                  const current = vault.view();
                  if (current.error) throw new Error(current.error);
                  showToast(syncOutcome({...current, conflicts: current.conflicts.length}, view));
                });
              }}
              onChangeServer={() => setChangeServerMode('change')}
              onRelogin={() => setChangeServerMode('relogin')}
              onReconnect={() =>
                Alert.alert(
                  view.reconnectRequired ? '重新连接密码库？' : '重新连接？',
                  view.reconnectRequired
                    ? `手机有 ${view.pending} 次待上传修改。成功连接后本地库会替换为电脑端新代次，请先保留需要的修改。`
                    : '先同步未上传修改，连接成功后将替换本地库。',
                  [
                    { text: '取消' },
                    {
                      text: '继续',
                      onPress: () =>
                        report(async () => {
                          feedback.light();
                          await vault.lock();
                          setSetup(true);
                        }),
                    },
                  ],
                )
              }
              onConflicts={() => setTab('conflicts')}
              onInteract={() => native.touch().catch(() => {})}
            />
          </View>

          {/* 加密备份与恢复 */}
          <PrismCard
            padded={false}
            radius={20}
            bordered={!isGlass}
            gap={12}
            style={[
              { padding: 14 },
              isGlass && {
                backgroundColor: glassCardBg,
                borderColor: glassCardBorder,
                borderWidth: 1,
              },
              isGlass && s.glassCardShadow,
            ]}
          >
            <SectionHeading title="加密备份与恢复" icon="folder" />
            <View style={s.actionGrid}>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="check"
                  title="保存备份文件"
                  onPress={() =>
                    report(async () => {
                      feedback.light();
                      const content = await vault.exportEncryptedBackup();
                      const saved = await native.exportBackupFile(content);
                      if (saved) Alert.alert('加密备份已保存');
                    })
                  }
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="folder"
                  title="从文件恢复"
                  onPress={() =>
                    report(async () => {
                      feedback.light();
                      const content = await native.importBackupFile();
                      if (content !== null) {
                        setBackupFileText(content);
                        setRestoreOpen(true);
                      }
                    })
                  }
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="folder"
                  title="粘贴文本恢复"
                  onPress={() => {
                    feedback.light();
                    setRestoreOpen(true);
                  }}
                />
              </View>
              <View style={s.actionGridCell}>
                <Button
                  secondary
                  icon="copy"
                  title="复制备份文本"
                  onPress={() =>
                    report(async () => {
                      feedback.light();
                      const backupJson = await vault.exportEncryptedBackup();
                      await native.copy(backupJson);
                      Alert.alert(
                        '离线备份已生成',
                        '加密备份已复制，剪贴板将在 30 秒后清理。',
                      );
                    })
                  }
                />
              </View>
            </View>
          </PrismCard>

          <ApplicationUpdate />

          {__DEV__ ? (
            <PrismCard gap={10}>
              <PrismText variant="headline">Prism UI 组件库</PrismText>
              <PrismText variant="footnote" color={prismScheme.onSurfaceVariant}>
                按钮、输入框、开关与分段控件已接入 Prism；点击查看完整组件、四种配色风格与明暗预览。
              </PrismText>
              <Button
                secondary
                title="打开组件预览"
                onPress={() => setPrismShowcaseOpen(true)}
              />
            </PrismCard>
          ) : null}

          {/* 一级设置分类 3：外观与主题 */}
          <PrismText
            variant="overline"
            color={prismScheme.onSurfaceVariant}
            style={s.settingSectionHeader}
          >
            外观与主题
          </PrismText>
          <PrismCard
            padded={false}
            radius={20}
            bordered={!isGlass}
            gap={12}
            style={[
              { padding: 14 },
              isGlass && {
                backgroundColor: glassCardBg,
                borderColor: glassCardBorder,
                borderWidth: 1,
              },
              isGlass && s.glassCardShadow,
            ]}
          >
            {/* 双主题点选预览卡片 */}
            <View style={s.themePreviewRow}>
              {/* Material 3 Expressive 卡片 */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="选择 Material 3 Expressive 风格"
                accessibilityState={{
                  selected: preferences.visualTheme === 'material-expressive',
                }}
                onPress={() => {
                  feedback.light();
                  setVisualTheme('material-expressive');
                }}
                style={({ pressed }) => [
                  s.themePreviewCard,
                  preferences.visualTheme === 'material-expressive' &&
                    s.themePreviewCardActive,
                  pressed && s.dim,
                ]}
              >
                <View style={s.themePreviewHeader}>
                  <Text style={s.themePreviewTitle}>Material 3</Text>
                  <View
                    style={[
                      s.themeRadioCircle,
                      preferences.visualTheme === 'material-expressive' &&
                        s.themeRadioCircleActive,
                    ]}
                  >
                    {preferences.visualTheme === 'material-expressive' ? (
                      <View style={s.themeRadioInner} />
                    ) : null}
                  </View>
                </View>
                <Text style={s.themePreviewDesc}>原生动态色彩</Text>
                {/* 局部示意 */}
                <View
                  style={[
                    s.themePreviewVisual,
                    { backgroundColor: isDark ? '#1D2B40' : '#D8E2F0' },
                  ]}
                >
                  <View
                    style={[
                      s.themePreviewBar,
                      {
                        backgroundColor: isDark ? '#A6C8FF' : '#193450',
                        width: '65%',
                      },
                    ]}
                  />
                  <View
                    style={[
                      s.themePreviewBar,
                      {
                        backgroundColor: isDark ? '#34445B' : '#B0C4DE',
                        width: '45%',
                      },
                    ]}
                  />
                </View>
              </Pressable>

              {/* Liquid Glass 卡片 */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="选择 Liquid Glass 风格"
                accessibilityState={{
                  selected: preferences.visualTheme === 'liquid-glass',
                }}
                onPress={() => {
                  feedback.light();
                  setVisualTheme('liquid-glass');
                }}
                style={({ pressed }) => [
                  s.themePreviewCard,
                  preferences.visualTheme === 'liquid-glass' &&
                    s.themePreviewCardActive,
                  pressed && s.dim,
                ]}
              >
                <View style={s.themePreviewHeader}>
                  <Text style={s.themePreviewTitle}>Liquid Glass</Text>
                  <View
                    style={[
                      s.themeRadioCircle,
                      preferences.visualTheme === 'liquid-glass' &&
                        s.themeRadioCircleActive,
                    ]}
                  >
                    {preferences.visualTheme === 'liquid-glass' ? (
                      <View style={s.themeRadioInner} />
                    ) : null}
                  </View>
                </View>
                <Text style={s.themePreviewDesc}>通透悬浮光影</Text>
                {/* 局部示意 */}
                <View
                  style={[
                    s.themePreviewVisual,
                    {
                      backgroundColor: isDark
                        ? 'rgba(25, 42, 65, 0.60)'
                        : 'rgba(231, 241, 255, 0.65)',
                      borderWidth: 1,
                      borderColor: isDark
                        ? 'rgba(192, 220, 255, 0.3)'
                        : 'rgba(255, 255, 255, 0.9)',
                    },
                  ]}
                >
                  <View
                    style={[
                      s.themePreviewBar,
                      {
                        backgroundColor: isDark ? '#9BBFFF' : '#17345B',
                        width: '65%',
                      },
                    ]}
                  />
                  <View
                    style={[
                      s.themePreviewBar,
                      {
                        backgroundColor: isDark
                          ? 'rgba(184, 199, 220, 0.4)'
                          : 'rgba(20, 40, 68, 0.25)',
                        width: '40%',
                      },
                    ]}
                  />
                </View>
              </Pressable>
            </View>

            <View style={s.settingCardDivider} />

            {/* 颜色模式 */}
            <View style={s.field}>
              <Text style={s.settingRowTitle}>颜色模式</Text>
              <LiquidGlassSegmentedControl
                options={[
                  { value: 'system', label: '跟随系统' },
                  { value: 'light', label: '浅色模式' },
                  { value: 'dark', label: '深色模式' },
                ]}
                value={preferences.colorMode}
                onChange={nextMode => setColorMode(nextMode)}
                isGlass={isGlass}
                dark={currentTheme.dark}
                opaque={preferences.reduceTransparency || preferences.glassQuality === 'eco'}
                enhanced={preferences.glassQuality === 'enhanced'}
                primaryColor={C.primary}
              />
            </View>

            {/* Material 主题专属选项 */}
            {preferences.visualTheme === 'material-expressive' ? (
              <>
                <View style={s.settingCardDivider} />
                <View style={s.switchRow}>
                  <View style={s.grow}>
                    <Text style={s.settingRowTitle}>跟随壁纸动态配色</Text>
                    {!dynamicColorsSupported ? (
                      <Text style={s.settingRowDesc}>需 Android 12+</Text>
                    ) : null}
                  </View>
                  <Switch
                    accessibilityLabel="跟随壁纸动态配色"
                    value={preferences.dynamicColor}
                    disabled={!dynamicColorsSupported}
                    onValueChange={next => {
                      feedback.light();
                      setDynamicColor(next);
                    }}
                  />
                </View>
              </>
            ) : null}

            {/* Liquid Glass 主题专属选项 */}
            {preferences.visualTheme === 'liquid-glass' ? (
              <>
                <View style={s.settingCardDivider} />
                <View style={s.field}>
                  <Text style={s.settingRowTitle}>玻璃效果级别</Text>
                  <LiquidGlassSegmentedControl
                    options={[
                      { value: 'eco', label: '省电', accessibilityLabel: '玻璃效果级别 省电' },
                      { value: 'balanced', label: '标准', accessibilityLabel: '玻璃效果级别 标准' },
                      { value: 'enhanced', label: '增强', accessibilityLabel: '玻璃效果级别 增强' },
                    ]}
                    value={preferences.glassQuality}
                    onChange={nextQuality => setGlassQuality(nextQuality)}
                    isGlass={isGlass}
                    dark={currentTheme.dark}
                    opaque={preferences.reduceTransparency}
                    enhanced={preferences.glassQuality === 'enhanced'}
                    primaryColor={C.primary}
                  />
                </View>

                <View style={s.settingCardDivider} />
                <View style={s.switchRow}>
                  <Text style={[s.settingRowTitle, s.grow]}>减少透明效果</Text>
                  <Switch
                    accessibilityLabel="减少透明效果"
                    value={preferences.reduceTransparency}
                    onValueChange={next => {
                      feedback.light();
                      setReduceTransparency(next);
                    }}
                  />
                </View>

                <View style={s.settingCardDivider} />
                <GlassParamControl />
              </>
            ) : null}

            {/* 背景与壁纸 */}
            <View style={s.settingCardDivider} />
            <View style={s.field}>
              <Text style={s.settingRowTitle}>背景与壁纸</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 10, paddingVertical: 4 }}
              >
                {BACKGROUND_PRESETS.map(item => {
                  const selected = activeBgPreset === item.id;
                  const base = isDark ? item.darkBase : item.lightBase;
                  const [orb1, orb2] = isDark ? item.darkOrbs : item.lightOrbs;
                  const displayLabel =
                    item.id === 'default' && !isGlass ? '默认纯色' : item.label;
                  return (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={`选择背景 ${displayLabel}`}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        feedback.light();
                        setBackgroundPreset(item.id);
                      }}
                      style={({ pressed }) => [
                        {
                          width: 78,
                          alignItems: 'center',
                          gap: 6,
                        },
                        pressed && s.dim,
                      ]}
                    >
                      <View
                        style={{
                          width: 74,
                          height: 54,
                          borderRadius: 14,
                          backgroundColor: base,
                          overflow: 'hidden',
                          borderWidth: selected ? 2 : 1,
                          borderColor: selected ? C.primary : C.line,
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                      >
                        {item.id !== 'default' || isGlass ? (
                          <>
                            <View
                              style={{
                                position: 'absolute',
                                width: 46,
                                height: 46,
                                borderRadius: 23,
                                top: -12,
                                right: -10,
                                backgroundColor: orb1,
                              }}
                            />
                            <View
                              style={{
                                position: 'absolute',
                                width: 40,
                                height: 40,
                                borderRadius: 20,
                                bottom: -12,
                                left: -10,
                                backgroundColor: orb2,
                              }}
                            />
                          </>
                        ) : null}
                        {selected ? (
                          <View
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 11,
                              backgroundColor: C.primary,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <AppIcon name="check" size={13} color={C.onPrimary} />
                          </View>
                        ) : null}
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 12,
                          fontWeight: selected ? '700' : '500',
                          color: selected ? C.primary : C.muted,
                        }}
                      >
                        {displayLabel}
                      </Text>
                    </Pressable>
                  );
                })}

                {/* 自定义图片卡片 */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="选择自定义背景图片"
                  accessibilityState={{ selected: activeBgPreset === 'custom' }}
                  onPress={() => {
                    feedback.light();
                    if (typeof native.pickBackgroundImage !== 'function') {
                      showToast('当前版本暂不支持选择图片');
                      return;
                    }
                    native
                      .pickBackgroundImage()
                      .then(uri => {
                        if (uri) {
                          setCustomBackground(uri);
                          showToast('已更换自定义背景');
                        }
                      })
                      .catch(err => {
                        showToast(
                          err instanceof Error ? err.message : '选择图片失败',
                        );
                      });
                  }}
                  style={({ pressed }) => [
                    {
                      width: 78,
                      alignItems: 'center',
                      gap: 6,
                    },
                    pressed && s.dim,
                  ]}
                >
                  <View
                    style={{
                      width: 74,
                      height: 54,
                      borderRadius: 14,
                      backgroundColor: C.soft,
                      overflow: 'hidden',
                      borderWidth: activeBgPreset === 'custom' ? 2 : 1,
                      borderColor:
                        activeBgPreset === 'custom' ? C.primary : C.line,
                      borderStyle:
                        activeBgPreset === 'custom' && preferences.customBackgroundUri
                          ? 'solid'
                          : 'dashed',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    {preferences.customBackgroundUri ? (
                      <Image
                        source={{ uri: preferences.customBackgroundUri }}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="cover"
                      />
                    ) : (
                      <AppIcon name="plus" size={20} color={C.primary} />
                    )}
                    {activeBgPreset === 'custom' ? (
                      <View
                        style={{
                          position: 'absolute',
                          width: 22,
                          height: 22,
                          borderRadius: 11,
                          backgroundColor: C.primary,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <AppIcon name="check" size={13} color={C.onPrimary} />
                      </View>
                    ) : null}
                  </View>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 12,
                      fontWeight: activeBgPreset === 'custom' ? '700' : '500',
                      color: activeBgPreset === 'custom' ? C.primary : C.muted,
                    }}
                  >
                    自定义图片
                  </Text>
                </Pressable>
              </ScrollView>

              {preferences.customBackgroundUri ? (
                <View style={{ gap: 10, marginTop: 8 }}>
                  <View style={[s.row, { gap: 10 }]}>
                    <View style={s.grow}>
                      <Button
                        secondary
                        title="更换图片"
                        onPress={() => {
                          native
                            .pickBackgroundImage?.()
                            .then(uri => {
                              if (uri) {
                                setCustomBackground(uri);
                                showToast('已更换自定义背景');
                              }
                            })
                            .catch(() => showToast('选择图片失败'));
                        }}
                      />
                    </View>
                    <View style={s.grow}>
                      <Button
                        secondary
                        title="清除自定义"
                        onPress={() => {
                          feedback.light();
                          setCustomBackground(undefined);
                          native.clearBackgroundImage?.().catch(() => {});
                        }}
                      />
                    </View>
                  </View>
                  {activeBgPreset === 'custom' ? (
                    <View style={{ gap: 6 }}>
                      <Text style={s.settingRowDesc}>背景遮罩浓度</Text>
                      <LiquidGlassSegmentedControl
                        options={[
                          { value: 'light', label: '轻柔' },
                          { value: 'medium', label: '适中' },
                          { value: 'deep', label: '深邃' },
                        ]}
                        value={
                          (preferences.backgroundDim ?? 0.25) <= 0.2
                            ? 'light'
                            : (preferences.backgroundDim ?? 0.25) >= 0.42
                            ? 'deep'
                            : 'medium'
                        }
                        onChange={level => {
                          setBackgroundDim(
                            level === 'light' ? 0.15 : level === 'deep' ? 0.5 : 0.3,
                          );
                        }}
                        isGlass={isGlass}
                        dark={currentTheme.dark}
                        opaque={preferences.reduceTransparency || preferences.glassQuality === 'eco'}
                        enhanced={preferences.glassQuality === 'enhanced'}
                        primaryColor={C.primary}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* 通用设置项 */}
            <View style={s.settingCardDivider} />
            <View style={s.switchRow}>
              <Text style={[s.settingRowTitle, s.grow]}>减少动画效果</Text>
              <Switch
                accessibilityLabel="减少动画效果"
                value={preferences.reduceMotion}
                onValueChange={next => {
                  feedback.light();
                  setReduceMotion(next);
                }}
              />
            </View>

            <View style={s.settingCardDivider} />
            <View style={s.switchRow}>
              <View style={s.grow}>
                <Text style={s.settingRowTitle}>预测性返回手势</Text>
                <Text style={s.settingRowDesc}>
                  侧滑返回时实时预览上一级或系统桌面动画
                </Text>
              </View>
              <Switch
                accessibilityLabel="预测性返回手势"
                value={preferences.predictiveBack}
                onValueChange={next => {
                  feedback.light();
                  setPredictiveBack(next);
                }}
              />
            </View>

            <View style={s.settingCardDivider} />
            <View style={s.switchRow}>
              <Text style={[s.settingRowTitle, s.grow]}>触觉反馈</Text>
              <Switch
                accessibilityLabel="触觉反馈"
                value={hapticsEnabled}
                onValueChange={next => {
                  feedback.setEnabled(next);
                  setHapticsEnabled(next);
                  if (next) feedback.light();
                }}
              />
            </View>

            <View style={s.settingCardDivider} />
            <Button
              secondary
              title="重置外观设置"
              onPress={() => {
                feedback.warning();
                Alert.alert(
                  '重置外观设置？',
                  '将恢复为默认配色与标准效果，不会影响密码库数据或同步配置。',
                  [
                    { text: '取消' },
                    {
                      text: '重置',
                      onPress: () => {
                        resetPreferences();
                        native.clearBackgroundImage?.().catch(() => {});
                        Alert.alert('已恢复默认外观设置');
                      },
                    },
                  ],
                );
              }}
            />
          </PrismCard>

          {/* 精简版关于信息 */}
          <View style={{ alignItems: 'center', marginTop: 8, gap: 2 }}>
            <Text style={[s.footnote, { marginTop: 0, fontWeight: '600' }]}>
              墨匣 v{mobilePkg.version}
            </Text>
            <Text style={[s.footnote, { marginTop: 0 }]}>
              AES-256-GCM 本地零知识加密 · WebDAV 多端同步
            </Text>
          </View>
        </ScrollView>
      )}
      </View>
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
      {totpImportOpen ? (
        <TotpImportModal
          visible={totpImportOpen}
          docs={view.docs}
          summaries={summaries}
          groups={groups}
          defaultGroupId={selectedGroup || groups[0]?._id}
          close={() => setTotpImportOpen(false)}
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
      {changeServerMode ? (
        <ChangeServerModal
          connection={config}
          relogin={changeServerMode === 'relogin'}
          close={() => setChangeServerMode(null)}
          onSaved={connection => {
            setConfig(connection);
            setChangeServerMode(null);
            Alert.alert('已更新同步连接', connection.url);
          }}
        />
      ) : null}
      {restoreOpen ? (
        <RestoreBackupModal
          visible={restoreOpen}
          initialText={backupFileText}
          close={() => { setRestoreOpen(false); setBackupFileText(''); }}
          report={report}
        />
      ) : null}
      {prismShowcaseOpen ? (
        <Modal
          visible
          animationType="slide"
          onRequestClose={() => setPrismShowcaseOpen(false)}
        >
          <SafeAreaView style={s.full}>
            <PageHeader
              title="Prism UI 组件库"
              onBack={() => setPrismShowcaseOpen(false)}
            />
            <PrismShowcase />
          </SafeAreaView>
        </Modal>
      ) : null}
    </SafeAreaView>
    </Animated.View>
  );
}
