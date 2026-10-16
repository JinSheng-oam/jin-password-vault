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
  let background = '#EEF3F8';
  let color = palette.navy;
  if (account.templateType === 'card') {
    icon = 'key';
    background = '#CCFBF1';
    color = '#0F766E';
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
    background = '#F3F6F9';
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
      <AppIcon name={icon} size={large ? 29 : 27} color={color} />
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
            <AppIcon
              name={selected ? item.selectedIcon || item.icon : item.icon}
              size={25}
              color={selected ? palette.navy : palette.muted}
            />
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
  const syncLabel = props.syncWarning
    ? props.syncText
    : props.syncing
    ? '同步中'
    : props.syncText.startsWith('已同步')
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
        styles.iconButton,
        card && styles.cardStar,
        pressed && styles.pressed,
      ]}
    >
      {props.busyFavorite === account._id ? (
        <ActivityIndicator size="small" color={palette.teal} />
      ) : (
        <AppIcon
          name={account.favorite ? 'starFilled' : 'star'}
          size={card ? 17 : 21}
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
      <View style={styles.header}>
        <Text style={styles.title}>密码库</Text>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={'查看同步状态，' + props.syncText}
            onPress={props.onSyncDetails}
            style={({ pressed }) => [styles.sync, pressed && styles.pressed]}
          >
            {props.syncing ? (
              <ActivityIndicator size="small" color={palette.teal} />
            ) : (
              <AppIcon
                name={
                  props.syncWarning
                    ? 'warning'
                    : props.syncText.startsWith('已同步')
                    ? 'check'
                    : 'cloud'
                }
                size={18}
                color={props.syncWarning ? palette.danger : palette.teal}
              />
            )}
            <Text
              numberOfLines={1}
              style={[styles.syncText, props.syncWarning && styles.warning]}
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
              <AppIcon name="shield" size={24} color={palette.teal} />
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
            <AppIcon name="lock" size={25} color={palette.navy} />
          </Pressable>
        </View>
      </View>
      <View style={styles.search}>
        <AppIcon name="search" size={23} />
        <TextInput
          accessibilityLabel="搜索账号或分组"
          placeholder="搜索账号"
          placeholderTextColor={palette.muted}
          value={props.query}
          onChangeText={props.onQueryChange}
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          importantForAutofill="no"
          style={styles.searchInput}
          returnKeyType="search"
        />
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
                <Text style={styles.sectionTitle}>常用账号</Text>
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
                        { width: Math.max(130, (width - 44) / 2) },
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
                          <AppIcon name="right" size={12} />
                        </View>
                        <Text numberOfLines={1} style={styles.shortcutUsername}>
                          {account.templateType === 'card'
                            ? (account.username
                                ? account.username.replace(/(\d{4})(?=\d)/g, '$1 ')
                                : '银行卡')
                            : account.templateType === 'note'
                            ? '安全便签'
                            : account.username || account.link || '未填写用户名'}
                        </Text>
                      </Pressable>
                      {favoriteButton(account, true)}
                    </View>
                  ))}
                </ScrollView>
              </View>
            ) : null}
            <View style={styles.listHeading}>
              <Text numberOfLines={1} style={styles.listTitle}>
                {heading}
              </Text>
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
            <AppIcon name="folder" size={38} />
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
                    ? (item.username
                        ? item.username.replace(/(\d{4})(?=\d)/g, '$1 ')
                        : '银行卡')
                    : item.templateType === 'note'
                    ? '安全便签'
                    : item.username || item.link || '未填写用户名'}
                </Text>
              </View>
            </Pressable>
            {props.onCopyUsername && item.username ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'复制账号 ' + (item.title || '') + ' 用户名'}
                onPress={() => props.onCopyUsername!(item)}
                style={({ pressed }) => [
                  styles.quickActionButton,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="copy" size={17} color={palette.muted} />
              </Pressable>
            ) : null}
            {props.onCopyPassword ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'复制账号 ' + (item.title || '') + ' 密码'}
                onPress={() => props.onCopyPassword!(item)}
                style={({ pressed }) => [
                  styles.quickActionButton,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="key" size={17} color={palette.muted} />
              </Pressable>
            ) : null}
            {props.onCopyTotp && item.totp ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'复制账号 ' + (item.title || '') + ' 动态验证码'}
                onPress={() => props.onCopyTotp!(item)}
                style={({ pressed }) => [
                  styles.quickActionButton,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="shield" size={17} color={palette.teal} />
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
              <AppIcon name="right" size={15} />
            </Pressable>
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
          <AppIcon name="plus" size={22} color="#FFFFFF" />
          <Text style={styles.addText}>新增账号</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  header: {
    paddingHorizontal: 18,
    paddingTop: 40,
    paddingBottom: 12,
    minHeight: 80,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    fontSize: 28,
    lineHeight: 38,
    fontWeight: '800',
    color: palette.ink,
    flexShrink: 0,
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
    gap: 6,
    minHeight: 44,
    flexShrink: 1,
  },
  syncText: {
    fontSize: 14,
    color: palette.muted,
    flexShrink: 1,
    maxWidth: 106,
  },
  warning: { color: palette.danger },
  iconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    marginHorizontal: 18,
    height: 46,
    borderRadius: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: palette.soft,
  },
  searchInput: {
    flex: 1,
    padding: 0,
    fontSize: 16,
    lineHeight: 24,
    color: palette.ink,
    height: '100%',
  },
  scroll: { flex: 1, backgroundColor: '#F7F9FB' },
  listContent: { paddingHorizontal: 18, backgroundColor: '#FFFFFF' },
  favoritesSection: { paddingTop: 22 },
  sectionTitle: {
    fontSize: 18,
    lineHeight: 27,
    fontWeight: '700',
    color: palette.ink,
  },
  shortcuts: { gap: 8, paddingTop: 3 },
  shortcut: {
    backgroundColor: palette.favorite,
    borderRadius: 14,
    minHeight: 110,
    overflow: 'hidden',
  },
  shortcutContent: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 9,
    gap: 0,
    minHeight: 110,
  },
  largeAvatar: { width: 38, height: 38 },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardStar: { position: 'absolute', top: 0, right: 0 },
  shortcutTitleRow: {
    marginTop: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  shortcutTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
    color: palette.ink,
    flex: 1,
  },
  shortcutUsername: { fontSize: 13, lineHeight: 18, color: '#536578' },
  listHeading: {
    marginTop: 26,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 32,
  },
  listTitle: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '700',
    color: palette.ink,
    maxWidth: '42%',
  },
  filters: { flex: 1 },
  filterContent: { gap: 6 },
  chip: {
    minWidth: 48,
    minHeight: 32,
    paddingHorizontal: 13,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.soft,
  },
  selectedChip: { backgroundColor: palette.navy },
  chipText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: palette.muted,
  },
  selectedChipText: { color: '#FFFFFF', fontWeight: '700' },
  resultCaption: {
    fontSize: 13,
    lineHeight: 20,
    color: palette.muted,
    paddingBottom: 8,
  },
  accountRow: {
    minHeight: 66,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  accountContent: {
    flex: 1,
    minHeight: 65,
    flexDirection: 'row',
    gap: 13,
    alignItems: 'center',
    paddingVertical: 9,
  },
  accountText: { flex: 1, gap: 3 },
  accountTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: palette.ink,
  },
  accountUsername: { fontSize: 14, lineHeight: 21, color: palette.muted },
  chevronButton: {
    width: 32,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  quickActionButton: {
    width: 34,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 12 },
  emptyTitle: {
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '600',
    color: palette.ink,
  },
  emptyText: {
    fontSize: 14,
    lineHeight: 22,
    color: palette.muted,
    textAlign: 'center',
  },
  addArea: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 16,
    backgroundColor: '#F7F9FB',
  },
  addButton: {
    height: 48,
    borderRadius: 10,
    backgroundColor: palette.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  addText: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '700',
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingTop: 5,
    paddingBottom: 8,
  },
  tab: {
    flex: 1,
    minHeight: 60,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  tabText: { fontSize: 12, lineHeight: 18, color: palette.muted },
  selectedTabText: { color: palette.navy, fontWeight: '700' },
  pressed: { opacity: 0.6 },
});
