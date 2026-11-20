import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  findNodeHandle,
  FlatList,
  LayoutAnimation,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  UIManager,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { VaultDoc } from '../public-types';
import { colors, radius, sizing, spacing, useTheme } from './ui/theme';
import { AppIcon } from './ui/icons';
import type { IconName } from './ui/icons';
import { feedback } from './ui/feedback';
import { AmbientBackdrop } from './ui/AmbientBackdrop';
import { DraggableGlassFab } from './ui/DraggableGlassFab';
import { LiquidGlassNavigation } from './ui/LiquidGlassNavigation';
import { QmLiquidGlassView } from './ui/QmLiquidGlassView';
import { getGlassBottomLayout } from './ui/glassLayout';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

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
  let background: string = '#EEF5FF';
  let color: string = palette.navy;
  if (account.templateType === 'card') {
    icon = 'key';
    background = '#E6F4F1';
    color = '#08735B';
  } else if (account.templateType === 'note') {
    icon = 'edit';
    background = '#FEF3C7';
    color = '#B45309';
  } else if (account.templateType === 'identity') {
    icon = 'user';
    background = '#EDE9FE';
    color = '#5B21B6';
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
      <AppIcon name={icon} size={large ? 24 : 20} color={color} />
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
  const { currentTheme, preferences } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  let insetsBottom = 0;
  try {
    const insets = useSafeAreaInsets?.();
    if (insets && typeof insets.bottom === 'number') {
      insetsBottom = insets.bottom;
    }
  } catch {
    // fallback if context is missing
  }
  const bottomInset = Math.max(insetsBottom, 8);
  const glassLayout = getGlassBottomLayout(insetsBottom);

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

  const tabList: VaultTab[] = useMemo(() => ['vault', 'groups', 'settings'], []);
  const currentIndex = Math.max(0, tabList.indexOf(tab));

  const switchTab = useCallback(
    (nextTab: VaultTab) => {
      if (nextTab !== tab) {
        try {
          LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        } catch {}
        feedback.light();
        onChange(nextTab);
      }
    },
    [tab, onChange],
  );

  const [capsuleLayout, setCapsuleLayout] = useState<{ x: number; width: number }>({
    x: 20,
    width: Math.max(240, Dimensions.get('window').width - 40),
  });

  const innerPadding = 10;
  const usableWidth = Math.max(120, capsuleLayout.width - innerPadding * 2);
  const slotWidth = usableWidth / tabList.length;
  const lensWidth = Math.max(76, slotWidth + 6);
  const lensXForIndex = useCallback(
    (index: number) =>
      innerPadding + index * slotWidth + (slotWidth - lensWidth) / 2,
    [lensWidth, slotWidth],
  );
  const lensX = useRef(new Animated.Value(lensXForIndex(currentIndex))).current;
  const [navInteracting, setNavInteracting] = useState(false);
  const pressingRef = useRef(false);
  const draggingRef = useRef(false);
  const syncInteracting = useCallback(() => {
    setNavInteracting(pressingRef.current || draggingRef.current);
  }, []);

  useEffect(() => {
    Animated.spring(lensX, {
      toValue: lensXForIndex(currentIndex),
      useNativeDriver: true,
      damping: 18,
      stiffness: 220,
      mass: 0.8,
    }).start();
  }, [currentIndex, lensX, lensXForIndex]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.1,
        onPanResponderGrant: () => {
          draggingRef.current = true;
          syncInteracting();
          feedback.light();
        },
        onPanResponderMove: (_, gestureState) => {
          const minX = lensXForIndex(0);
          const maxX = lensXForIndex(tabList.length - 1);
          const nextX = Math.max(
            minX,
            Math.min(maxX, lensXForIndex(currentIndex) + gestureState.dx),
          );
          lensX.setValue(nextX);
        },
        onPanResponderRelease: (_, gestureState) => {
          draggingRef.current = false;
          syncInteracting();
          const minX = lensXForIndex(0);
          const maxX = lensXForIndex(tabList.length - 1);
          const projected = Math.max(
            minX,
            Math.min(
              maxX,
              lensXForIndex(currentIndex) +
                gestureState.dx +
                gestureState.vx * 60,
            ),
          );
          const targetIdx = Math.max(
            0,
            Math.min(
              tabList.length - 1,
              Math.round((projected - minX) / Math.max(1, slotWidth)),
            ),
          );
          const targetTab = tabList[targetIdx];
          if (targetTab && targetTab !== tab) {
            switchTab(targetTab);
          } else {
            Animated.spring(lensX, {
              toValue: lensXForIndex(currentIndex),
              useNativeDriver: true,
              damping: 18,
              stiffness: 220,
              mass: 0.8,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          syncInteracting();
          Animated.spring(lensX, {
            toValue: lensXForIndex(currentIndex),
            useNativeDriver: true,
            damping: 18,
            stiffness: 220,
            mass: 0.8,
          }).start();
        },
      }),
    [currentIndex, lensX, lensXForIndex, slotWidth, switchTab, syncInteracting, tab, tabList],
  );

  if (isGlass) {
    const isDark = currentTheme.dark;
    const activeColor = isDark ? '#93C5FD' : '#2563EB';
    const inactiveColor = isDark ? '#CBD5E1' : '#334155';

    return (
      <LiquidGlassNavigation
        quality={preferences.glassQuality}
        dark={isDark}
        reduceTransparency={preferences.reduceTransparency}
        bottomInset={glassLayout.navBottom}
        lensX={lensX}
        lensWidth={lensWidth}
        interacting={navInteracting}
      >
        <View
          {...panResponder.panHandlers}
          onLayout={e =>
            setCapsuleLayout({
              x: e.nativeEvent.layout.x,
              width: e.nativeEvent.layout.width + innerPadding * 2,
            })
          }
          style={styles.glassTabsTouchArea}
        >
          <View style={styles.tabsRow} accessibilityRole="tablist">
            {tabs.map(item => {
              const selected = item.id === tab;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="tab"
                  accessibilityLabel={item.title}
                  accessibilityState={{ selected }}
                  onPressIn={() => {
                    pressingRef.current = true;
                    syncInteracting();
                  }}
                  onPressOut={() => {
                    pressingRef.current = false;
                    syncInteracting();
                  }}
                  onPress={() => switchTab(item.id)}
                  style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
                >
                  <View style={styles.glassIndicator}>
                    <AppIcon
                      name={selected ? item.selectedIcon || item.icon : item.icon}
                      size={20}
                      color={selected ? activeColor : inactiveColor}
                    />
                  </View>
                  <Text
                    style={[
                      styles.tabText,
                      {
                        fontSize: 11,
                        color: selected ? activeColor : inactiveColor,
                        fontWeight: selected ? '700' : '600',
                      },
                    ]}
                  >
                    {item.title}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </LiquidGlassNavigation>
    );
  }

  return (
    <View
      {...panResponder.panHandlers}
      onLayout={e =>
        setCapsuleLayout({
          x: e.nativeEvent.layout.x,
          width: e.nativeEvent.layout.width,
        })
      }
      style={[
        styles.tabs,
        {
          backgroundColor: c.surfaceElevated,
          borderColor: c.outline,
          paddingBottom: bottomInset,
        },
      ]}
    >
      <View style={styles.tabsRow} accessibilityRole="tablist">
        {tabs.map(item => {
          const selected = item.id === tab;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityLabel={item.title}
              accessibilityState={{ selected }}
              onPress={() => switchTab(item.id)}
              style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            >
              <View
                collapsable={false}
                style={[
                  styles.tabIndicator,
                  {
                    borderRadius: 16,
                    overflow: 'hidden',
                    borderWidth: selected ? 1 : 0,
                    borderColor: selected ? c.primaryContainer : 'transparent',
                    backgroundColor: selected ? c.primaryContainer : 'transparent',
                  },
                ]}
              >
                <AppIcon
                  name={selected ? item.selectedIcon || item.icon : item.icon}
                  size={22}
                  color={selected ? c.onPrimaryContainer || c.primary : c.muted}
                />
              </View>
              <Text
                style={[
                  styles.tabText,
                  selected && { color: c.primary, fontWeight: '700' },
                ]}
              >
                {item.title}
              </Text>
            </Pressable>
          );
        })}
      </View>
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
  selectedTag?: string;
  syncText: string;
  syncWarning: boolean;
  syncing: boolean;
  busyFavorite: string;
  onQueryChange: (query: string) => void;
  onGroupChange: (groupId: string) => void;
  onFavoritesChange: (value: boolean) => void;
  onTagChange?: (tag: string) => void;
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
  const { currentTheme, preferences } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  const hasCustomOrPresetBg =
    (preferences.backgroundPreset ?? 'default') !== 'default' &&
    (preferences.backgroundPreset !== 'custom' ||
      Boolean(preferences.customBackgroundUri));
  const showBackdrop = isGlass || hasCustomOrPresetBg;
  // The screen itself is hosted inside Main's SafeAreaView; the tab bar owns
  // the device bottom inset. Keep this fallback testable outside a provider.
  const glassLayout = getGlassBottomLayout(0);
  const [width, setWidth] = useState(390);
  const [searchFocused, setSearchFocused] = useState(false);
  const [topPanelHeight, setTopPanelHeight] = useState(118);
  const [searchRect, setSearchRect] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const [menuAccount, setMenuAccount] = useState<VaultDoc | null>(null);
  const backdropRef = useRef<React.ComponentRef<typeof View>>(null);
  const [backdropTag, setBackdropTag] = useState<number | undefined>(undefined);

  useEffect(() => {
    const tag = findNodeHandle(backdropRef.current);
    if (tag && tag !== backdropTag) {
      setBackdropTag(tag);
    }
  }, [backdropTag, isGlass]);

  const shortcuts = useMemo(
    () => props.summaries.filter(account => account.favorite),
    [props.summaries],
  );
  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    for (const account of props.summaries) {
      if (Array.isArray(account.tags)) {
        for (const tag of account.tags) {
          const clean = String(tag || '').trim();
          if (clean) tagSet.add(clean);
        }
      }
    }
    return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
  }, [props.summaries]);
  const showShortcuts =
    shortcuts.length > 0 &&
    !props.query.trim() &&
    !props.selectedGroup &&
    !props.favoritesOnly &&
    !props.selectedTag;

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
      hitSlop={card ? 8 : 6}
      onPress={() => {
        feedback.light();
        props.onToggleFavorite(account);
      }}
      style={({ pressed }) => [
        card ? styles.cardStar : styles.moreMenuActionButton,
        account.favorite && !card && styles.favoriteActiveBtn,
        pressed && styles.pressed,
      ]}
    >
      {props.busyFavorite === account._id ? (
        <ActivityIndicator size="small" color={palette.teal} />
      ) : (
        <AppIcon
          name={account.favorite ? 'starFilled' : 'star'}
          size={card ? 17 : 20}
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
  ) => {
    const glassAccent = currentTheme.dark ? '#3B82F6' : '#2563EB';
    const chipBg = selected
      ? isGlass
        ? glassAccent
        : c.primaryContainer
      : isGlass
      ? c.glassTint
      : c.soft;
    const chipBorder = selected
      ? isGlass
        ? glassAccent
        : c.primary
      : isGlass
      ? currentTheme.dark
        ? 'rgba(191, 219, 254, 0.28)'
        : 'rgba(148, 163, 184, 0.30)'
      : c.line;
    const chipColor = selected
      ? isGlass
        ? '#FFFFFF'
        : c.onPrimaryContainer
      : c.ink;

    return (
      <Pressable
        key={id}
        accessibilityRole="button"
        accessibilityLabel={'筛选' + label}
        accessibilityState={{ selected }}
        onPress={() => {
          feedback.light();
          action();
        }}
        hitSlop={6}
        style={({ pressed }) => [
          styles.chip,
          {
            backgroundColor: chipBg,
            borderColor: chipBorder,
            borderRadius: isGlass ? 999 : currentTheme.shape.chip,
          },
          pressed && styles.pressed,
        ]}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.chipText,
            { color: chipColor, fontWeight: selected ? '700' : '500' },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const glassOpaque = preferences.reduceTransparency || preferences.glassQuality === 'eco';
  const glassSurfaceBg = currentTheme.dark
    ? glassOpaque
      ? 'rgba(22, 34, 56, 0.94)'
      : 'rgba(22, 34, 56, 0.74)'
    : glassOpaque
    ? 'rgba(255, 255, 255, 0.94)'
    : 'rgba(255, 255, 255, 0.82)';
  const glassBorderColor = currentTheme.dark
    ? 'rgba(191, 219, 254, 0.26)'
    : 'rgba(148, 163, 184, 0.28)';

  const topPanelNode = (
    <View
      pointerEvents="box-none"
      onLayout={e => {
        const nextHeight = Math.round(e.nativeEvent.layout.height);
        if (nextHeight > 0 && nextHeight !== topPanelHeight) {
          setTopPanelHeight(nextHeight);
        }
      }}
      style={[
        styles.topPanel,
        !isGlass && {
          backgroundColor: hasCustomOrPresetBg
            ? currentTheme.dark
              ? 'rgba(18, 29, 48, 0.78)'
              : 'rgba(255, 255, 255, 0.82)'
            : c.surface,
          borderColor: c.line,
        },
        isGlass && {
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: 10,
          backgroundColor: 'transparent',
          borderBottomWidth: 0,
        },
      ]}
    >
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: c.ink }]}>密码库</Text>
          <View
            style={[
              styles.countBadge,
              isGlass && {
                backgroundColor: glassSurfaceBg,
                borderColor: glassBorderColor,
              },
            ]}
          >
            <Text style={[styles.countBadgeText, { color: c.primary }]}>
              {props.summaries.length}
            </Text>
          </View>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={'查看同步状态，' + props.syncText}
            hitSlop={6}
            onPress={props.onSyncDetails}
            style={({ pressed }) => [
              styles.syncPill,
              isGlass && {
                backgroundColor: glassSurfaceBg,
                borderColor: glassBorderColor,
              },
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
              hitSlop={6}
              onPress={props.onOpenHealthCheck}
              style={({ pressed }) => [
                styles.iconButton,
                isGlass && {
                  backgroundColor: glassSurfaceBg,
                  borderColor: glassBorderColor,
                },
                pressed && styles.pressed,
              ]}
            >
              <AppIcon name="shield" size={18} color={palette.teal} />
            </Pressable>
          ) : null}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="锁定密码库"
            hitSlop={6}
            onPress={() => {
              feedback.light();
              props.onLock();
            }}
            style={({ pressed }) => [
              styles.iconButton,
              isGlass && {
                backgroundColor: glassSurfaceBg,
                borderColor: glassBorderColor,
              },
              pressed && styles.pressed,
            ]}
          >
            <AppIcon name="lock" size={18} color={c.primary} />
          </Pressable>
        </View>
      </View>

      <View
        onLayout={e => {
          const { x, y, width: w, height: h } = e.nativeEvent.layout;
          setSearchRect(prev =>
            prev &&
            prev.x === x &&
            prev.y === y &&
            prev.width === w &&
            prev.height === h
              ? prev
              : { x, y, width: w, height: h },
          );
        }}
        style={[
          styles.search,
          {
            backgroundColor: isGlass
              ? glassOpaque
                ? glassSurfaceBg
                : searchFocused
                ? currentTheme.dark
                  ? 'rgba(22, 34, 56, 0.35)'
                  : 'rgba(255, 255, 255, 0.32)'
                : 'transparent'
              : c.surfaceVariant,
            borderColor: searchFocused
              ? isGlass
                ? currentTheme.dark
                  ? '#60A5FA'
                  : '#2563EB'
                : c.primary
              : isGlass
              ? glassBorderColor
              : c.line,
            borderRadius: isGlass ? 999 : currentTheme.shape.search,
            borderWidth: isGlass ? 1.2 : 1,
          },
          !isGlass && searchFocused && styles.searchFocused,
        ]}
      >
        <AppIcon
          name="search"
          size={18}
          color={searchFocused ? c.primary : c.muted}
        />
        <TextInput
          accessibilityLabel="搜索账号或分组"
          placeholder="搜索账号、用户名或网址…"
          placeholderTextColor={c.muted}
          value={props.query}
          onChangeText={props.onQueryChange}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setSearchFocused(false)}
          autoCorrect={false}
          autoCapitalize="none"
          autoComplete="off"
          importantForAutofill="no"
          style={[styles.searchInput, { color: c.ink }]}
          returnKeyType="search"
        />
        {props.query.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="清空搜索"
            hitSlop={8}
            onPress={() => props.onQueryChange('')}
            style={styles.clearBtn}
          >
            <Text style={styles.clearBtnText}>清空</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  return (
    <View
      collapsable={false}
      style={[
        styles.screen,
        { backgroundColor: showBackdrop ? 'transparent' : c.background },
      ]}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
    >
      {!isGlass && hasCustomOrPresetBg ? (
        <AmbientBackdrop
          isDark={currentTheme.dark}
          preset={preferences.backgroundPreset}
          customUri={preferences.customBackgroundUri}
          dimOpacity={preferences.backgroundDim}
        />
      ) : null}
      {!isGlass ? topPanelNode : null}
      {/* 采样源容器：包含环境光与滚动列表，供上方搜索栏与底部导航做真实折射采样 */}
      <View
        ref={backdropRef}
        collapsable={false}
        onLayout={() => {
          const tag = findNodeHandle(backdropRef.current);
          if (tag && tag !== backdropTag) {
            setBackdropTag(tag);
          }
        }}
        style={[
          styles.backdropHost,
          showBackdrop && { backgroundColor: 'transparent' },
        ]}
      >
      {isGlass ? (
        <AmbientBackdrop
          isDark={currentTheme.dark}
          preset={preferences.backgroundPreset}
          customUri={preferences.customBackgroundUri}
          dimOpacity={preferences.backgroundDim}
        />
      ) : null}

      {/* 列表主体 */}
      <FlatList
        data={props.accounts}
        keyExtractor={account => account._id}
        style={[styles.scroll, showBackdrop && { backgroundColor: 'transparent' }]}
        contentContainerStyle={[
          styles.listContent,
          !isGlass && { paddingTop: 10 },
          isGlass && {
            paddingTop: topPanelHeight,
            paddingBottom: glassLayout.listPaddingBottom,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={props.onRefresh}
            progressViewOffset={isGlass ? topPanelHeight : 0}
            colors={[c.primary]}
            tintColor={c.primary}
          />
        }
        initialNumToRender={15}
        maxToRenderPerBatch={15}
        windowSize={7}
        ListHeaderComponent={
          <View>
            {showShortcuts ? (
              <View style={styles.favoritesSection}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={[styles.sectionTitle, { color: c.ink }]}>常用账号</Text>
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
                        {
                          width: Math.min(220, Math.max(142, (width - 46) / 2)),
                          backgroundColor: isGlass ? glassSurfaceBg : c.surface,
                          borderColor: isGlass ? glassBorderColor : c.favoriteBorder,
                        },
                        isGlass && styles.glassCardShadow,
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
                          <Text numberOfLines={1} style={[styles.shortcutTitle, { color: c.ink }]}>
                            {account.title || '未命名账号'}
                          </Text>
                          <AppIcon
                            name="right"
                            size={12}
                            color={c.muted}
                          />
                        </View>
                        <Text numberOfLines={1} style={[styles.shortcutUsername, { color: c.muted }]}>
                          {account.templateType === 'card'
                            ? account.number
                              ? account.number.replace(/(\d{4})(?=\d)/g, '$1 ')
                              : (account as {cardLast4?: string}).cardLast4
                              ? `•••• ${(account as {cardLast4?: string}).cardLast4}`
                              : account.cardholder || '银行卡'
                            : account.templateType === 'note'
                            ? '安全便签'
                            : account.templateType === 'identity'
                            ? account.fullName || account.phone || account.email || '身份信息'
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

            {/* 分类筛选 Chips（去除了与顶栏重复的“全部账号 / N 项”标题行） */}
            <View style={styles.listHeading}>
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
                  !props.selectedGroup && !props.favoritesOnly && !props.selectedTag,
                  () => {
                    props.onGroupChange('');
                    props.onFavoritesChange(false);
                    props.onTagChange?.('');
                  },
                )}
                {chip('favorites', '收藏', props.favoritesOnly && !props.selectedTag, () => {
                  props.onGroupChange('');
                  props.onTagChange?.('');
                  props.onFavoritesChange(true);
                })}
                {props.groups.map(group =>
                  chip(
                    group._id,
                    group.name || '未命名分组',
                    props.selectedGroup === group._id &&
                      !props.favoritesOnly &&
                      !props.selectedTag,
                    () => {
                      props.onGroupChange(group._id);
                      props.onFavoritesChange(false);
                      props.onTagChange?.('');
                    },
                  ),
                )}
                {availableTags.map(tag =>
                  chip(
                    'tag:' + tag,
                    '#' + tag,
                    props.selectedTag === tag,
                    () => {
                      props.onGroupChange('');
                      props.onFavoritesChange(false);
                      props.onTagChange?.(props.selectedTag === tag ? '' : tag);
                    },
                  ),
                )}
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
          <View
            style={[
              styles.accountRow,
              {
                backgroundColor: isGlass ? glassSurfaceBg : c.surface,
                borderColor: isGlass ? glassBorderColor : c.line,
                borderRadius: isGlass ? 18 : 14,
                borderWidth: 1,
              },
              isGlass && styles.glassCardShadow,
            ]}
          >
            {/* 点击条目进入详情/编辑 */}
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
                <Text numberOfLines={1} style={[styles.accountTitle, { color: c.ink }]}>
                  {item.title || '未命名账号'}
                </Text>
                <Text numberOfLines={1} style={[styles.accountUsername, { color: c.muted }]}>
                  {item.templateType === 'card'
                    ? item.number
                      ? item.number.replace(/(\d{4})(?=\d)/g, '$1 ')
                      : (item as {cardLast4?: string}).cardLast4
                      ? `•••• ${(item as {cardLast4?: string}).cardLast4}`
                      : item.cardholder || '银行卡'
                    : item.templateType === 'note'
                    ? '安全便签'
                    : item.templateType === 'identity'
                    ? item.fullName || item.phone || item.email || '身份信息'
                    : item.username || item.link || '未填写用户名'}
                </Text>
                {Array.isArray(item.tags) && item.tags.length > 0 ? (
                  <Text numberOfLines={1} style={[styles.accountUsername, { color: c.muted, marginTop: 2 }]}>
                    {item.tags.slice(0, 3).map(t => `#${t}`).join('  ')}
                  </Text>
                ) : null}
              </View>
            </Pressable>

            {/* 行右侧操作：主操作“复制密码”突出，副操作轻量化 */}
            <View style={styles.rowActions}>
              {/* 主操作：复制密码 */}
              {props.onCopyPassword ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={'复制账号 ' + (item.title || '') + ' 密码'}
                  hitSlop={6}
                  onPress={() => {
                    feedback.light();
                    props.onCopyPassword!(item);
                  }}
                  style={({ pressed }) => [
                    styles.primaryActionBtn,
                    {
                      backgroundColor: isGlass
                        ? currentTheme.dark
                          ? 'rgba(96, 165, 250, 0.18)'
                          : 'rgba(37, 99, 235, 0.10)'
                        : c.primaryContainer,
                      borderColor: isGlass
                        ? currentTheme.dark
                          ? 'rgba(147, 197, 253, 0.28)'
                          : 'rgba(37, 99, 235, 0.20)'
                        : c.line,
                    },
                    pressed && styles.pressed,
                  ]}
                >
                  <AppIcon
                    name="copy"
                    size={17}
                    color={
                      isGlass
                        ? currentTheme.dark
                          ? '#93C5FD'
                          : '#2563EB'
                        : c.onPrimaryContainer || c.primary
                    }
                  />
                </Pressable>
              ) : null}

              {/* 更多菜单按钮（轻量无框箭头，避免双色块堆叠） */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={'账号 ' + (item.title || '') + ' 更多操作'}
                hitSlop={6}
                onPress={() => setMenuAccount(item)}
                style={({ pressed }) => [
                  styles.moreBtn,
                  pressed && styles.pressed,
                ]}
              >
                <AppIcon name="right" size={14} color={c.muted} />
              </Pressable>
            </View>
          </View>
        )}
      />
      </View>

      {/* 可拖动液态玻璃新增按钮（紧随 backdropHost 之后以便绑定全屏背景采样） */}
      <DraggableGlassFab
        label="新增账号"
        onPress={props.onAddAccount}
        isGlass={isGlass}
        isDark={currentTheme.dark}
        bottomOffset={isGlass ? glassLayout.fabBottom : 20}
        primaryColor={c.primary}
        onPrimaryColor="#FFFFFF"
        sourceViewTag={backdropTag}
      />

      {isGlass && !glassOpaque && searchRect ? (
        <QmLiquidGlassView
          glassRole="surface"
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: searchRect.x,
              top: searchRect.y,
              width: searchRect.width,
              height: searchRect.height,
              zIndex: 5,
            },
            currentTheme.dark ? styles.glassSearchShadowDark : styles.glassSearchShadow,
          ]}
          cornerRadius={24}
          refractionHeight={preferences.glassQuality === 'enhanced' ? 20 : 15}
          refractionOffset={-40}
          blurRadius={16}
          dispersion={preferences.glassQuality === 'enhanced' ? 0.55 : 0.3}
          tintAlpha={currentTheme.dark ? 0.22 : 0.24}
          tintColorRed={currentTheme.dark ? 0.06 : 1}
          tintColorGreen={currentTheme.dark ? 0.1 : 1}
          tintColorBlue={currentTheme.dark ? 0.18 : 1}
          fallbackColor={glassSurfaceBg}
        />
      ) : null}

      {isGlass ? topPanelNode : null}

      {/* 更多操作弹层 (Bottom Sheet) */}
      {menuAccount ? (
        <Modal
          visible={Boolean(menuAccount)}
          transparent
          animationType="fade"
          onRequestClose={() => setMenuAccount(null)}
        >
          <Pressable
            style={styles.modalOverlay}
            onPress={() => setMenuAccount(null)}
          >
            <Pressable style={styles.menuSheet} onPress={e => e.stopPropagation()}>
              <View style={styles.sheetHandle} />

              <View style={styles.menuHeader}>
                <AccountAvatar account={menuAccount} large />
                <View style={styles.menuHeaderText}>
                  <Text numberOfLines={1} style={styles.menuTitle}>
                    {menuAccount.title || '未命名账号'}
                  </Text>
                  <Text numberOfLines={1} style={styles.menuSubtitle}>
                    {menuAccount.username || menuAccount.link || '无额外信息'}
                  </Text>
                </View>
              </View>

              <View style={styles.menuActions}>
                {props.onCopyUsername && menuAccount.username ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      '复制账号 ' + (menuAccount.title || '') + ' 用户名'
                    }
                    onPress={() => {
                      const acc = menuAccount;
                      setMenuAccount(null);
                      feedback.light();
                      props.onCopyUsername!(acc);
                    }}
                    style={({ pressed }) => [
                      styles.menuActionRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.menuActionIcon}>
                      <AppIcon name="copy" size={18} color={palette.navy} />
                    </View>
                    <Text style={styles.menuActionLabel}>复制用户名</Text>
                  </Pressable>
                ) : null}

                {props.onCopyPassword ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      '复制账号 ' + (menuAccount.title || '') + ' 密码'
                    }
                    onPress={() => {
                      const acc = menuAccount;
                      setMenuAccount(null);
                      feedback.light();
                      props.onCopyPassword!(acc);
                    }}
                    style={({ pressed }) => [
                      styles.menuActionRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.menuActionIcon}>
                      <AppIcon name="key" size={18} color={palette.navy} />
                    </View>
                    <Text style={styles.menuActionLabel}>复制密码</Text>
                  </Pressable>
                ) : null}

                {props.onCopyTotp && menuAccount.totp ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={
                      '复制账号 ' + (menuAccount.title || '') + ' 动态验证码'
                    }
                    onPress={() => {
                      const acc = menuAccount;
                      setMenuAccount(null);
                      feedback.light();
                      props.onCopyTotp!(acc);
                    }}
                    style={({ pressed }) => [
                      styles.menuActionRow,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.menuActionIcon}>
                      <AppIcon name="shield" size={18} color={palette.teal} />
                    </View>
                    <Text style={styles.menuActionLabel}>复制动态验证码</Text>
                  </Pressable>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    (menuAccount.favorite ? '取消收藏 ' : '收藏 ') +
                    (menuAccount.title || '未命名账号')
                  }
                  onPress={() => {
                    const acc = menuAccount;
                    setMenuAccount(null);
                    feedback.light();
                    props.onToggleFavorite(acc);
                  }}
                  style={({ pressed }) => [
                    styles.menuActionRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.menuActionIcon}>
                    <AppIcon
                      name={menuAccount.favorite ? 'starFilled' : 'star'}
                      size={18}
                      color={menuAccount.favorite ? palette.teal : palette.navy}
                    />
                  </View>
                  <Text style={styles.menuActionLabel}>
                    {menuAccount.favorite ? '取消收藏' : '加入常用收藏'}
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="查看与编辑详情"
                  onPress={() => {
                    const acc = menuAccount;
                    setMenuAccount(null);
                    props.onOpenAccount(acc);
                  }}
                  style={({ pressed }) => [
                    styles.menuActionRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.menuActionIcon}>
                    <AppIcon name="edit" size={18} color={palette.navy} />
                  </View>
                  <Text style={styles.menuActionLabel}>查看与编辑详情</Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭菜单"
                onPress={() => setMenuAccount(null)}
                style={styles.menuCloseBtn}
              >
                <Text style={styles.menuCloseText}>关闭</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.bg },
  backdropHost: { flex: 1 },
  topPanel: {
    backgroundColor: palette.surface,
    paddingBottom: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: 12,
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
    fontSize: 24,
    lineHeight: 32,
    fontWeight: '800',
    color: palette.ink,
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    backgroundColor: palette.favorite,
    borderWidth: 1,
    borderColor: palette.favoriteBorder,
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
    gap: 8,
    flexShrink: 1,
  },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 34,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 17,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
    flexShrink: 1,
  },
  syncSuccess: {
    backgroundColor: palette.accentSurface,
    borderColor: palette.accentBorder,
  },
  syncWarningPill: {
    backgroundColor: palette.dangerSurface,
    borderColor: palette.dangerBorder,
  },
  syncText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.muted,
    flexShrink: 1,
    maxWidth: 108,
  },
  syncSuccessText: { color: palette.teal },
  warning: { color: palette.danger },
  iconButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    marginHorizontal: spacing.lg,
    minHeight: sizing.search,
    paddingVertical: 4,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
    overflow: 'hidden',
  },
  searchTopSheen: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    height: 1.2,
    borderRadius: 999,
  },
  glassSearchShadow: {
    shadowColor: '#1E3A8A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 2,
  },
  glassSearchShadowDark: {
    shadowColor: '#020617',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.32,
    shadowRadius: 14,
    elevation: 4,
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
    minHeight: 36,
  },
  clearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.xs,
    backgroundColor: palette.line,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.ink,
  },
  scroll: { flex: 1, backgroundColor: palette.bg },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 88, // 预留底部浮动 FAB 避让高度
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
  },
  favoritesSection: { paddingTop: 14 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 15,
    lineHeight: 22,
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
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.favoriteBorder,
    minHeight: 106,
    overflow: 'hidden',
  },
  shortcutContent: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 10,
    gap: 0,
    minHeight: 106,
  },
  largeAvatar: { width: sizing.largeAvatar, height: sizing.largeAvatar },
  avatar: {
    width: sizing.avatar,
    height: sizing.avatar,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardStar: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 32,
    height: 32,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shortcutTitleRow: {
    marginTop: 8,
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
    marginTop: 8,
    marginBottom: 8,
  },
  filters: { flexGrow: 0 },
  filterContent: { gap: 8, paddingVertical: 2 },
  chip: {
    minWidth: 46,
    minHeight: 34,
    paddingVertical: 5,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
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
  selectedChipText: { color: palette.onPrimary, fontWeight: '700' },
  resultCaption: {
    fontSize: 12,
    lineHeight: 18,
    color: palette.muted,
    paddingBottom: 6,
  },
  accountRow: {
    minHeight: 62,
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
    minHeight: 54,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    paddingVertical: 6,
  },
  accountText: { flex: 1, gap: 2 },
  accountTitle: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
    color: palette.ink,
  },
  accountUsername: { fontSize: 13, lineHeight: 18, color: palette.muted },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginLeft: 6,
  },
  primaryActionBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: palette.primary,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreBtn: {
    width: 30,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreMenuActionButton: {
    width: 36,
    height: 36,
    borderRadius: radius.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoriteActiveBtn: {
    backgroundColor: palette.accentSurface,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
    marginTop: 8,
    backgroundColor: palette.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: palette.line,
    gap: 8,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: palette.favorite,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '700',
    color: palette.ink,
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    color: palette.muted,
    textAlign: 'center',
  },
  fabContainer: {
    position: 'absolute',
    right: 20,
    bottom: 104,
    zIndex: 10,
  },
  fab: {
    minHeight: 48,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: radius.xl,
    backgroundColor: palette.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
  },
  glassFabShadow: {
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  fabText: {
    color: palette.onPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  tabs: {
    backgroundColor: palette.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    paddingTop: 8,
    paddingBottom: 8,
  },
  tabsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    width: '100%',
  },
  glassTabsTouchArea: {
    flex: 1,
    justifyContent: 'center',
  },
  glassCardShadow: {
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 0,
  },
  tab: {
    flex: 1,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  tabIndicator: {
    width: 64,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  glassIndicator: {
    width: 52,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  tabText: { fontSize: 12, lineHeight: 16, color: palette.muted },
  selectedTabText: { color: palette.primary, fontWeight: '700' },
  pressed: { opacity: 0.65 },
  modalOverlay: {
    flex: 1,
    backgroundColor: palette.scrim,
    justifyContent: 'flex-end',
  },
  menuSheet: {
    backgroundColor: palette.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    gap: spacing.md,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: radius.full,
    backgroundColor: palette.line,
    alignSelf: 'center',
    marginBottom: 4,
  },
  menuHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  menuHeaderText: {
    flex: 1,
  },
  menuTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: palette.ink,
  },
  menuSubtitle: {
    fontSize: 13,
    color: palette.muted,
    marginTop: 2,
  },
  menuActions: {
    gap: spacing.xs,
  },
  menuActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: sizing.minTouchAndroid,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
  },
  menuActionIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.xs,
    backgroundColor: palette.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuActionLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.ink,
  },
  menuCloseBtn: {
    minHeight: 44,
    backgroundColor: palette.soft,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  menuCloseText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.muted,
  },
});
