import { peerPullStatus } from '../../../public/save-status';
import React, {useState} from 'react';
import {Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View} from 'react-native';
import {vault} from '../vault';
import {Button, Field, SectionHeading} from '../ui/controls';
import {s} from '../ui/appStyles';
import {colors as C} from '../ui/theme';
import type {Connection, VaultView} from '../vault';

type Props = {
  status: VaultView;
  connection: Connection;
  onOpen: () => void;
  onSync: () => void;
  onReconnect: () => void;
  onChangeServer: () => void;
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
  onConflicts,
  onInteract,
}: Props) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Management | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [upgradeBackup, setUpgradeBackup] = useState(false);
  const [upgradeDevices, setUpgradeDevices] = useState(false);
  const upgradeBlocked = Boolean(status.pending || status.conflicts.length || status.syncing);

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
    if (!busy) {
      setOpen(false);
      setData(null);
      setPreview(null);
      setSelected([]);
      setNames({});
      setUpgradeBackup(false);
      setUpgradeDevices(false);
      setError('');
    }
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

      <Modal visible={open} onRequestClose={close} animationType="slide">
        <ScrollView
          contentContainerStyle={[s.content, styles.container]}
          onTouchStart={onInteract}
        >
          {/* 顶部操作条 */}
          <View style={styles.headerRow}>
            <View style={styles.headerTitleWrap}>
              <SectionHeading title="多端同步中心" icon="cloud" />
            </View>
            <Button secondary title="关闭" disabled={busy} onPress={close} />
          </View>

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
            <Text style={s.muted}>
              同步协议 {status.protocol || '—'} · {status.writeMode === 'lock' ? '独占锁兼容模式' : '条件写入'}
            </Text>
            {status.lastRemoteDevice ? (
              <Text style={s.muted}>
                最近其他设备：{status.lastRemoteDevice.platform ? status.lastRemoteDevice.platform + ' · ' : ''}{status.lastRemoteDevice.name} · {new Date(status.lastRemoteDevice.lastSyncedAt || status.lastRemoteDevice.lastSeen).toLocaleString()}{' · ' + peerPullStatus(status.lastRemoteDevice)}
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
            {status.error ? <Text style={s.error}>{status.error}</Text> : null}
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
            <Button secondary={status.syncMode !== 'bidirectional'} disabled={status.syncing || busy} title="双向同步" onPress={() => run(async () => { await vault.setSyncMode('bidirectional'); })} />
            <Button secondary={status.syncMode !== 'pull-only'} disabled={status.syncing || busy} title="只拉取" onPress={() => run(async () => { await vault.setSyncMode('pull-only'); })} />
            <Button secondary={status.syncMode !== 'paused'} disabled={status.syncing || busy} title={status.syncMode === 'paused' ? '恢复双向同步' : '暂停同步'} onPress={() => run(async () => { await vault.setSyncMode(status.syncMode === 'paused' ? 'bidirectional' : 'paused'); })} />
            {status.conflicts.length > 0 ? (
              <Button
                secondary
                danger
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
              title="更换 WebDAV 服务器"
              onPress={() => {
                close();
                onChangeServer();
              }}
            />
            <Button
              secondary
              icon="cloud"
              title={
                status.reconnectRequired
                  ? '连接电脑端的新同步代次'
                  : '连接不同密码库或代次'
              }
              onPress={onReconnect}
            />
          </View>

          <View style={styles.sectionWrap}>
            <SectionHeading title="协议与数据维护" icon="cloud" />
            {error ? (
              <View style={styles.errorBox}>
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

              {data.protocol < 3 ? (
                <View style={styles.upgradeCard}>
                  <Text style={styles.upgradeTitle}>可升级到协议 3</Text>
                  <Text style={styles.upgradeDesc}>
                    升级作用于共享密码库，旧客户端将无法读写。这里无法确认其他设备的版本。
                  </Text>
                  <View style={s.switchRow}>
                    <Text style={s.body}>已导出最新加密备份</Text>
                    <Switch accessibilityLabel="已导出最新加密备份" value={upgradeBackup} onValueChange={setUpgradeBackup} />
                  </View>
                  <View style={s.switchRow}>
                    <Text style={s.body}>已核对并更新在用设备</Text>
                    <Switch accessibilityLabel="已核对并更新在用设备" value={upgradeDevices} onValueChange={setUpgradeDevices} />
                  </View>
                  {upgradeBlocked ? <Text style={s.muted}>请先完成同步并处理待上传修改与冲突。</Text> : null}
                  <Button
                    secondary
                    title="升级同步协议"
                    disabled={busy || upgradeBlocked || !upgradeBackup || !upgradeDevices}
                    onPress={() =>
                      change(
                        {action: 'upgrade', protocol: 3},
                        '升级到协议 3？',
                        '请先导出加密备份并更新所有设备。旧客户端将不能读写此库；待上传和冲突须先处理。'
                      )
                    }
                  />
                </View>
              ) : null}

              {/* 本机恢复快照 */}
              <View style={styles.sectionWrap}>
                <SectionHeading title="本机恢复快照" icon="cloud" />
                <Text style={s.muted}>
                  自动保留最近 12 份、总计约 8 MiB。快照只保存在本机；恢复按原 ID 写入新版本，不影响其他记录。
                </Text>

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
                  <View style={[s.card, styles.previewPanel]}>
                    <View style={styles.previewHeader}>
                      <Text style={styles.previewPagerText}>
                        {(preview.offset || 0) + 1}–{(preview.offset || 0) + preview.items.length} / {preview.total}
                      </Text>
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
                    </View>

                    <View style={styles.checkboxList}>
                      {preview.items.map(row => {
                        const isChecked = selected.includes(row.id);
                        return (
                          <Pressable
                            key={row.id}
                            accessibilityRole="checkbox"
                            accessibilityState={{checked: isChecked}}
                            style={[styles.checkboxRow, isChecked ? styles.checkboxRowChecked : null]}
                            onPress={() =>
                              setSelected(isChecked ? selected.filter(id => id !== row.id) : [...selected, row.id])
                            }
                          >
                            <View style={[styles.checkboxBox, isChecked ? styles.checkboxBoxChecked : null]}>
                              {isChecked ? <Text style={styles.checkboxCheckmark}>✓</Text> : null}
                            </View>
                            <View style={styles.checkboxLabelWrap}>
                              <Text style={styles.checkboxTitle}>{row.title || '未命名'}</Text>
                              <Text style={styles.checkboxType}>{row.type}</Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>

                    <Button
                      title={`恢复所选 ${selected.length} 条`}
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
                ) : null}
              </View>

              {/* 跨端回收 */}
              <View style={styles.sectionWrap}>
                <SectionHeading title="跨端回收" icon="cloud" />
                <Text style={s.muted}>
                  {data.protocol === 1
                    ? '当前仅同步删除标记。'
                    : '仅协议升级后的删除生成跨端回收；永久删除也会同步，请先备份。'}
                </Text>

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
                <Text style={s.muted}>
                  {data.protocol < 3
                    ? '退役和删除保护需要协议 3。请先更新所有客户端，再升级同步库。'
                    : '已退役或超过 30 天未同步的设备可删除。删除后，其他旧版客户端需先更新才能同步；记录会保留阻止旧设备回连的标记。'}
                </Text>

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
                            disabled={busy || data.protocol < 3}
                            onPress={() =>
                              change(
                                {action: row.retired ? 'device.reactivate' : 'device.retire', id: row._id},
                                row.retired ? '重新启用此设备？' : '退役此设备？',
                                row.retired
                                  ? '允许此设备下次连接时恢复同步。操作须由另一台活动设备发起。'
                                  : '设备下次同步时会被阻止；只能由其他活动设备重新启用。不会擦除本地数据或撤销 WebDAV 凭据。',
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
                            disabled={busy || data.protocol < 3}
                            onPress={() =>
                              change(
                                {action: 'device.delete', id: row._id},
                                '删除此设备记录？',
                                '设备将从列表移除并被阻止回连。同步库会要求其他客户端更新到支持删除的版本；操作不可撤销，也不会擦除本地数据或撤销 WebDAV 凭据。',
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
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: 40,
    paddingBottom: 48,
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
  },
  headerTitleWrap: {
    flex: 1,
  },
  errorBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
  },
  errorText: {
    color: '#b91c1c',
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
    borderColor: '#fde68a',
    backgroundColor: '#fffbeb',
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
    color: '#d97706',
  },
  warningBox: {
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
  },
  warningText: {
    color: '#b45309',
    fontSize: 12.5,
    lineHeight: 18,
  },
  upgradeCard: {
    padding: 16,
    borderRadius: 14,
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    gap: 8,
  },
  upgradeTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1e40af',
  },
  upgradeDesc: {
    fontSize: 12.5,
    color: '#2563eb',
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
    justifyContent: 'space-between',
    alignItems: 'center',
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
  previewNavRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  checkboxList: {
    maxHeight: 220,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: C.line,
    padding: 6,
    gap: 4,
  },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
    borderRadius: 6,
    gap: 10,
  },
  checkboxRowChecked: {
    backgroundColor: '#eff6ff',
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
    color: '#ffffff',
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
    color: C.primary,
    backgroundColor: C.accentSurface,
  },
  deviceBadgeRecent: {
    color: C.primary,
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
});
