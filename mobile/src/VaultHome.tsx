import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { VaultDoc } from '../public-types';
import { colors } from './ui/theme';
import { AppIcon } from './ui/icons';
import type { IconName } from './ui/icons';

const palette = { ...colors, navy: colors.primary, teal: colors.accent };
export type VaultTab = 'vault' | 'groups' | 'settings' | 'conflicts';

function AccountAvatar({
  account,
  large = false,
}: {
  account: VaultDoc;
  large?: boolean;
}) {
  const title = (account.title || '').toLowerCase();
  let host = '';
  try {
    host = new URL(account.link || '').hostname.toLowerCase();
  } catch (_) {}
  let icon: IconName = 'user';
  let background = '#EEF5FF';
  let color = palette.navy;
  if (account.templateType === 'card') {
    icon = 'key';
    background = '#E6F4F1';
    color = '#08735B';
  } else if (account.templateType === 'note') {
    icon = 'edit';
    background = '#FEF3C7';
    color = '#B45309';
  } else if (
    host === 'github.com' ||
    host.endsWith('.github.com') ||
    title === 'github'
  ) {
    icon = 'github';
    background = '#171717';
    color = '#FFFFFF';
  } else if (
    host === 'notion.so' ||
    host.endsWith('.notion.so') ||
    title === 'notion'
  ) {
    icon = 'notion';
    background = '#F1F5F9';
    color = '#171717';
  } else if (/邮箱|邮件|mail/.test(title)) {
    icon = 'mail';
    background = '#1685FF';
    color = '#FFFFFF';
  } else if (/nas|服务器/.test(title)) {
    icon = 'server';
    background = palette.navy;
    color = '#FFFFFF';
  }
  return (
    <View
      style={[
        styles.avatar,
        large && styles.largeAvatar,
        { backgroundColor: background },
      ]}
    >
      <AppIcon name={icon} size={large ? 24 : 22} color={color} />
    </View>
  );
}

export function VaultTabs({
  tab,
  onChange,
}: {
  tab: VaultTab;
  onChange: (tab: VaultTab) => void;
}) {
  const tabs: {
    id: VaultTab;
    title: string;
    icon: IconName;
    selectedIcon?: IconName;
  }[] = [
    { id: 'vault', title: '密码库', icon: 'home', selectedIcon: 'homeFilled' },
    { id: 'groups', title: '分组', icon: 'folder' },
    { id: 'settings', title: '设置', icon: 'settings' },
  ];
  return (
    <View style={styles.tabs}>
      {tabs.map(item => {
        const selected = item.id === tab;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="tab"
            accessibilityLabel={item.title}
            accessibilityState={{ selected }}
            onPress={() => onChange(item.id)}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
          >
            <View style={[styles.tabPill, selected && styles.selectedTabPill]}>
              <AppIcon
                name={selected ? item.selectedIcon || item.icon : item.icon}
                size={21}
                color={selected ? palette.navy : palette.muted}
              />
            </View>
            <Text style={[styles.tabText, selected && styles.selectedTabText]}>
              {item.title}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export interface VaultHomeProps {
  accounts: VaultDoc[];
  summaries: VaultDoc[];
  groups: VaultDoc[];
  query: string;
  selectedGroup: string;
  favoritesOnly: boolean;
  syncText: string;
  syncWarning: boolean;
  syncing: boolean;
  busyFavorite: string;
  onQueryChange: (query: string) => void;
  onGroupChange: (groupId: string) => void;
  onFavoritesChange: (value: boolean) => void;
  onOpenAccount: (account: VaultDoc) => void;
  onToggleFavorite: (account: VaultDoc) => void;
  onAddAccount: () => void;
  onLock: () => void;
  onSyncDetails: () => void;
  onRefresh: () => void;
  groupLabel: (group: VaultDoc) => string;
  onCopyUsername?: (account: VaultDoc) => void;
  onCopyPassword?: (account: VaultDoc) => void;
  onCopyTotp?: (account: VaultDoc) => void;
  onOpenHealthCheck?: () => void;
}

export function VaultHome(props: VaultHomeProps) {
  const [width, setWidth] = useState(390);
  const [searchFocused, setSearchFocused] = useState(false);
  const shortcuts = useMemo(
    () => props.summaries.filter(account => account.favorite),
    [props.summaries],
  );
  const showShortcuts =
    shortcuts.length > 0 &&
    !props.query.trim() &&
    !props.selectedGroup &&
    !props.favoritesOnly;
  const selectedGroup = props.groups.find(
    group => group._id === props.selectedGroup,
  );
  const heading = props.favoritesOnly
    ? '收藏账号'
    : selectedGroup
    ? props.groupLabel(selectedGroup)
    : '全部账号';
  const syncSynced = !props.syncWarning && props.syncText.startsWith('已同步');
  const syncLabel = props.syncWarning
    ? props.syncText
    : props.syncing
    ? '同步中'
    : syncSynced
    ? '已同步'
    : props.syncText;
  const favoriteButton = (account: VaultDoc, card = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        (account.favorite ? '取消收藏 ' : '收藏 ') +
        (account.title || '未命名账号')
      }
      accessibilityState={{
        selected: !!account.favorite,
        disabled: props.busyFavorite !== '',
      }}
      disabled={props.busyFavorite !== ''}
      onPress={() => props.onToggleFavorite(account)}
      style={({ pressed }) => [
        card ? styles.cardStar : styles.quickActionButton,
        account.favorite && !card && styles.favoriteActiveBtn,
        pressed && styles.pressed,
      ]}
    >
      {props.busyFavorite === account._id ? (
        <ActivityIndicator size="small" color={palette.teal} />
      ) : (
        <AppIcon
          name={account.favorite ? 'starFilled' : 'star'}
          size={card ? 17 : 18}
          color={account.favorite ? palette.teal : palette.muted}
        />
      )}
    </Pressable>
  );
  const chip = (
    id: string,
    label: string,
    selected: boolean,
    action: () => void,
  ) => (
    <Pressable
      key={id}
      accessibilityRole="button"
      accessibilityLabel={'筛选' + label}
      accessibilityState={{ selected }}
      onPress={action}
      hitSlop={6}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.selectedChip,
        pressed && styles.pressed,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[styles.chipText, selected && styles.selectedChipText]}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View
      style={styles.screen}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
    >
      <View style={styles.topPanel}>
        <View style={styles.header}>
          <View style={styles.titleRow}>
            <Text style={styles.title}>密码库</Text>
            <View style={styles.countBadge}>
              <Text style={styles.countBadgeText}>
                {props.summaries.length}
              </Text>
            </View>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'查看同步状态，' + props.syncText}
              onPress={props.onSyncDetails}
              style={({ pressed }) => [
                styles.sync,
                syncSynced && styles.syncSuccess,
                props.syncWarning && styles.syncWarningPill,
                pressed && styles.pressed,
              ]}
            >
              {props.syncing ? (
                <ActivityIndicator size="small" color={palette.teal} />
              ) : (
                <AppIcon
                  name={
                    props.syncWarning
                      ? 'warning'
                      : syncSynced
                      ? 'check'
                      : 'cloud'
                  }
                  size={15}
                  color={props.syncWarning ? palette.danger : palette.teal}
                />
              )}
              <Text
                numberOfLines={1}
                style={[
                  styles.syncText,
                  syncSynced && styles.syncSuccessText,
                  props.syncWarning && styles.warning,
                ]}
              >
                {syncLabel}
              </Text>
            </Pressable>
            {props.onOpenHealthCheck ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="密码安全与健康检查"
                onPress={props.onOpenHealthCheck}
                style={({ pressed }) => [
                  styles.iconButton,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="shield" size={20} color={palette.teal} />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="锁定密码库"
              onPress={props.onLock}
              style={({ pressed }) => [
                styles.iconButton,
                pressed && styles.pressed,
              ]}
            >
              <AppIcon name="lock" size={20} color={palette.navy} />
            </Pressable>
          </View>
        </View>
        <View style={[styles.search, searchFocused && styles.searchFocused]}>
          <AppIcon
            name="search"
            size={19}
            color={searchFocused ? palette.navy : palette.muted}
          />
          <TextInput
            accessibilityLabel="搜索账号或分组"
            placeholder="搜索账号、用户名、网址或分组…"
            placeholderTextColor={palette.muted}
            value={props.query}
            onChangeText={props.onQueryChange}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            autoCorrect={false}
            autoCapitalize="none"
            autoComplete="off"
            importantForAutofill="no"
            style={styles.searchInput}
            returnKeyType="search"
          />
          {props.query.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="清空搜索"
              onPress={() => props.onQueryChange('')}
              style={styles.clearBtn}
            >
              <Text style={styles.clearBtnText}>清空</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <FlatList
        data={props.accounts}
        keyExtractor={account => account._id}
        style={styles.scroll}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={props.syncing}
        onRefresh={props.onRefresh}
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        windowSize={7}
        ListHeaderComponent={
          <View>
            {showShortcuts ? (
              <View style={styles.favoritesSection}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionTitle}>常用账号</Text>
                  <Text style={styles.sectionMeta}>
                    {shortcuts.length} 个收藏
                  </Text>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.shortcuts}
                  keyboardShouldPersistTaps="handled"
                >
                  {shortcuts.map(account => (
                    <View
                      key={account._id}
                      style={[
                        styles.shortcut,
                        { width: Math.max(142, (width - 46) / 2) },
                      ]}
                    >
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          '打开常用账号 ' + (account.title || '未命名账号')
                        }
                        onPress={() => props.onOpenAccount(account)}
                        style={({ pressed }) => [
                          styles.shortcutContent,
                          pressed && styles.pressed,
                        ]}
                      >
                        <AccountAvatar account={account} large />
                        <View style={styles.shortcutTitleRow}>
                          <Text numberOfLines={1} style={styles.shortcutTitle}>
                            {account.title || '未命名账号'}
                          </Text>
                          <AppIcon
                            name="right"
                            size={12}
                            color={palette.muted}
                          />
                        </View>
                        <Text numberOfLines={1} style={styles.shortcutUsername}>
                          {account.templateType === 'card'
                            ? account.username
                              ? account.username.replace(
                                  /(\d{4})(?=\d)/g,
                                  '$1 ',
                                )
                              : '银行卡'
                            : account.templateType === 'note'
                            ? '安全便签'
                            : account.username ||
                              account.link ||
                              '未填写用户名'}
                        </Text>
                      </Pressable>
                      {favoriteButton(account, true)}
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}
            <View style={styles.listHeading}>
              <View style={styles.listTitleBar}>
                <Text numberOfLines={1} style={styles.listTitle}>
                  {heading}
                </Text>
                <Text style={styles.listCountText}>
                  {props.accounts.length} 项
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.filters}
                contentContainerStyle={styles.filterContent}
                keyboardShouldPersistTaps="handled"
              >
                {chip(
                  'all',
                  '全部',
                  !props.selectedGroup && !props.favoritesOnly,
                  () => {
                    props.onGroupChange('');
                    props.onFavoritesChange(false);
                  },
                )}
                {props.groups.map(group =>
                  chip(
                    group._id,
                    group.name || '未命名分组',
                    props.selectedGroup === group._id && !props.favoritesOnly,
                    () => {
                      props.onGroupChange(group._id);
                      props.onFavoritesChange(false);
                    },
                  ),
                )}
                {chip('favorites', '收藏', props.favoritesOnly, () => {
                  props.onGroupChange('');
                  props.onFavoritesChange(true);
                })}
              </ScrollView>
            </View>
            {props.query.trim() ? (
              <Text style={styles.resultCaption}>
                找到 {props.accounts.length} 个账号
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={styles.emptyIconWrap}>
              <AppIcon name="folder" size={32} color={palette.navy} />
            </View>
            <Text style={styles.emptyTitle}>
              {props.query.trim()
                ? '没有找到账号'
                : props.favoritesOnly
                ? '还没有收藏账号'
                : '这里还没有账号'}
            </Text>
            <Text style={styles.emptyText}>
              {props.query.trim()
                ? '试试名称、用户名、网址或分组。'
                : props.favoritesOnly
                ? '点击账号旁的星标，添加到常用账号。'
                : '新增账号，或从电脑同步。'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.accountRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={'查看账号 ' + (item.title || '未命名账号')}
              onPress={() => props.onOpenAccount(item)}
              style={({ pressed }) => [
                styles.accountContent,
                pressed && styles.pressed,
              ]}
            >
              <AccountAvatar account={item} />
              <View style={styles.accountText}>
                <Text numberOfLines={1} style={styles.accountTitle}>
                  {item.title || '未命名账号'}
                </Text>
                <Text numberOfLines={1} style={styles.accountUsername}>
                  {item.templateType === 'card'
                    ? item.username
                      ? item.username.replace(/(\d{4})(?=\d)/g, '$1 ')
                      : '银行卡'
                    : item.templateType === 'note'
                    ? '安全便签'
                    : item.username || item.link || '未填写用户名'}
                </Text>
              </View>
            </Pressable>
            <View style={styles.rowActions}>
              {props.onCopyUsername && item.username ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    '复制账号 ' + (item.title || '') + ' 用户名'
                  }
                  onPress={() => props.onCopyUsername!(item)}
                  style={({ pressed }) => [
                    styles.quickActionButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppIcon name="copy" size={16} color={palette.navy} />
                </Pressable>
              ) : null}
              {props.onCopyPassword ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    '复制账号 ' + (item.title || '') + ' 密码'
                  }
                  onPress={() => props.onCopyPassword!(item)}
                  style={({ pressed }) => [
                    styles.quickActionButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppIcon name="key" size={16} color={palette.navy} />
                </Pressable>
              ) : null}
              {props.onCopyTotp && item.totp ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    '复制账号 ' + (item.title || '') + ' 动态验证码'
                  }
                  onPress={() => props.onCopyTotp!(item)}
                  style={({ pressed }) => [
                    styles.quickActionButton,
                    styles.totpActionBtn,
                    pressed && styles.pressed,
                  ]}
                >
                  <AppIcon name="shield" size={16} color={palette.teal} />
                </Pressable>
              ) : null}
              {favoriteButton(item)}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  '打开账号详情 ' + (item.title || '未命名账号')
                }
                onPress={() => props.onOpenAccount(item)}
                style={({ pressed }) => [
                  styles.chevronButton,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="right" size={14} color={palette.muted} />
              </Pressable>
            </View>
          </View>
        )}
      />
      <View style={styles.addArea}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="新增账号"
          onPress={props.onAddAccount}
          style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
        >
          <AppIcon name="plus" size={20} color="#FFFFFF" />
          <Text style={styles.addText}>新增账号</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  topPanel: {
    backgroundColor: palette.surface,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  title: {
    fontSize: 25,
    lineHeight: 33,
    fontWeight: '800',
    color: palette.ink,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: palette.favorite,
    borderWidth: 1,
    borderColor: '#DCE7F9',
  },
  countBadgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: palette.navy,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  sync: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
    flexShrink: 1,
  },
  syncSuccess: {
    backgroundColor: palette.accentSurface,
    borderColor: '#A7F3D0',
  },
  syncWarningPill: {
    backgroundColor: palette.dangerSurface,
    borderColor: '#FECDCA',
  },
  syncText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
    flexShrink: 1,
    maxWidth: 102,
  },
  syncSuccessText: { color: palette.teal },
  warning: { color: palette.danger },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    marginHorizontal: 18,
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
  },
  searchFocused: {
    backgroundColor: palette.surface,
    borderColor: palette.navy,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    fontSize: 15,
    lineHeight: 22,
    color: palette.ink,
    height: '100%',
  },
  clearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: palette.line,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  scroll: { flex: 1, backgroundColor: palette.bg },
  listContent: { paddingHorizontal: 18, paddingBottom: 18 },
  favoritesSection: { paddingTop: 16 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '700',
    color: palette.ink,
  },
  sectionMeta: {
    fontSize: 12,
    color: palette.muted,
    fontWeight: '500',
  },
  shortcuts: { gap: 10, paddingBottom: 2 },
  shortcut: {
    backgroundColor: palette.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#DCE7F9',
    minHeight: 108,
    overflow: 'hidden',
  },
  shortcutContent: {
    paddingHorizontal: 13,
    paddingTop: 13,
    paddingBottom: 11,
    gap: 0,
    minHeight: 108,
  },
  largeAvatar: { width: 38, height: 38 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardStar: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 32,
    height: 32,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutTitleRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  shortcutTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: palette.ink,
    flex: 1,
  },
  shortcutUsername: {
    fontSize: 12,
    lineHeight: 18,
    color: palette.muted,
    marginTop: 2,
  },
  listHeading: {
    marginTop: 18,
    marginBottom: 10,
    gap: 10,
  },
  listTitleBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  listTitle: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '700',
    color: palette.ink,
    flex: 1,
  },
  listCountText: {
    fontSize: 12,
    color: palette.muted,
    fontWeight: '600',
  },
  filters: { flexGrow: 0 },
  filterContent: { gap: 8 },
  chip: {
    minWidth: 52,
    height: 33,
    paddingHorizontal: 13,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.surface,
  },
  selectedChip: {
    backgroundColor: palette.navy,
    borderColor: palette.navy,
  },
  chipText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: palette.muted,
  },
  selectedChipText: { color: '#FFFFFF', fontWeight: '700' },
  resultCaption: {
    fontSize: 12,
    lineHeight: 18,
    color: palette.muted,
    paddingBottom: 8,
  },
  accountRow: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.line,
    paddingLeft: 12,
    paddingRight: 8,
    marginBottom: 8,
  },
  accountContent: {
    flex: 1,
    minHeight: 62,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    paddingVertical: 10,
  },
  accountText: { flex: 1, gap: 2 },
  accountTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: palette.ink,
  },
  accountUsername: { fontSize: 13, lineHeight: 19, color: palette.muted },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 4,
  },
  chevronButton: {
    width: 24,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickActionButton: {
    width: 33,
    height: 33,
    borderRadius: 9,
    backgroundColor: palette.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totpActionBtn: {
    backgroundColor: palette.accentSurface,
  },
  favoriteActiveBtn: {
    backgroundColor: palette.accentSurface,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 42,
    paddingHorizontal: 20,
    marginTop: 8,
    backgroundColor: palette.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: palette.line,
    gap: 10,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: palette.favorite,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    color: palette.ink,
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 20,
    color: palette.muted,
    textAlign: 'center',
  },
  addArea: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 10,
    backgroundColor: palette.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  addButton: {
    height: 46,
    borderRadius: 12,
    backgroundColor: palette.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  addText: {
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '700',
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: palette.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    paddingTop: 6,
    paddingBottom: 8,
  },
  tab: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabPill: {
    width: 52,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedTabPill: {
    backgroundColor: palette.favorite,
  },
  tabText: { fontSize: 12, lineHeight: 16, color: palette.muted },
  selectedTabText: { color: palette.navy, fontWeight: '700' },
  pressed: { opacity: 0.6 },
});
