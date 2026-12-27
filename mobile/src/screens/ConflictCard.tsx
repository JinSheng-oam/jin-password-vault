import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { getConflictPlaintextRows } from '../../../public/conflict-diff';
import { vault } from '../vault';
import { Button } from '../ui/controls';
import { AppIcon } from '../ui/icons';
import { useTheme } from '../ui/theme';
import { feedback } from '../ui/feedback';
import type { Conflict, VaultDoc } from '../../public-types';
import { Report } from '../vaultPresentation';

const SENSITIVE_FIELDS = new Set([
  'password',
  'totp',
  'cvv',
  'pin',
  'idNumber',
  'number',
]);

function formatVersionTime(timestamp?: number): string {
  if (!timestamp || !Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function getConflictTypeLabel(conflict: Conflict): string {
  if (conflict.id.startsWith('group/')) return '分组冲突';
  if (conflict.entries.some(entry => !entry.doc)) return '删除冲突';
  return '修改冲突';
}

function formatFieldValue(
  field: string,
  value: string,
  revealSensitive: boolean,
): string {
  if (value === '（此版本已删除该记录）') return '此版本已删除';
  if (!value) return '（空）';
  if (SENSITIVE_FIELDS.has(field) && !revealSensitive) {
    return '••••••••';
  }
  return value;
}

export function ConflictCard({
  conflict,
  report,
}: {
  conflict: Conflict;
  report: Report;
}) {
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isDark = currentTheme.dark;
  const isGlass = currentTheme.id === 'liquid-glass';

  const [docs, setDocs] = useState<(VaultDoc | null)[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [resolving, setResolving] = useState(false);

  useEffect(() => {
    setRevealSensitive(false);
    setDocs([]);
    setLoading(true);
    setLoadFailed(false);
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
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [conflict, retryCount]);

  const versionMeta = useMemo(() => {
    const timestamps = conflict.entries.map((entry, idx) =>
      entry.doc ? Number(docs[idx]?.updateAt || entry.doc.updateAt || 0) : 0,
    );
    const maxTs = Math.max(0, ...timestamps);
    const hasUniqueNewest =
      maxTs > 0 && timestamps.filter(ts => ts === maxTs).length === 1;
    return conflict.entries.map((entry, idx) => ({
      deleted: !entry.doc,
      timestamp: timestamps[idx],
      isNewest: hasUniqueNewest && Boolean(entry.doc) && timestamps[idx] === maxTs,
      timeText: formatVersionTime(timestamps[idx]),
    }));
  }, [conflict.entries, docs]);

  const plaintextRows = useMemo(() => {
    if (loading || loadFailed || docs.length !== conflict.entries.length) {
      return [];
    }
    return getConflictPlaintextRows(
      conflict.entries.map((entry, idx) =>
        entry.doc
          ? (docs[idx] as Record<string, unknown> | null) || null
          : { deleted: true },
      ),
    );
  }, [conflict.entries, docs, loading, loadFailed]);

  const diffRows = useMemo(
    () => plaintextRows.filter(row => row.differs),
    [plaintextRows],
  );
  const sameSensitiveRows = useMemo(
    () => plaintextRows.filter(row => !row.differs),
    [plaintextRows],
  );
  const hasSensitiveDiff = useMemo(
    () => diffRows.some(row => SENSITIVE_FIELDS.has(row.field)),
    [diffRows],
  );

  const displayTitle = useMemo(() => {
    const first = docs.find(doc => doc && (doc.title || doc.name));
    if (first?.title) return first.title;
    if (first?.name) return first.name;
    if (loading) return '正在读取冲突条目…';
    if (loadFailed) return '冲突条目解密失败';
    return conflict.id.startsWith('group/') ? '未命名分组' : '未命名账号';
  }, [conflict.id, docs, loadFailed, loading]);

  const conflictType = getConflictTypeLabel(conflict);
  const isTwoAccountDocs =
    conflict.id.startsWith('account/') &&
    conflict.entries.length === 2 &&
    Boolean(conflict.entries[0]?.doc && conflict.entries[1]?.doc);

  const newestIndex = versionMeta.findIndex(meta => meta.isNewest);
  const keepPrimaryIndex = newestIndex >= 0 ? newestIndex : 0;
  const saveCopyIndex = keepPrimaryIndex === 0 ? 1 : 0;

  const confirmKeep = (index: number) => {
    const meta = versionMeta[index];
    const versionLabel = meta.deleted
      ? `版本 ${index + 1}（删除此记录）`
      : `版本 ${index + 1}${meta.isNewest ? '（较新）' : ''}`;
    Alert.alert(
      meta.deleted ? '确认采用删除？' : `确认保留${versionLabel}？`,
      meta.deleted
        ? `「${displayTitle}」将被删除，其他冲突版本会被替代。`
        : `将保留「${displayTitle}」的${versionLabel}，其余冲突版本会被替代。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: meta.deleted ? '确认删除' : '确认保留',
          style: meta.deleted ? 'destructive' : 'default',
          onPress: () => {
            feedback.light();
            setResolving(true);
            report(async () => {
              try {
                await vault.resolve(conflict, index);
              } finally {
                setResolving(false);
              }
            });
          },
        },
      ],
    );
  };

  const confirmKeepBoth = () => {
    Alert.alert(
      '同时保留两个版本？',
      `原条目「${displayTitle}」保留版本 ${
        keepPrimaryIndex + 1
      }${versionMeta[keepPrimaryIndex]?.isNewest ? '（较新）' : ''}，版本 ${
        saveCopyIndex + 1
      } 将另存为一个新账号。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '同时保留',
          onPress: () => {
            feedback.light();
            setResolving(true);
            report(async () => {
              try {
                await vault.resolve(conflict, keepPrimaryIndex, saveCopyIndex);
              } finally {
                setResolving(false);
              }
            });
          },
        },
      ],
    );
  };

  const cardBg = isGlass
    ? isDark
      ? 'rgba(18, 28, 46, 0.78)'
      : 'rgba(255, 255, 255, 0.84)'
    : c.surface;
  const cardBorder = isGlass
    ? isDark
      ? 'rgba(191, 219, 254, 0.24)'
      : 'rgba(23, 52, 91, 0.14)'
    : c.line;
  const subSurfaceBg = isDark
    ? 'rgba(15, 23, 42, 0.56)'
    : '#F4F7FB';
  const diffBorder = isDark
    ? 'rgba(248, 189, 114, 0.36)'
    : 'rgba(181, 111, 19, 0.28)';

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: cardBg, borderColor: cardBorder },
      ]}
    >
      {/* 标题区：条目名 + 冲突类型 + 版本数 */}
      <View style={styles.header}>
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: c.warningSurface,
              borderColor: c.warningBorder,
            },
          ]}
        >
          <AppIcon name="warning" size={18} color={c.warning} />
        </View>
        <View style={styles.headerText}>
          <Text style={[styles.title, { color: c.ink }]} numberOfLines={2}>
            {displayTitle}
          </Text>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.badge,
                {
                  backgroundColor: c.warningSurface,
                  borderColor: c.warningBorder,
                },
              ]}
            >
              <Text style={[styles.badgeText, { color: c.warning }]}>
                {conflictType}
              </Text>
            </View>
            <Text style={[styles.metaText, { color: c.muted }]}>
              {conflict.entries.length} 个版本
              {diffRows.length > 0 ? ` · ${diffRows.length} 项差异` : ''}
            </Text>
          </View>
        </View>
      </View>

      {/* 各版本时间与状态 */}
      <View style={styles.versionGrid}>
        {conflict.entries.map((_, idx) => {
          const meta = versionMeta[idx];
          return (
            <View
              key={idx}
              style={[
                styles.versionChip,
                conflict.entries.length === 2 && styles.versionChipHalf,
                {
                  backgroundColor: meta.deleted
                    ? c.dangerSurface
                    : meta.isNewest
                    ? c.favorite
                    : subSurfaceBg,
                  borderColor: meta.deleted
                    ? c.dangerBorder
                    : meta.isNewest
                    ? c.favoriteBorder
                    : cardBorder,
                },
              ]}
            >
              <View style={styles.versionChipTop}>
                <Text
                  style={[
                    styles.versionChipTitle,
                    { color: meta.deleted ? c.danger : c.ink },
                  ]}
                >
                  版本 {idx + 1}
                </Text>
                {meta.deleted ? (
                  <Text style={[styles.versionTag, { color: c.danger }]}>
                    已删除
                  </Text>
                ) : meta.isNewest ? (
                  <Text style={[styles.versionTag, { color: c.primary }]}>
                    较新
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.versionTime, { color: c.muted }]}>
                {meta.deleted
                  ? '删除记录'
                  : meta.timeText || '时间未知'}
              </Text>
            </View>
          );
        })}
      </View>

      {/* 差异对比区：默认直接展开 */}
      {loading ? (
        <View style={[styles.stateBox, { backgroundColor: subSurfaceBg }]}>
          <ActivityIndicator size="small" color={c.primary} />
          <Text style={[styles.metaText, { color: c.muted }]}>
            正在解密对比两个版本…
          </Text>
        </View>
      ) : loadFailed ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: c.dangerSurface,
              borderColor: c.dangerBorder,
            },
          ]}
        >
          <Text style={[styles.errorText, { color: c.danger }]}>
            冲突内容解密失败，请确认当前已解锁后重试。
          </Text>
          <Button
            secondary
            title="重试读取"
            icon="refresh"
            onPress={() => setRetryCount(prev => prev + 1)}
          />
        </View>
      ) : (
        <View style={styles.diffSection}>
          <View style={styles.diffHeader}>
            <Text style={[styles.diffTitle, { color: c.ink }]}>
              {diffRows.length > 0 ? '差异对比' : '字段对比'}
            </Text>
            {hasSensitiveDiff ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  revealSensitive ? '隐藏敏感内容' : '显示敏感内容'
                }
                hitSlop={6}
                onPress={() => setRevealSensitive(prev => !prev)}
                style={({ pressed }) => [
                  styles.togglePill,
                  {
                    backgroundColor: revealSensitive
                      ? c.primaryContainer
                      : subSurfaceBg,
                    borderColor: revealSensitive ? c.primary : cardBorder,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon
                  name={revealSensitive ? 'eyeOff' : 'eye'}
                  size={13}
                  color={revealSensitive ? c.primary : c.muted}
                />
                <Text
                  style={[
                    styles.togglePillText,
                    { color: revealSensitive ? c.primary : c.ink },
                  ]}
                >
                  {revealSensitive ? '隐藏敏感值' : '显示敏感值'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {diffRows.length > 0 ? (
            diffRows.map(row => {
              const sensitive = SENSITIVE_FIELDS.has(row.field);
              return (
                <View
                  key={row.field}
                  style={[
                    styles.diffBox,
                    {
                      backgroundColor: subSurfaceBg,
                      borderColor: diffBorder,
                    },
                  ]}
                >
                  <View style={styles.diffFieldHeader}>
                    <Text style={[styles.diffFieldLabel, { color: c.ink }]}>
                      {row.label}
                    </Text>
                    <Text style={[styles.diffFlag, { color: c.warning }]}>
                      不同
                    </Text>
                  </View>
                  {row.values.map((rawVal, idx) => {
                    const isDeletedVal = rawVal === '（此版本已删除该记录）';
                    const isEmptyVal = !rawVal;
                    const displayVal = formatFieldValue(
                      row.field,
                      rawVal,
                      revealSensitive,
                    );
                    return (
                      <View
                        key={idx}
                        style={[
                          styles.diffValueRow,
                          idx > 0 && {
                            borderTopWidth: StyleSheet.hairlineWidth,
                            borderTopColor: cardBorder,
                            paddingTop: 7,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.diffVersionLabel,
                            {
                              color: isDeletedVal
                                ? c.danger
                                : versionMeta[idx]?.isNewest
                                ? c.primary
                                : c.muted,
                            },
                          ]}
                        >
                          V{idx + 1}
                        </Text>
                        <Text
                          selectable={!sensitive || revealSensitive}
                          style={[
                            styles.diffValueText,
                            {
                              color: isDeletedVal
                                ? c.danger
                                : isEmptyVal
                                ? c.muted
                                : c.ink,
                            },
                          ]}
                        >
                          {displayVal}
                          {sensitive && !revealSensitive && !isEmptyVal && !isDeletedVal
                            ? `（${rawVal.length} 位）`
                            : ''}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              );
            })
          ) : (
            <View
              style={[
                styles.sameNotice,
                {
                  backgroundColor: c.accentSurface,
                  borderColor: c.accentBorder,
                },
              ]}
            >
              <AppIcon name="check" size={14} color={c.accent} />
              <Text style={[styles.sameNoticeText, { color: c.accent }]}>
                各字段内容相同（仅同步元数据不同），保留任意版本即可。
              </Text>
            </View>
          )}

          {sameSensitiveRows.length > 0 ? (
            <View style={styles.samePills}>
              {sameSensitiveRows.map(row => (
                <View
                  key={row.field}
                  style={[
                    styles.samePill,
                    { backgroundColor: subSurfaceBg, borderColor: cardBorder },
                  ]}
                >
                  <AppIcon name="check" size={12} color={c.accent} />
                  <Text style={[styles.samePillText, { color: c.muted }]}>
                    {row.label}相同
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      )}

      {/* 决策操作区 */}
      <View style={styles.actions}>
        {conflict.entries.length === 2 ? (
          <View style={styles.actionRow}>
            {conflict.entries.map((_, idx) => {
              const meta = versionMeta[idx];
              const isPreferred =
                !meta.deleted &&
                (meta.isNewest ||
                  (!versionMeta[1 - idx]?.isNewest && idx === 0 && !versionMeta[1 - idx]?.deleted) ||
                  versionMeta[1 - idx]?.deleted);
              return (
                <View key={idx} style={styles.actionCell}>
                  <Button
                    danger={meta.deleted}
                    secondary={!meta.deleted && !isPreferred}
                    disabled={loading || loadFailed || resolving}
                    title={
                      meta.deleted ? `删除 (V${idx + 1})` : `保留版本 ${idx + 1}`
                    }
                    onPress={() => confirmKeep(idx)}
                  />
                </View>
              );
            })}
          </View>
        ) : (
          conflict.entries.map((_, idx) => {
            const meta = versionMeta[idx];
            return (
              <Button
                key={idx}
                danger={meta.deleted}
                secondary={!meta.deleted && !meta.isNewest}
                disabled={loading || loadFailed || resolving}
                title={
                  meta.deleted
                    ? `采用删除（版本 ${idx + 1}）`
                    : `保留版本 ${idx + 1}${meta.isNewest ? '（较新）' : ''}`
                }
                onPress={() => confirmKeep(idx)}
              />
            );
          })
        )}

        {isTwoAccountDocs ? (
          <View style={styles.keepBothWrap}>
            <Button
              secondary
              icon="copy"
              disabled={loading || loadFailed || resolving}
              title="同时保留两个版本"
              onPress={confirmKeepBoth}
            />
            <Text style={[styles.helperText, { color: c.muted }]}>
              原条目保留版本 {keepPrimaryIndex + 1}，版本 {saveCopyIndex + 1}{' '}
              另存为新账号
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 16,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  headerText: {
    flex: 1,
    gap: 5,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    lineHeight: 16,
  },
  metaText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  versionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  versionChip: {
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
  },
  versionChipHalf: {
    flex: 1,
    minWidth: 130,
  },
  versionChipTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  versionChipTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  versionTag: {
    fontSize: 11.5,
    fontWeight: '700',
    lineHeight: 16,
  },
  versionTime: {
    fontSize: 12,
    lineHeight: 16,
  },
  stateBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 16,
    borderRadius: 12,
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
  },
  diffSection: {
    gap: 8,
  },
  diffHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  diffTitle: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  togglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  togglePillText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  diffBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
    gap: 7,
  },
  diffFieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  diffFieldLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 18,
  },
  diffFlag: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  diffValueRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  diffVersionLabel: {
    width: 24,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 19,
  },
  diffValueText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  sameNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sameNoticeText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  samePills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  samePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  samePillText: {
    fontSize: 12,
    lineHeight: 16,
  },
  actions: {
    gap: 10,
    paddingTop: 2,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  actionCell: {
    flex: 1,
  },
  keepBothWrap: {
    gap: 5,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center',
  },
  pressed: { opacity: 0.72 },
});
