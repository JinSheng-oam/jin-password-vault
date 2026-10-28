import React from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, AppState, BackHandler, DeviceEventEmitter, FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { core, native, vault } from "./vault";
import { useAutoBiometricUnlock } from "./useAutoBiometricUnlock";
import { VaultHome, VaultTabs } from "./VaultHome";
import { colors as C } from "./ui/theme";
import { AppIcon } from "./ui/icons";
import { Button, Field, SectionHeading } from "./ui/controls";
import { PageHeader } from "./ui/ScreenLayout";
import { HealthCheckModal } from "./HealthCheckModal";
import type { Connection, VaultView } from "./vault";
import type { VaultDoc } from "../public-types";
import { Tab, Report, pathOf } from './vaultPresentation'
import { s } from './ui/appStyles'
import { ConflictCard } from './screens/ConflictCard'
import { AccountEditor } from './screens/AccountEditor'
import { GroupEditor } from './screens/GroupEditor'
import { PasswordGenerator } from './screens/PasswordGenerator'
import { RestoreBackupModal } from './screens/RestoreBackupModal'
import { SyncManagement } from './screens/SyncManagement'

export function Main() {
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
  const [backupFileText, setBackupFileText] = useState('');
  useEffect(() => {
    if (view.unlocked && backupFileText) setRestoreOpen(true);
  }, [view.unlocked, backupFileText]);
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
    const network = DeviceEventEmitter.addListener('VaultNetworkAvailable', () => vault.wake());
    return () => {
      unsubscribe();
      locked.remove();
      state.remove();
      network.remove();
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
      if (!view.unlocked) {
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
      if (selectedGroup) {
        setSelectedGroup('');
        return true;
      }
      return false;
    });
    return () => back.remove();
  }, [
    view.unlocked,
    pairingCode,
    setup,
    hasLocal,
    tab,
    query,
    favorites,
    selectedGroup,
  ]);
  const groupMeta = useMemo(() => {
    const map = new Map<string, { path: string; count: number }>();
    const counts = new Map<string, number>();
    for (const doc of view.docs) {
      if (doc._id.startsWith('account/') && doc.groupId) {
        counts.set(doc.groupId, (counts.get(doc.groupId) || 0) + 1);
      }
    }
    for (const doc of view.docs) {
      if (doc._id.startsWith('group/')) {
        map.set(doc._id, {
          path: pathOf(doc, view.docs),
          count: counts.get(doc._id) || 0,
        });
      }
    }
    return map;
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
                doc.groupId ? groupMeta.get(doc.groupId)?.path : '',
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
    [summaries, selectedGroup, favorites, q, groupMeta],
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
              </View>
              <Text style={s.h1}>{isSetup ? '连接 WebDAV' : '解锁密码库'}</Text>
            </View>
            {isSetup ? (
              <>
                <View style={s.card}>
                  <SectionHeading title="扫码配对" icon="folder" />
                  <Text style={s.body}>
                    扫描 uTools 手机同步页的配对码，或在下方填写已有密码库的 WebDAV 目录。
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
                : undefined
            }
            onLock={() => report(() => vault.lock())}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={'查看同步状态，' + syncText}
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
          groupLabel={group => groupMeta.get(group._id)?.path || pathOf(group, view.docs)}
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
                        {groupMeta.get(item._id)?.path || pathOf(item, view.docs)}
                      </Text>
                    ) : null}
                    <Text style={s.groupCaption}>
                      {groupMeta.get(item._id)?.count ?? 0} 个账号
                    </Text>
                  </View>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'编辑分组 ' + (item.name || '未命名分组')}
                  hitSlop={5}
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
        <FlatList
          data={view.conflicts}
          keyExtractor={conflict => conflict.id + core.stable(conflict.entries)}
          contentContainerStyle={s.content}
          ListEmptyComponent={
            <View style={s.card}>
              <Text style={s.body}>没有待处理冲突。</Text>
            </View>
          }
          renderItem={({ item: conflict }) => (
            <ConflictCard conflict={conflict} report={report} />
          )}
          ListFooterComponent={
            <Button
              secondary
              title="返回密码库"
              onPress={() => setTab('vault')}
            />
          }
        />
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.card}>
            <SectionHeading title="同步" icon="cloud" />
            <SyncManagement />
            <Text style={s.body}>
              待上传 {view.pending} · 冲突 {view.conflicts.length}
            </Text>
            <Text style={s.muted}>
              {view.lastSuccess
                ? '最近成功：' + new Date(view.lastSuccess).toLocaleString()
                : '尚未同步'}
            </Text>
            {view.error ? <Text style={s.error}>{view.error}</Text> : null}
            {view.action ? <Text style={s.muted}>{view.action}{view.retryAt ? ' · ' + new Date(view.retryAt).toLocaleTimeString() : ''}</Text> : null}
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
              在系统中选择本应用作为自动填充服务。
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
              进入后台或闲置 5 分钟后锁定。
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
            <SectionHeading title="加密备份" icon="folder" />
            <Text style={s.body}>
              备份使用当前主密码加密。
            </Text>
            <Button
              secondary
              title="保存加密备份文件"
              onPress={() => report(async () => {
                const content = await vault.exportEncryptedBackup();
                const saved = await native.exportBackupFile(content);
                if (saved) Alert.alert('加密备份已保存');
              })}
            />
            <Button
              secondary
              title="复制加密备份（备用）"
              onPress={() =>
                report(async () => {
                  const backupJson = await vault.exportEncryptedBackup();
                  await native.copy(backupJson);
                  Alert.alert(
                    '离线备份已生成',
                    '加密备份已复制，剪贴板将在 30 秒后清理。',
                  );
                })
              }
            />
            <Button
              secondary
              title="选择加密备份文件恢复"
              onPress={() => report(async () => {
                const content = await native.importBackupFile();
                if (content !== null) { setBackupFileText(content); Alert.alert('备份文件已选择', '解锁后可输入备份密码并验证恢复。'); }
              })}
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
          initialText={backupFileText}
          close={() => { setRestoreOpen(false); setBackupFileText(''); }}
          report={report}
        />
      ) : null}
    </SafeAreaView>
  );
}
