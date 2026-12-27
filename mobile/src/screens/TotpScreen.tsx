import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  View,
} from 'react-native';
import type { VaultDoc } from '../../public-types';
import { normalizeTotpConfig } from '../../../public/entry-policy';
import { computeTotp, native } from '../vault';
import { AppIcon } from '../ui/icons';
import { pageInset, radius, spacing, useTheme } from '../ui/theme';
import { feedback } from '../ui/feedback';

export interface TotpScreenProps {
  accounts: VaultDoc[];
  bottomPadding: number;
  groupLabel: (groupId?: string) => string;
  computeCode?: (account: VaultDoc) => Promise<{ code: string; remaining: number }>;
  onOpenAccount: (account: VaultDoc) => void;
  onAddAccount: () => void;
  onImport?: () => void;
  onError?: (message: string) => void;
}

interface TotpEntryState {
  code: string;
  error: boolean;
  signature: string;
}

function tokenSignature(account: VaultDoc, nowSec: number) {
  const cfg = normalizeTotpConfig(account.totpConfig);
  return [account.totp, cfg.algorithm, cfg.digits, cfg.period, cfg.encoder || 'totp', Math.floor(nowSec / cfg.period)].join('|');
}

type FilterMode = 'all' | 'favorite';

const AVATAR_TONES = [
  { lightBg: '#EBF3FF', lightFg: '#1D4ED8', darkBg: 'rgba(59,130,246,0.2)', darkFg: '#93C5FD' },
  { lightBg: '#E8F7F2', lightFg: '#0F766E', darkBg: 'rgba(20,184,166,0.2)', darkFg: '#5EEAD4' },
  { lightBg: '#F3EEFF', lightFg: '#6D28D9', darkBg: 'rgba(139,92,246,0.22)', darkFg: '#C4B5FD' },
  { lightBg: '#FFF3E6', lightFg: '#C2410C', darkBg: 'rgba(249,115,22,0.2)', darkFg: '#FDBA74' },
  { lightBg: '#FDECEF', lightFg: '#BE123C', darkBg: 'rgba(244,63,94,0.2)', darkFg: '#FDA4AF' },
  { lightBg: '#EDF6EA', lightFg: '#3F6212', darkBg: 'rgba(132,204,22,0.2)', darkFg: '#BEF264' },
];

function getToneIndex(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return hash % AVATAR_TONES.length;
}

function getInitial(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return '?';
  const ch = Array.from(trimmed)[0];
  return /[a-z]/.test(ch) ? ch.toUpperCase() : ch;
}

function formatCode(code: string): string {
  const clean = code.replace(/\s+/g, '');
  if (clean.length === 5) {
    return clean;
  }
  if (clean.length === 6) {
    return `${clean.slice(0, 3)} ${clean.slice(3)}`;
  }
  if (clean.length === 8) {
    return `${clean.slice(0, 4)} ${clean.slice(4)}`;
  }
  if (clean.length > 4) {
    return clean.replace(/(.{3})(?=.)/g, '$1 ');
  }
  return clean;
}

function showCopiedToast(title: string) {
  if (Platform.OS === 'android' && ToastAndroid?.show) {
    ToastAndroid.show(`已复制 ${title} 验证码`, ToastAndroid.SHORT);
  }
}

export function TotpScreen({
  accounts,
  bottomPadding,
  groupLabel,
  computeCode,
  onOpenAccount,
  onAddAccount,
  onImport,
  onError,
}: TotpScreenProps) {
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  const isDark = currentTheme.dark;

  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [active, setActive] = useState(
    () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  );
  const [copiedId, setCopiedId] = useState('');
  const [codes, setCodes] = useState<Record<string, TotpEntryState>>({});
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requests = useRef(new Map<string, { signature: string }>());

  const totpAccounts = useMemo(
    () =>
      accounts
        .filter(item => Boolean(item.totp && item.totp.trim()))
        .sort((a, b) => {
          const favDiff = Number(Boolean(b.favorite)) - Number(Boolean(a.favorite));
          if (favDiff !== 0) return favDiff;
          return (a.title || '').localeCompare(b.title || '', 'zh-Hans-CN');
        }),
    [accounts],
  );

  const favoriteCount = useMemo(
    () => totpAccounts.filter(item => Boolean(item.favorite)).length,
    [totpAccounts],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return totpAccounts.filter(item => {
      if (filterMode === 'favorite' && !item.favorite) return false;
      if (!q) return true;
      const group = groupLabel(item.groupId).toLowerCase();
      return (
        (item.title || '').toLowerCase().includes(q) ||
        (item.username || '').toLowerCase().includes(q) ||
        group.includes(q)
      );
    });
  }, [totpAccounts, query, filterMode, groupLabel]);

  useEffect(() => {
    if (filterMode === 'favorite' && favoriteCount === 0) {
      setFilterMode('all');
    }
  }, [filterMode, favoriteCount]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', nextState => {
      const isActive = nextState === 'active';
      setActive(isActive);
      if (isActive) {
        setNowSec(Math.floor(Date.now() / 1000));
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!active || totpAccounts.length === 0) return undefined;
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [active, totpAccounts.length]);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const current = requests.current;
    return () => current.clear();
  }, [active, totpAccounts]);

  useEffect(() => {
    if (!active) return;
    const current = requests.current;
    for (const account of totpAccounts) {
      const id = account._id;
      const signature = tokenSignature(account, nowSec);
      if (current.get(id)?.signature === signature) continue;
      const request = { signature };
      current.set(id, request);
      const publish = (code: string) => {
        if (current.get(id) !== request || signature !== tokenSignature(account, Math.floor(Date.now() / 1000))) return;
        setCodes(prev => ({ ...prev, [id]: { signature, code, error: !code } }));
      };
      const result = computeCode
        ? computeCode(account)
        : computeTotp(account.totp || '', account.totpConfig);
      result.then(value => publish(value.code), () => publish(''));
    }
  }, [active, computeCode, nowSec, totpAccounts]);

  const handleCopy = useCallback(
    async (account: VaultDoc, state: TotpEntryState) => {
      if (!state.code || state.signature !== tokenSignature(account, Math.floor(Date.now() / 1000))) return;
      try {
        await native.copy(state.code);
        feedback.light();
        setCopiedId(account._id);
        showCopiedToast(account.title || '账号');
        if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
        copiedTimerRef.current = setTimeout(() => {
          setCopiedId(prev => (prev === account._id ? '' : prev));
        }, 1600);
      } catch (err) {
        onError?.(err instanceof Error ? err.message : '验证码复制失败');
      }
    },
    [onError],
  );

  const surfaceBg = isGlass
    ? isDark
      ? 'rgba(18, 28, 46, 0.72)'
      : 'rgba(255, 255, 255, 0.8)'
    : c.surface;
  const surfaceBorder = isGlass ? c.glassStroke : c.line;

  const renderItem = useCallback(
    ({ item }: { item: VaultDoc }) => {
      const cfg = normalizeTotpConfig(item.totpConfig);
      const remaining = cfg.period - (nowSec % cfg.period);
      const progress = Math.max(0, Math.min(1, remaining / cfg.period));
      const urgent = remaining <= 5;
      const cached = codes[item._id];
      const state = cached?.signature === tokenSignature(item, nowSec) ? cached : undefined;
      const copied = copiedId === item._id;
      const accent = urgent ? c.danger : c.primary;
      const group = groupLabel(item.groupId);
      const subtitle = [item.username, group].filter(Boolean).join(' · ');
      const tone = AVATAR_TONES[getToneIndex(item.title || item._id)];
      const title = item.title || '未命名账号';

      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`复制 ${title} 验证码`}
          accessibilityHint="点击复制，长按编辑账号"
          disabled={!state}
          onPress={() => {
            if (state?.error) onOpenAccount(item);
            else if (state) handleCopy(item, state);
          }}
          onLongPress={() => {
            feedback.light();
            onOpenAccount(item);
          }}
          delayLongPress={320}
          style={({ pressed }) => [
            styles.card,
            {
              backgroundColor: surfaceBg,
              borderColor: copied ? c.primary : surfaceBorder,
            },
            !isGlass && (isDark ? styles.cardShadowDark : styles.cardShadowLight),
            pressed && styles.cardPressed,
          ]}
        >
          <View style={styles.cardTop}>
            <View
              style={[
                styles.avatar,
                { backgroundColor: isDark ? tone.darkBg : tone.lightBg },
              ]}
            >
              <Text
                style={[
                  styles.avatarText,
                  { color: isDark ? tone.darkFg : tone.lightFg },
                ]}
              >
                {getInitial(title)}
              </Text>
            </View>

            <View style={styles.cardMeta}>
              <View style={styles.titleLine}>
                <Text style={[styles.title, { color: c.ink }]} numberOfLines={1}>
                  {title}
                </Text>
                {item.favorite ? (
                  <AppIcon name="starFilled" size={12} color={isDark ? '#FBBF24' : '#B45309'} />
                ) : null}
              </View>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: c.muted }]} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>

            <View style={styles.topActions}>
              <View
                style={[
                  styles.timerPill,
                  {
                    backgroundColor: urgent
                      ? isDark
                        ? 'rgba(239, 68, 68, 0.2)'
                        : 'rgba(220, 38, 38, 0.1)'
                      : isDark
                      ? 'rgba(148, 163, 184, 0.16)'
                      : c.soft,
                  },
                ]}
              >
                <View
                  style={[
                    styles.timerDot,
                    { backgroundColor: accent },
                  ]}
                />
                <Text style={[styles.timerText, { color: accent }]}>
                  {remaining}s
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`编辑 ${title}`}
                hitSlop={10}
                onPress={e => {
                  e.stopPropagation();
                  onOpenAccount(item);
                }}
                style={({ pressed }) => [
                  styles.editBtn,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="edit" size={16} color={c.muted} />
              </Pressable>
            </View>
          </View>

          <View style={styles.codeRow}>
            {state?.error ? (
              <Text style={[styles.errorText, { color: c.danger }]}>
                密钥无效，点击编辑修正
              </Text>
            ) : (
              <Text
                style={[
                  styles.code,
                  { color: urgent ? c.danger : copied ? c.primary : c.ink },
                ]}
                selectable={false}
              >
                {state?.code ? formatCode(state.code) : '--- ---'}
              </Text>
            )}

            {state?.code ? (
              <View
                style={[
                  styles.copyChip,
                  {
                    backgroundColor: copied
                      ? isDark
                        ? 'rgba(59, 130, 246, 0.22)'
                        : 'rgba(37, 99, 235, 0.1)'
                      : isDark
                      ? 'rgba(148, 163, 184, 0.12)'
                      : c.soft,
                  },
                ]}
              >
                <AppIcon
                  name={copied ? 'check' : 'copy'}
                  size={13}
                  color={copied ? c.primary : c.muted}
                />
                <Text
                  style={[
                    styles.copyChipText,
                    { color: copied ? c.primary : c.muted },
                  ]}
                >
                  {copied ? '已复制' : '复制'}
                </Text>
              </View>
            ) : null}
          </View>

          <View
            style={[
              styles.progressTrack,
              {
                backgroundColor: isDark
                  ? 'rgba(148, 163, 184, 0.16)'
                  : 'rgba(15, 23, 42, 0.06)',
              },
            ]}
          >
            <View
              style={[
                styles.progressFill,
                {
                  width: `${progress * 100}%`,
                  backgroundColor: accent,
                },
              ]}
            />
          </View>
        </Pressable>
      );
    },
    [
      c,
      codes,
      copiedId,
      groupLabel,
      handleCopy,
      isDark,
      isGlass,
      nowSec,
      onOpenAccount,
      surfaceBg,
      surfaceBorder,
    ],
  );

  return (
    <View style={styles.container}>
      {totpAccounts.length > 0 ? (
        <View style={styles.topControls}>
          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: surfaceBg,
                borderColor: searchFocused ? c.primary : surfaceBorder,
              },
              !isGlass && (isDark ? styles.searchShadowDark : styles.searchShadowLight),
            ]}
          >
            <AppIcon
              name="search"
              size={17}
              color={searchFocused ? c.primary : c.muted}
            />
            <TextInput
              value={query}
              onChangeText={setQuery}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              placeholder="搜索验证码、账号或分组"
              placeholderTextColor={c.muted}
              style={[styles.searchInput, { color: c.ink }]}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="搜索验证码"
            />
            {query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清空搜索"
                hitSlop={8}
                onPress={() => setQuery('')}
                style={({ pressed }) => [
                  styles.clearBtn,
                  {
                    backgroundColor: isDark
                      ? 'rgba(148, 163, 184, 0.2)'
                      : c.soft,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.clearText, { color: c.ink }]}>清空</Text>
              </Pressable>
            ) : null}
          </View>

          {favoriteCount > 0 || onImport ? (
            <View style={styles.filterRow}>
              {favoriteCount > 0 ? (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`筛选全部，共 ${totpAccounts.length} 条`}
                    accessibilityState={{ selected: filterMode === 'all' }}
                    hitSlop={4}
                    onPress={() => setFilterMode('all')}
                    style={({ pressed }) => [
                      styles.filterChip,
                      {
                        backgroundColor:
                          filterMode === 'all' ? c.primary : surfaceBg,
                        borderColor:
                          filterMode === 'all' ? c.primary : surfaceBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: filterMode === 'all' ? c.onPrimary : c.muted },
                      ]}
                    >
                      全部 {totpAccounts.length}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`筛选收藏，共 ${favoriteCount} 条`}
                    accessibilityState={{ selected: filterMode === 'favorite' }}
                    hitSlop={4}
                    onPress={() => setFilterMode('favorite')}
                    style={({ pressed }) => [
                      styles.filterChip,
                      {
                        backgroundColor:
                          filterMode === 'favorite' ? c.primary : surfaceBg,
                        borderColor:
                          filterMode === 'favorite' ? c.primary : surfaceBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <AppIcon
                      name={filterMode === 'favorite' ? 'starFilled' : 'star'}
                      size={12}
                      color={filterMode === 'favorite' ? c.onPrimary : isDark ? '#FBBF24' : '#B45309'}
                    />
                    <Text
                      style={[
                        styles.filterChipText,
                        { color: filterMode === 'favorite' ? c.onPrimary : c.muted },
                      ]}
                    >
                      收藏 {favoriteCount}
                    </Text>
                  </Pressable>
                </>
              ) : null}
              {onImport ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="迁移导入验证码"
                  hitSlop={4}
                  onPress={onImport}
                  style={({ pressed }) => [
                    styles.filterChip,
                    {
                      backgroundColor: surfaceBg,
                      borderColor: surfaceBorder,
                      marginLeft: 'auto',
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <AppIcon name="plus" size={12} color={c.primary} />
                  <Text style={[styles.filterChipText, { color: c.primary }]}>
                    迁移导入
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}

      <FlatList
        data={filtered}
        keyExtractor={item => item._id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[
          styles.list,
          { paddingBottom: bottomPadding },
          filtered.length === 0 && styles.emptyList,
        ]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View
            style={[
              styles.emptyCard,
              {
                backgroundColor: surfaceBg,
                borderColor: surfaceBorder,
              },
            ]}
          >
            <View
              style={[
                styles.emptyIcon,
                {
                  backgroundColor: isDark
                    ? 'rgba(59, 130, 246, 0.16)'
                    : '#EEF5FF',
                },
              ]}
            >
              <AppIcon name="shield" size={28} color={c.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: c.ink }]}>
              {totpAccounts.length === 0 ? '还没有两步验证码' : '没有匹配的验证码'}
            </Text>
            <Text style={[styles.emptyDesc, { color: c.muted }]}>
              {totpAccounts.length === 0
                ? '在账号编辑页填入 TOTP 密钥或 otpauth 地址后，会在这里实时显示。'
                : '试试其他关键词或切换回“全部”。'}
            </Text>
            {totpAccounts.length === 0 ? (
              <View style={styles.emptyActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="新建账号"
                  onPress={onAddAccount}
                  style={({ pressed }) => [
                    styles.primaryBtn,
                    { backgroundColor: c.primary },
                    pressed && styles.pressed,
                  ]}
                >
                  <AppIcon name="plus" size={16} color={c.onPrimary} />
                  <Text style={[styles.primaryBtnText, { color: c.onPrimary }]}>
                    新建账号
                  </Text>
                </Pressable>
                {onImport ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="迁移导入验证码"
                    onPress={onImport}
                    style={({ pressed }) => [
                      styles.secondaryBtn,
                      {
                        backgroundColor: surfaceBg,
                        borderColor: surfaceBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.secondaryBtnText, { color: c.primary }]}>
                      迁移导入
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topControls: {
    paddingHorizontal: pageInset,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
    gap: 10,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  searchShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  searchShadowDark: {
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  clearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  clearText: {
    fontSize: 12,
    fontWeight: '600',
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  list: {
    paddingHorizontal: pageInset,
    paddingTop: spacing.sm,
    gap: 12,
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 12,
    gap: 12,
  },
  cardShadowLight: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.045,
    shadowRadius: 10,
    elevation: 1,
  },
  cardShadowDark: {
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 2,
  },
  cardPressed: {
    opacity: 0.84,
    transform: [{ scale: 0.992 }],
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '800',
  },
  cardMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
    flexShrink: 1,
  },
  subtitle: {
    fontSize: 12,
    lineHeight: 16,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 24,
    paddingVertical: 3,
    borderRadius: 999,
    paddingHorizontal: 9,
  },
  timerDot: {
    width: 5,
    height: 5,
    borderRadius: 999,
  },
  timerText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  editBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingLeft: 2,
  },
  code: {
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '800',
    letterSpacing: 2.5,
    fontVariant: ['tabular-nums'],
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 28,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 999,
  },
  copyChipText: {
    fontSize: 12,
    fontWeight: '600',
  },
  progressTrack: {
    height: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  emptyCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingVertical: 32,
    alignItems: 'center',
    gap: 10,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  emptyDesc: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 10,
  },
  primaryBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 12,
  },
  secondaryBtn: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 42,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 12,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.65,
  },
});
