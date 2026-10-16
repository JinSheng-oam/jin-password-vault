import React, { useEffect, useState, useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { VaultDoc } from '../public-types';
import {
  analyzeVaultHealth,
  type HealthIssue,
  type HealthIssueType,
  type VaultHealthReport,
} from './healthCheck';
import { vault } from './vault';
import { colors as C } from './ui/theme';
import { AppIcon } from './ui/icons';
import { PageHeader } from './ui/ScreenLayout';

interface HealthCheckModalProps {
  visible: boolean;
  onClose: () => void;
  onLocateAccount: (account: VaultDoc) => void;
  docs: VaultDoc[];
}

export function HealthCheckModal({
  visible,
  onClose,
  onLocateAccount,
  docs,
}: HealthCheckModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<VaultHealthReport | null>(null);
  const [filter, setFilter] = useState<'all' | HealthIssueType>('all');
  const [decryptedAccounts, setDecryptedAccounts] = useState<VaultDoc[]>([]);

  const runAnalysis = async () => {
    if (!visible) {
      return;
    }
    setLoading(true);
    setError('');
    try {
      const decrypted = await vault.decryptAllAccounts();
      setDecryptedAccounts(decrypted);
      const rep = analyzeVaultHealth(decrypted);
      setReport(rep);
    } catch (e) {
      setError(e instanceof Error ? e.message : '健康检查分析失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible) {
      runAnalysis();
    } else {
      setReport(null);
      setFilter('all');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const filteredIssues = useMemo(() => {
    if (!report) {
      return [];
    }
    if (filter === 'all') {
      return report.issues;
    }
    return report.issues.filter(i => i.type === filter);
  }, [report, filter]);

  const getScoreColor = (level?: VaultHealthReport['level']) => {
    switch (level) {
      case 'excellent':
        return C.accent;
      case 'good':
        return '#2563EB';
      case 'warning':
        return '#D97706';
      case 'danger':
        return C.danger;
      default:
        return C.primary;
    }
  };

  const handleFixIssue = (issue: HealthIssue) => {
    const rawAccount = docs.find(d => d._id === issue.accountId);
    const decryptedAccount = decryptedAccounts.find(
      d => d._id === issue.accountId,
    );
    if (rawAccount && decryptedAccount) {
      onClose();
      onLocateAccount({ ...rawAccount, ...decryptedAccount });
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.container}>
        <PageHeader title="密码安全与健康检查" onBack={onClose} />
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={C.accent} />
            <Text style={styles.loadingText}>正在全面扫描密码库安全度…</Text>
          </View>
        ) : error ? (
          <View style={styles.center}>
            <AppIcon name="warning" size={36} color={C.danger} />
            <Text style={styles.errorText}>{error}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="重新检测"
              onPress={runAnalysis}
              style={styles.retryBtn}
            >
              <Text style={styles.retryBtnText}>重新检测</Text>
            </Pressable>
          </View>
        ) : report ? (
          <View style={styles.content}>
            <View
              style={[
                styles.scoreCard,
                { borderColor: getScoreColor(report.level) },
              ]}
            >
              <View style={styles.scoreRow}>
                <View>
                  <Text style={styles.scoreLabel}>综合安全指数</Text>
                  <Text
                    style={[
                      styles.scoreNumber,
                      { color: getScoreColor(report.level) },
                    ]}
                  >
                    {report.score}
                    <Text style={styles.scoreMax}> / 100</Text>
                  </Text>
                </View>
                <View
                  style={[
                    styles.levelBadge,
                    { backgroundColor: getScoreColor(report.level) },
                  ]}
                >
                  <Text style={styles.levelBadgeText}>{report.levelLabel}</Text>
                </View>
              </View>
              <Text style={styles.scoreSummary}>
                共检测 {report.totalAccounts} 个账号，发现{' '}
                {report.issues.length} 项安全建议与隐患。
              </Text>
            </View>

            <View style={styles.chipsRow}>
              {[
                { id: 'all', label: `全部 (${report.issues.length})` },
                { id: 'weak', label: `弱密码 (${report.weakCount})` },
                { id: 'reused', label: `重复密码 (${report.reusedCount})` },
                { id: 'empty', label: `缺少密码 (${report.emptyCount})` },
                { id: 'noTotp', label: `未设2FA (${report.noTotpCount})` },
              ].map(c => {
                const selected = filter === c.id;
                return (
                  <Pressable
                    key={c.id}
                    accessibilityRole="button"
                    accessibilityLabel={c.label}
                    onPress={() => setFilter(c.id as typeof filter)}
                    style={[styles.chip, selected && styles.chipActive]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextActive,
                      ]}
                    >
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <FlatList
              data={filteredIssues}
              keyExtractor={item => item.id}
              contentContainerStyle={styles.listContent}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <AppIcon name="check" size={36} color={C.accent} />
                  <Text style={styles.emptyTitle}>未发现该类型安全隐患</Text>
                  <Text style={styles.emptySubtitle}>
                    此类别账号均保持良好安全标准。
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <View style={styles.issueCard}>
                  <View style={styles.issueHeader}>
                    <View style={styles.issueTitleContainer}>
                      <AppIcon
                        name={
                          item.severity === 'danger'
                            ? 'warning'
                            : item.severity === 'warning'
                            ? 'key'
                            : 'shield'
                        }
                        size={18}
                        color={
                          item.severity === 'danger'
                            ? C.danger
                            : item.severity === 'warning'
                            ? '#D97706'
                            : C.accent
                        }
                      />
                      <Text style={styles.issueAccountTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      {item.username ? (
                        <Text style={styles.issueAccountUser} numberOfLines={1}>
                          ({item.username})
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={'修改 ' + item.title}
                      onPress={() => handleFixIssue(item)}
                      style={styles.fixBtn}
                    >
                      <Text style={styles.fixBtnText}>立即修改</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.issueTag}>{item.titleText}</Text>
                  <Text style={styles.issueDetail}>{item.detail}</Text>
                </View>
              )}
            />
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.bg,
  },
  content: {
    flex: 1,
    paddingHorizontal: 16,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 14,
    fontSize: 15,
    color: C.muted,
  },
  errorText: {
    marginTop: 12,
    fontSize: 15,
    color: C.danger,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 16,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: C.primary,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  scoreCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    marginVertical: 12,
    borderWidth: 1.5,
    shadowColor: '#000000',
    shadowOpacity: 0.05,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 2,
  },
  scoreRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  scoreLabel: {
    fontSize: 13,
    color: C.muted,
    marginBottom: 4,
  },
  scoreNumber: {
    fontSize: 34,
    fontWeight: '800',
  },
  scoreMax: {
    fontSize: 16,
    color: C.muted,
    fontWeight: '500',
  },
  levelBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  levelBadgeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  scoreSummary: {
    marginTop: 10,
    fontSize: 13,
    color: C.ink,
    lineHeight: 18,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#E2E8F0',
  },
  chipActive: {
    backgroundColor: C.primary,
  },
  chipText: {
    fontSize: 12,
    color: C.ink,
    fontWeight: '500',
  },
  chipTextActive: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  listContent: {
    paddingBottom: 24,
  },
  issueCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  issueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  issueTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  issueAccountTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: C.primary,
    marginLeft: 6,
    flexShrink: 1,
  },
  issueAccountUser: {
    fontSize: 13,
    color: C.muted,
    marginLeft: 4,
    flexShrink: 1,
  },
  fixBtn: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  fixBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: C.primary,
  },
  issueTag: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  issueDetail: {
    marginTop: 2,
    fontSize: 13,
    color: C.muted,
    lineHeight: 18,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 16,
    fontWeight: '700',
    color: C.primary,
  },
  emptySubtitle: {
    marginTop: 4,
    fontSize: 13,
    color: C.muted,
  },
});
