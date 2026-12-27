import { peerPullStatus, SYNC_CONFIRM_COPY } from '../../../public/save-status';
import React, {useMemo, useState} from 'react';
import {Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, ToastAndroid, View} from 'react-native';
import {SafeAreaProvider, SafeAreaView} from 'react-native-safe-area-context';
import {vault} from '../vault';
import {Button, Field, SectionHeading} from '../ui/controls';
import {AppIcon} from '../ui/icons';
import {PageHeader} from '../ui/ScreenLayout';
import { useAppStyles } from '../ui/appStyles';
import {useTheme, type SemanticColors} from '../ui/theme';
import type {Connection, VaultView} from '../vault';

type Props = {
  status: VaultView;
  connection: Connection;
  onOpen: () => void;
  onSync: () => void;
  onReconnect: () => void;
  onChangeServer: () => void;
  onRelogin: () => void;
  onConflicts: () => void;
  onInteract: () => void;
};

type Management = {
  protocol: number;
  revision: number;
  accounts: number;
  tombstones: number;
  bytes: number;
  snapshots: {id: string; createdAt: number; accounts: number; reason: string}[];
  recovery: {id: string; sourceId: string; title?: string; type: string; deletedAt: number}[];
  devices: {
    _id: string;
    name: string;
    platform: string;
    deviceSuffix: string;
    lastSeen: number;
    lastSyncedAt: number;
    retired: boolean;
    current: boolean;
    status: 'current' | 'recent' | 'inactive' | 'retired';
    conflicted: boolean;
    versions: number;
  }[];
};

type Preview = {
  id: string;
  revision: number;
  offset: number;
  total: number;
  items: {id: string; title: string; type: string}[];
};

export function SyncManagement({
  status,
  connection,
  onOpen,
  onSync,
  onReconnect,
  onChangeServer,
  onRelogin,
  onConflicts,
  onInteract,
}: Props) {
  const s = useAppStyles();
  const {currentTheme} = useTheme();
  const c = currentTheme.colors;
  const styles = useMemo(() => createStyles(c), [c]);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Management | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [showDiagnostics, setShowDiagnostics] = useState(
    Boolean(status.error || status.warning),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '同步维护失败');
    } finally {
      setBusy(false);
    }
  };

  const refresh = async () => {
    setData(await vault.manage({action: 'status'}));
  };

  const previewPage = (id: string, offset = 0) =>
    run(async () => {
      const result = await vault.manage({action: 'preview', snapshotId: id, offset});
      setPreview({...result, id});
      setData(current => (current ? {...current, revision: result.revision} : current));
      setSelected([]);
    });

  const close = () => {
    if (busy) {
      if (Platform.OS === 'android') {
        ToastAndroid.show('正在处理中，请稍候…', ToastAndroid.SHORT);
      }
      return;
    }
    setOpen(false);
    setData(null);
    setPreview(null);
    setSelected([]);
    setNames({});
    setError('');
  };

  const closePreview = () => {
    if (busy) {
      if (Platform.OS === 'android') {
        ToastAndroid.show('正在处理中，请稍候…', ToastAndroid.SHORT);
      }
      return;
    }
    setPreview(null);
    setSelected([]);
  };

  const change = (params: Parameters<typeof vault.manage>[0], title: string, message: string, confirmText = '确认') => {
    Alert.alert(title, message, [
      {text: '取消', style: 'cancel'},
      {
        text: confirmText,
        onPress: () =>
          run(async () => {
            await vault.manage({...params, revision: data?.revision, confirmed: true});
            setPreview(null);
            setSelected([]);
            await refresh();
          }),
      },
    ]);
  };

  const toggleSelectAllCurrentPage = () => {
    if (!preview?.items.length) return;
    const pageIds = preview.items.map(item => item.id);
    const allSelected = pageIds.every(id => selected.includes(id));
    if (allSelected) {
      setSelected(selected.filter(id => !pageIds.includes(id)));
    } else {
      setSelected(Array.from(new Set([...selected, ...pageIds])));
    }
  };

  return (
    <>
      <Button
        secondary
        title="打开多端同步中心"
        onPress={() => {
          onOpen();
          setOpen(true);
          run(refresh);
        }}
      />

      <Modal
        visible={open}
        onRequestClose={close}
        animationType={currentTheme.motion.springEnabled ? 'slide' : 'none'}
      >
        <SafeAreaProvider>
          <KeyboardAvoidingView
            style={{flex: 1, backgroundColor: c.background}}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <SafeAreaView style={{flex: 1, backgroundColor: c.background}} onTouchStart={onInteract}>
              <PageHeader title="多端同步中心" onBack={close} />
        <ScrollView
          contentContainerStyle={[s.content, styles.container]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >

          <View style={[s.card, styles.centerCard]}>
            <SectionHeading title="当前同步状态" icon="cloud" />
            <Text style={styles.statusTitle}>
              {status.syncing
                ? '正在同步…'
                : status.error
                ? '同步失败'
                : status.reconnectRequired
                ? '需要重新连接'
                : status.conflicts.length
                ? `${status.conflicts.length} 条冲突待处理`
                : status.pending
                ? `${status.pending} 次修改待上传`
                : status.lastSuccess
                ? '所有修改已同步'
                : '尚未同步'}
            </Text>
            <Text style={s.body}>
              待上传 {status.pending} · 冲突 {status.conflicts.length}
            </Text>
            <Text style={s.muted}>
              {status.lastSuccess
                ? '最近成功：' + new Date(status.lastSuccess).toLocaleString()
                : '尚无成功同步记录'}
            </Text>
            {status.lastRemoteDevice ? (
              <Text style={s.muted}>
                最近其他设备：{status.lastRemoteDevice.platform ? status.lastRemoteDevice.platform + ' · ' : ''}{status.lastRemoteDevice.name} · {new Date(status.lastRemoteDevice.lastSyncedAt || status.lastRemoteDevice.lastSeen).toLocaleString()}{' · ' + peerPullStatus(status.lastRemoteDevice)}
              </Text>
            ) : null}
            <Button
              secondary
              title={showDiagnostics ? '收起连接诊断详情' : '查看连接诊断详情'}
              onPress={() => setShowDiagnostics(prev => !prev)}
            />
            {showDiagnostics ? (
              <Text style={s.muted}>
                同步协议 {status.protocol || '—'} ·{' '}
                {status.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}
              </Text>
            ) : null}
            {status.action ? (
              <Text style={s.muted}>
                {status.action}
                {status.retryAt
                  ? ' · ' + new Date(status.retryAt).toLocaleTimeString()
                  : ''}
              </Text>
            ) : null}
            {status.error ? (
              <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={s.error}>
                {status.error}
              </Text>
            ) : null}
            {status.reconnectRequired ? (
              <View style={styles.warningBox}>
                <Text style={styles.warningText}>
                  电脑端同步代次已变化。重新连接后本地库会切换到新代次，请先处理待上传修改。
                </Text>
              </View>
            ) : null}
            {status.warning ? (
              <View style={styles.warningBox}>
                <Text style={styles.warningText}>{status.warning}</Text>
              </View>
            ) : null}
            <Button
              disabled={status.syncing}
              title={status.syncing ? '正在同步…' : '立即同步 / 重试'}
              onPress={onSync}
            />
            <Text style={s.muted}>本机模式：{status.syncMode === 'paused' ? '已暂停' : status.syncMode === 'pull-only' ? '只拉取' : '双向同步'}</Text>
            <View style={styles.modeRow}>
              <View style={styles.modeCell}>
                <Button secondary={status.syncMode !== 'bidirectional'} selected={status.syncMode === 'bidirectional'} disabled={status.syncing || busy} title="双向" onPress={() => run(async () => { await vault.setSyncMode('bidirectional'); })} />
              </View>
              <View style={styles.modeCell}>
                <Button secondary={status.syncMode !== 'pull-only'} selected={status.syncMode === 'pull-only'} disabled={status.syncing || busy} title="只拉取" onPress={() => run(async () => { await vault.setSyncMode('pull-only'); })} />
              </View>
              <View style={styles.modeCell}>
                <Button secondary={status.syncMode !== 'paused'} selected={status.syncMode === 'paused'} disabled={status.syncing || busy} title={status.syncMode === 'paused' ? '恢复' : '暂停'} onPress={() => run(async () => { await vault.setSyncMode(status.syncMode === 'paused' ? 'bidirectional' : 'paused'); })} />
              </View>
            </View>
            {status.conflicts.length > 0 ? (
              <Button
                danger
                icon="warning"
                title={`处理冲突 (${status.conflicts.length})`}
                disabled={busy}
                onPress={() => {
                  close();
                  onConflicts();
                }}
              />
            ) : null}
          </View>

          <View style={[s.card, styles.centerCard]}>
            <SectionHeading title="远端连接" icon="server" />
            <View style={styles.connectionRow}>
              <Text style={styles.connectionLabel}>服务器地址</Text>
              <Text numberOfLines={2} style={styles.connectionValue}>
                {connection.url || '尚未绑定远端地址'}
              </Text>
            </View>
            <View style={styles.connectionRow}>
              <Text style={styles.connectionLabel}>账户用户名</Text>
              <Text numberOfLines={1} style={styles.connectionValue}>
                {connection.username || '未配置'}
              </Text>
            </View>
            <Button
              secondary
              icon="server"
              disabled={status.syncing || busy}
              title="更换同步服务"
              onPress={() => {
                close();
                onChangeServer();
              }}
            />
            {connection.provider === 'selfhost' && <Button
              secondary
              disabled={status.syncing || busy}
              title="重新登录自建服务器"
              onPress={() => {
                close();
                onRelogin();
              }}
            />}
            {connection.provider !== 'selfhost' && <Button
              secondary
              icon="cloud"
              title={
                status.reconnectRequired
                  ? '连接电脑端的新同步代次'
                  : '连接不同密码库或代次'
              }
              onPress={onReconnect}
            />}
          </View>

          <View style={styles.sectionWrap}>
            <SectionHeading title="协议与数据维护" icon="cloud" />
            {error ? (
              <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
            <Button
              secondary
              title="刷新维护状态"
              disabled={busy}
              onPress={() => run(refresh)}
            />
          </View>

          {data ? (
            <>
              {/* 指标卡片 2x2 网格 */}
              <View style={styles.statsGrid}>
                <View style={styles.statCard}>
                  <Text style={styles.statLabel}>协议版本</Text>
                  <Text style={styles.statValue}>协议 {data.protocol}</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statLabel}>登录条目</Text>
                  <Text style={styles.statValue}>{data.accounts} 条</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statLabel}>删除标记</Text>
                  <Text style={styles.statValue}>{data.tombstones} 个</Text>
                </View>
                <View style={[styles.statCard, data.bytes > 4 * 1024 * 1024 ? styles.statCardWarning : null]}>
                  <Text style={styles.statLabel}>状态体积</Text>
                  <Text style={[styles.statValue, data.bytes > 4 * 1024 * 1024 ? styles.statValueWarning : null]}>
                    约 {(data.bytes / 1024).toFixed(0)} KiB
                  </Text>
                </View>
              </View>

              {data.bytes > 4 * 1024 * 1024 ? (
                <View style={styles.warningBox}>
                  <Text style={styles.warningText}>
                    状态文件正在增大。请先导出加密备份，再到电脑维护同步代次，避免直接清除标记。
                  </Text>
                </View>
              ) : null}

              {/* 本机恢复快照 */}
              <View style={styles.sectionWrap}>
                <SectionHeading title="本机恢复快照" icon="cloud" />

                {!data.snapshots.length ? (
                  <View style={styles.emptyCard}>
                    <Text style={s.muted}>暂无可用快照</Text>
                  </View>
                ) : (
                  data.snapshots.map(row => (
                    <View key={row.id} style={[s.card, styles.snapshotCard]}>
                      <View style={styles.snapshotInfo}>
                        <Text style={styles.snapshotDate}>{new Date(row.createdAt).toLocaleString()}</Text>
                        <Text style={styles.snapshotReason}>
                          {row.accounts} 条记录 · {row.reason}
                        </Text>
                      </View>
                      <Button secondary title="预览恢复" disabled={busy} onPress={() => previewPage(row.id)} />
                    </View>
                  ))
                )}

                {preview ? (
                  <Modal
                    visible
                    onRequestClose={closePreview}
                    animationType={currentTheme.motion.springEnabled ? 'slide' : 'none'}
                  >
                    <SafeAreaProvider>
                      <SafeAreaView style={{flex: 1, backgroundColor: c.background}} onTouchStart={onInteract}>
                        <PageHeader
                          title="预览恢复快照"
                          subtitle={`${(preview.offset || 0) + 1}–${(preview.offset || 0) + preview.items.length} / ${preview.total}`}
                          onBack={closePreview}
                        />
                        <View style={styles.previewModalBody}>
                          <View style={styles.previewNavRow}>
                            <Button
                              secondary
                              title="上一页"
                              disabled={busy || preview.offset === 0}
                              onPress={() => previewPage(preview.id, preview.offset - 1000)}
                            />
                            <Button
                              secondary
                              title="下一页"
                              disabled={busy || preview.offset + preview.items.length >= preview.total}
                              onPress={() => previewPage(preview.id, preview.offset + 1000)}
                            />
                            <Button
                              secondary
                              title={
                                preview.items.length > 0 && preview.items.every(item => selected.includes(item.id))
                                  ? '取消全选'
                                  : '全选本页'
                              }
                              disabled={busy || !preview.items.length}
                              onPress={toggleSelectAllCurrentPage}
                            />
                          </View>
                          <FlatList
                            data={preview.items}
                            keyExtractor={row => row.id}
                            style={styles.checkboxList}
                            contentContainerStyle={styles.checkboxListContent}
                            initialNumToRender={20}
                            windowSize={9}
                            renderItem={({item: row}) => {
                              const isChecked = selected.includes(row.id);
                              return (
                                <Pressable
                                  accessibilityRole="checkbox"
                                  accessibilityLabel={`${row.title || '未命名'} ${row.type}`}
                                  accessibilityState={{checked: isChecked}}
                                  style={({pressed}) => [
                                    styles.checkboxRow,
                                    isChecked ? styles.checkboxRowChecked : null,
                                    pressed && styles.pressed,
                                  ]}
                                  onPress={() =>
                                    setSelected(isChecked ? selected.filter(id => id !== row.id) : [...selected, row.id])
                                  }
                                >
                                  <View style={[styles.checkboxBox, isChecked ? styles.checkboxBoxChecked : null]}>
                                    {isChecked ? <AppIcon name="check" size={13} color={c.onPrimary} /> : null}
                                  </View>
                                  <View style={styles.checkboxLabelWrap}>
                                    <Text style={styles.checkboxTitle} numberOfLines={1}>{row.title || '未命名'}</Text>
                                    <Text style={styles.checkboxType}>{row.type}</Text>
                                  </View>
                                </Pressable>
                              );
                            }}
                          />
                          <View style={styles.previewFooter}>
                            <Button
                              title={`恢复所选 ${selected.length} 条`}
                              loading={busy}
                              disabled={busy || !selected.length}
                              onPress={() =>
                                change(
                                  {action: 'restore', snapshotId: preview.id, ids: selected},
                                  `恢复所选 ${selected.length} 条记录？`,
                                  '选中记录会在本机写入快照版本；开启双向同步后，其他设备可收到更新。其他条目保留，冲突需先处理。'
                                )
                              }
                            />
                          </View>
                        </View>
                      </SafeAreaView>
                    </SafeAreaProvider>
                  </Modal>
                ) : null}
              </View>

              {/* 跨端回收 */}
              <View style={styles.sectionWrap}>
                <SectionHeading title="跨端回收" icon="cloud" />

                {!data.recovery.length ? (
                  <View style={styles.emptyCard}>
                    <Text style={s.muted}>暂无回收记录</Text>
                  </View>
                ) : (
                  data.recovery.map(row => (
                    <View key={row.id} style={[s.card, styles.recoveryCard]}>
                      <View style={styles.recoveryInfo}>
                        <Text style={styles.recoveryTitle}>{row.title || row.sourceId}</Text>
                        <Text style={styles.recoveryMeta}>
                          {row.type} · {new Date(row.deletedAt).toLocaleString()}
                        </Text>
                      </View>
                      <View style={styles.recoveryActions}>
                        <Button
                          secondary
                          title="恢复"
                          disabled={busy}
                          onPress={() =>
                            change(
                              {action: 'recovery.restore', id: row.id},
                              '恢复此记录？',
                              '已有记录或冲突不会被覆盖。缺少原分组时请先恢复分组。'
                            )
                          }
                        />
                        <Button
                          danger
                          title="永久删除"
                          disabled={busy}
                          onPress={() =>
                            change(
                              {action: 'recovery.purge', id: row.id},
                              '永久删除此回收记录？',
                              '此操作会同步到其他设备，请先保留加密备份。'
                            )
                          }
                        />
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* 设备记录 */}
              <View style={styles.sectionWrap}>
                <SectionHeading title="设备记录" icon="cloud" />

                {!data.devices.length ? (
                  <View style={styles.emptyCard}>
                    <Text style={s.muted}>暂无设备记录</Text>
                  </View>
                ) : (
                  data.devices.map(row => (
                    <View key={row._id} style={[s.card, styles.deviceCard, row.retired ? styles.deviceCardRetired : row.current ? styles.deviceCardCurrent : row.status === 'inactive' ? styles.deviceCardInactive : null]}>
                      <View style={styles.deviceStatusRow}>
                        <Text style={styles.devicePlatform}>{row.platform || '未标注'}</Text>
                        <Text style={[
                          styles.deviceBadge,
                          row.retired ? styles.deviceBadgeRetired : row.current ? styles.deviceBadgeCurrent : row.status === 'inactive' ? styles.deviceBadgeInactive : styles.deviceBadgeRecent,
                        ]}>
                          {row.retired ? '已退役' : row.current ? '本机' : row.status === 'inactive' ? '30天以上未同步' : '30天内有同步'}
                        </Text>
                        {row.conflicted ? <Text style={styles.deviceBadgeConflict}>并发记录 · {row.versions} 个版本</Text> : null}
                      </View>
                      <Text style={styles.deviceMeta}>
                        编号 · {row.deviceSuffix} · 最近同步 · {row.lastSyncedAt || row.lastSeen ? new Date(row.lastSyncedAt || row.lastSeen).toLocaleString() : '暂无记录'}
                      </Text>
                      <Field
                        label="设备名称"
                        value={names[row._id] ?? row.name}
                        onChange={name => setNames({...names, [row._id]: name})}
                      />
                      <View style={styles.deviceActionsRow}>
                        <Button
                          secondary
                          title="保存名称"
                          disabled={busy}
                          onPress={() =>
                            change(
                              {action: 'device.rename', id: row._id, name: names[row._id] ?? row.name},
                              '保存设备名称？',
                              '仅修改显示名称。'
                            )
                          }
                        />
                        {!row.current ? (
                          <Button
                            secondary
                            title={row.retired ? '重新启用' : '退役设备'}
                            disabled={busy}
                            onPress={() =>
                              change(
                                {action: row.retired ? 'device.reactivate' : 'device.retire', id: row._id},
                                row.retired ? SYNC_CONFIRM_COPY.reactivateDeviceTitle : SYNC_CONFIRM_COPY.retireDeviceTitle,
                                row.retired ? SYNC_CONFIRM_COPY.reactivateDeviceDesc : SYNC_CONFIRM_COPY.retireDeviceDesc,
                                row.retired ? '重新启用' : '退役设备'
                              )
                            }
                          />
                        ) : null}
                        {!row.current && (row.retired || row.status === 'inactive') ? (
                          <Button
                            secondary
                            danger
                            title="删除记录"
                            disabled={busy}
                            onPress={() =>
                              change(
                                {action: 'device.delete', id: row._id},
                                SYNC_CONFIRM_COPY.deleteDeviceTitle,
                                SYNC_CONFIRM_COPY.deleteDeviceDesc,
                                '删除记录'
                              )
                            }
                          />
                        ) : null}
                      </View>
                    </View>
                  ))
                )}
              </View>
            </>
          ) : null}
        </ScrollView>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}

function createStyles(C: SemanticColors) {
  return StyleSheet.create({
  container: {
    paddingTop: 16,
    paddingBottom: 36,
    gap: 16,
  },
  centerCard: {
    gap: 10,
  },
  statusTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: C.ink,
  },
  connectionRow: {
    gap: 4,
  },
  connectionLabel: {
    fontSize: 12,
    color: C.muted,
  },
  connectionValue: {
    fontSize: 14,
    fontWeight: '600',
    color: C.ink,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
    gap: 10,
  },
  headerTitleWrap: {
    flex: 1,
  },
  errorBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: C.dangerSurface,
    borderWidth: 1,
    borderColor: C.dangerBorder,
  },
  errorText: {
    color: C.danger,
    fontSize: 13,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  statCard: {
    flex: 1,
    minWidth: '46%',
    padding: 12,
    borderRadius: 12,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  statCardWarning: {
    borderColor: C.warningBorder,
    backgroundColor: C.warningSurface,
  },
  statLabel: {
    fontSize: 11,
    color: C.muted,
    marginBottom: 4,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: C.ink,
  },
  statValueWarning: {
    color: C.warning,
  },
  warningBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: C.warningSurface,
    borderWidth: 1,
    borderColor: C.warningBorder,
  },
  warningText: {
    color: C.warning,
    fontSize: 12.5,
    lineHeight: 18,
  },
  sectionWrap: {
    gap: 10,
    marginTop: 6,
  },
  emptyCard: {
    padding: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  snapshotCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    padding: 14,
  },
  snapshotInfo: {
    flex: 1,
    marginRight: 10,
    gap: 4,
  },
  snapshotDate: {
    fontSize: 14,
    fontWeight: '600',
    color: C.ink,
  },
  snapshotReason: {
    fontSize: 12,
    color: C.muted,
  },
  previewPanel: {
    padding: 14,
    backgroundColor: C.surface,
    borderColor: C.primary,
    gap: 12,
  },
  previewHeader: {
    flexDirection: 'column',
    gap: 8,
  },
  previewPagerText: {
    fontSize: 12,
    color: C.muted,
  },
  previewModalBody: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 12,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  previewFooter: {
    paddingTop: 4,
  },
  previewNavRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  checkboxList: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.surface,
  },
  checkboxListContent: {
    padding: 6,
    gap: 4,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 48,
    borderRadius: 8,
    gap: 10,
  },
  checkboxRowChecked: {
    backgroundColor: C.favorite,
  },
  checkboxBox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxChecked: {
    backgroundColor: C.primary,
    borderColor: C.primary,
  },
  checkboxCheckmark: {
    color: C.onPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  checkboxLabelWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  checkboxTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '500',
    color: C.ink,
  },
  checkboxType: {
    fontSize: 11,
    color: C.muted,
  },
  recoveryCard: {
    gap: 10,
    padding: 14,
  },
  recoveryInfo: {
    gap: 4,
  },
  recoveryTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: C.ink,
  },
  recoveryMeta: {
    fontSize: 12,
    color: C.muted,
  },
  recoveryActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  deviceCard: {
    gap: 10,
    padding: 14,
  },
  deviceCardRetired: {
    backgroundColor: C.soft,
    borderColor: C.line,
  },
  deviceCardCurrent: {
    borderColor: C.accentBorder,
    backgroundColor: C.accentSurface,
  },
  deviceCardInactive: {
    borderColor: C.warningBorder,
  },
  deviceStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  devicePlatform: {
    fontSize: 13,
    fontWeight: '600',
    color: C.ink,
  },
  deviceBadge: {
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    fontSize: 12,
    fontWeight: '600',
  },
  deviceBadgeCurrent: {
    color: C.accent,
    backgroundColor: C.accentSurface,
  },
  deviceBadgeRecent: {
    color: C.accent,
    backgroundColor: C.accentSurface,
  },
  deviceBadgeInactive: {
    color: C.warning,
    backgroundColor: C.warningSurface,
  },
  deviceBadgeRetired: {
    color: C.muted,
    backgroundColor: C.soft,
  },
  deviceBadgeConflict: {
    fontSize: 12,
    color: C.warning,
    backgroundColor: C.warningSurface,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  deviceMeta: {
    fontSize: 12,
    color: C.muted,
  },
  deviceActionsRow: {
    flexDirection: 'row',
    gap: 10,
    flexWrap: 'wrap',
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  modeCell: {
    flex: 1,
  },
  pressed: {
    opacity: 0.68,
  },
  });
}
