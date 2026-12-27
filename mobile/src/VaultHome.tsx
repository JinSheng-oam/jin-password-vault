import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  findNodeHandle,
  FlatList,
  Modal,
  PanResponder,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import type { VaultDoc } from '../public-types';
import { colors as fallbackColors, radius, sizing, spacing, useTheme } from './ui/theme';

const FallbackInsetsContext = React.createContext<{ bottom?: number } | null>(null);
const SafeInsetsContext = SafeAreaInsetsContext ?? FallbackInsetsContext;
import { AppIcon } from './ui/icons';
import type { IconName } from './ui/icons';
import { feedback } from './ui/feedback';
import { AmbientBackdrop } from './ui/AmbientBackdrop';
import { DraggableGlassFab } from './ui/DraggableGlassFab';
import { LiquidGlassNavigation } from './ui/LiquidGlassNavigation';
import { QmLiquidGlassView } from './ui/QmLiquidGlassView';
import { PrismCard, PrismChip, PrismText, usePrismTheme } from './prism';
import { getGlassBottomLayout } from './ui/glassLayout';

export type VaultTab = 'vault' | 'totp' | 'groups' | 'settings' | 'conflicts';

const URL_HOST_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#:]+)/;
const AccountAvatar = React.memo(function AccountAvatar({
  account,
  large = false,
}: {
  account: VaultDoc;
  large?: boolean;
}) {
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isDark = currentTheme.dark;
  const title = (account.title || '').toLowerCase();
  const linkMatch = account.link ? URL_HOST_REGEX.exec(account.link) : null;
  const host = linkMatch ? linkMatch[1].toLowerCase() : '';
  let icon: IconName = 'user';
  let background: string = isDark ? 'rgba(96, 165, 250, 0.18)' : c.favorite;
  let color: string = c.primary;
  let borderColor: string | undefined;
  if (account.templateType === 'card') {
    icon = 'key';
    background = isDark ? 'rgba(45, 212, 191, 0.18)' : '#E6F4F1';
    color = isDark ? '#5EEAD4' : '#08735B';
  } else if (account.templateType === 'note') {
    icon = 'edit';
    background = isDark ? 'rgba(251, 191, 36, 0.2)' : '#FEF3C7';
    color = isDark ? '#FCD34D' : '#B45309';
  } else if (account.templateType === 'identity') {
    icon = 'user';
    background = isDark ? 'rgba(167, 139, 250, 0.2)' : '#EDE9FE';
    color = isDark ? '#C4B5FD' : '#5B21B6';
  } else if (
    host === 'github.com' ||
    host.endsWith('.github.com') ||
    title === 'github'
  ) {
    icon = 'github';
    background = isDark ? '#E2E8F0' : '#171717';
    color = isDark ? '#0F172A' : '#FFFFFF';
    borderColor = isDark ? 'rgba(255, 255, 255, 0.12)' : undefined;
  } else if (
    host === 'notion.so' ||
    host.endsWith('.notion.so') ||
    title === 'notion'
  ) {
    icon = 'notion';
    background = isDark ? '#F1F5F9' : '#F1F5F9';
    color = '#171717';
  } else if (/邮箱|邮件|mail/.test(title)) {
    icon = 'mail';
    background = isDark ? '#2563EB' : '#1685FF';
    color = '#FFFFFF';
  } else if (/nas|服务器/.test(title)) {
    icon = 'server';
    background = c.primary;
    color = c.onPrimary;
  }
  return (
    <View
      style={[
        styles.avatar,
        large && styles.largeAvatar,
        {
          backgroundColor: background,
          borderWidth: borderColor ? 1 : 0,
          borderColor,
        },
      ]}
    >
      <AppIcon name={icon} size={large ? 24 : 20} color={color} />
    </View>
  );
});

export function VaultTabs({
  tab,
  onChange,
}: {
  tab: VaultTab;
  onChange: (tab: VaultTab) => void;
}) {
  const { currentTheme, preferences } = useTheme();
  const windowDims = useWindowDimensions();
  const insets = useContext(SafeInsetsContext);
  const insetsBottom = insets?.bottom ?? 0;
  const glassLayout = getGlassBottomLayout(insetsBottom);

  const tabs: {
    id: VaultTab;
    title: string;
    icon: IconName;
    selectedIcon?: IconName;
  }[] = [
    { id: 'vault', title: '密码库', icon: 'home', selectedIcon: 'homeFilled' },
    { id: 'totp', title: '验证码', icon: 'shield' },
    { id: 'groups', title: '分组', icon: 'folder' },
    { id: 'settings', title: '设置', icon: 'settings' },
  ];

  const tabList: VaultTab[] = useMemo(() => ['vault', 'totp', 'groups', 'settings'], []);
  const rawIndex = tabList.indexOf(tab);
  const hasActiveTab = rawIndex >= 0;
  const currentIndex = Math.max(0, rawIndex);

  const switchTab = useCallback(
    (nextTab: VaultTab, options?: { silent?: boolean }) => {
      if (nextTab !== tab) {
        if (!options?.silent) feedback.light();
        React.startTransition(() => onChange(nextTab));
      }
    },
    [tab, onChange],
  );

  const [capsuleLayout, setCapsuleLayout] = useState<{ x: number; width: number }>({
    x: 20,
    width: Math.max(240, windowDims.width - 40),
  });

  const innerPadding = 10;
  const usableWidth = Math.max(120, capsuleLayout.width - innerPadding * 2);
  const slotWidth = usableWidth / tabList.length;
  const lensWidth = Math.max(64, slotWidth + 4);
  const lensXForIndex = useCallback(
    (index: number) =>
      innerPadding + index * slotWidth + (slotWidth - lensWidth) / 2,
    [lensWidth, slotWidth],
  );
  const lensX = useRef(new Animated.Value(lensXForIndex(currentIndex))).current;
  const lensStretch = useRef(new Animated.Value(0)).current;
  const rimLagX = useRef(new Animated.Value(0)).current;
  const snappedIndex = useRef<number | null>(null);
  const dragHoverIndexRef = useRef<number>(currentIndex);
  const pressStartIndexRef = useRef<number | null>(null);
  const dragOriginIndexRef = useRef<number>(currentIndex);
  const lastDragXRef = useRef<number>(lensXForIndex(currentIndex));
  const smoothVxRef = useRef<number>(0);
  const idleSettleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduceMotion = !currentTheme.motion.springEnabled;
  const [navInteracting, setNavInteracting] = useState(false);
  const pressingRef = useRef(false);
  const draggingRef = useRef(false);
  const syncInteracting = useCallback(() => {
    setNavInteracting(pressingRef.current || draggingRef.current);
  }, []);

  const clearSettleTimer = useCallback(() => {
    if (idleSettleTimerRef.current) {
      clearTimeout(idleSettleTimerRef.current);
      idleSettleTimerRef.current = null;
    }
  }, []);

  const settleRim = useCallback(() => {
    clearSettleTimer();
    smoothVxRef.current = 0;
    if (reduceMotion) {
      lensStretch.setValue(0);
      rimLagX.setValue(0);
      return;
    }
    Animated.spring(lensStretch, {
      toValue: 0,
      damping: 7.5,
      stiffness: 250,
      mass: 0.52,
      useNativeDriver: true,
    }).start();
    Animated.spring(rimLagX, {
      toValue: 0,
      damping: 8,
      stiffness: 240,
      mass: 0.52,
      useNativeDriver: true,
    }).start();
  }, [clearSettleTimer, lensStretch, reduceMotion, rimLagX]);

  useEffect(() => clearSettleTimer, [clearSettleTimer]);

  const snapTo = useCallback(
    (index: number, velocity = 0) => {
      clearSettleTimer();
      if (reduceMotion) {
        lensStretch.setValue(0);
        rimLagX.setValue(0);
        Animated.timing(lensX, {
          toValue: lensXForIndex(index),
          useNativeDriver: true,
          duration: 120,
          easing: Easing.out(Easing.cubic),
        }).start();
        return;
      }
      Animated.spring(lensX, {
        toValue: lensXForIndex(index),
        velocity: Math.max(-2.6, Math.min(2.6, velocity)),
        useNativeDriver: true,
        damping: 16,
        stiffness: 260,
        mass: 0.72,
      }).start();
      settleRim();
    },
    [clearSettleTimer, lensStretch, lensX, lensXForIndex, reduceMotion, rimLagX, settleRim],
  );

  useEffect(() => {
    if (snappedIndex.current !== currentIndex) {
      snapTo(currentIndex, 0);
    }
    dragHoverIndexRef.current = currentIndex;
    snappedIndex.current = null;
  }, [currentIndex, snapTo]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_, gestureState) =>
          Math.abs(gestureState.dx) > 4 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 0.85,
        onMoveShouldSetPanResponderCapture: (_, gestureState) =>
          Math.abs(gestureState.dx) > 4 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 0.85,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          const originIdx =
            pressStartIndexRef.current !== null
              ? pressStartIndexRef.current
              : currentIndex;
          dragOriginIndexRef.current = originIdx;
          snappedIndex.current = null;
          dragHoverIndexRef.current = originIdx;
          lastDragXRef.current = lensXForIndex(originIdx);
          smoothVxRef.current = 0;
          clearSettleTimer();
          lensX.stopAnimation();
          lensStretch.stopAnimation();
          rimLagX.stopAnimation();
          if (originIdx !== currentIndex) {
            lensX.setValue(lensXForIndex(originIdx));
          }
          draggingRef.current = true;
          syncInteracting();
        },
        onPanResponderMove: (_, gestureState) => {
          const minX = lensXForIndex(0);
          const maxX = lensXForIndex(tabList.length - 1);
          const rawX = lensXForIndex(dragOriginIndexRef.current) + gestureState.dx;
          const clampedX = Math.max(minX, Math.min(maxX, rawX));
          const edgePull = rawX - clampedX;
          const nextX = reduceMotion
            ? clampedX
            : clampedX + edgePull * 0.18;
          lensX.setValue(nextX);
          if (!reduceMotion) {
            const stepDx = nextX - lastDragXRef.current;
            lastDragXRef.current = nextX;
            const instantSpeed = gestureState.vx * 0.6 + (stepDx / 16) * 0.4;
            smoothVxRef.current = smoothVxRef.current * 0.55 + instantSpeed * 0.45;
            const speed = Math.abs(smoothVxRef.current);
            const edgeElastic = Math.min(0.08, Math.abs(edgePull) * 0.0022);
            const stretch = Math.min(0.16, Math.max(0.02, speed * 0.15 + edgeElastic));
            const lag = Math.max(-7, Math.min(7, -smoothVxRef.current * 6.5 - edgePull * 0.1));
            lensStretch.setValue(stretch);
            rimLagX.setValue(lag);
            clearSettleTimer();
            idleSettleTimerRef.current = setTimeout(settleRim, 55);
          }
          // Hysteresis around slot midpoints prevents rapid chatter when hovering near a border.
          const pos = (clampedX - minX) / Math.max(1, slotWidth);
          const prevIdx = dragHoverIndexRef.current;
          const delta = pos - prevIdx;
          let hoverIdx = prevIdx;
          if (delta > 0.62) {
            hoverIdx = Math.min(tabList.length - 1, Math.round(pos));
          } else if (delta < -0.62) {
            hoverIdx = Math.max(0, Math.round(pos));
          }
          if (hoverIdx !== prevIdx) {
            dragHoverIndexRef.current = hoverIdx;
            feedback.tick();
          }
        },
        onPanResponderRelease: (_, gestureState) => {
          pressingRef.current = false;
          draggingRef.current = false;
          pressStartIndexRef.current = null;
          smoothVxRef.current = 0;
          syncInteracting();
          const minX = lensXForIndex(0);
          const maxX = lensXForIndex(tabList.length - 1);
          const projected = Math.max(
            minX,
            Math.min(
              maxX,
              lensXForIndex(dragOriginIndexRef.current) +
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
          snapTo(targetIdx, gestureState.vx);
          if (targetTab && targetTab !== tab) {
            snappedIndex.current = targetIdx;
            switchTab(targetTab, { silent: true });
          }
        },
        onPanResponderTerminate: () => {
          pressingRef.current = false;
          draggingRef.current = false;
          pressStartIndexRef.current = null;
          smoothVxRef.current = 0;
          syncInteracting();
          snapTo(currentIndex, 0);
        },
      }),
    [
      clearSettleTimer,
      currentIndex,
      lensStretch,
      lensX,
      lensXForIndex,
      reduceMotion,
      rimLagX,
      settleRim,
      slotWidth,
      snapTo,
      switchTab,
      syncInteracting,
      tab,
      tabList,
    ],
  );

  {
    const isDark = currentTheme.dark;
    const activeColor = isDark ? '#93C5FD' : '#2563EB';
    const inactiveColor = isDark ? '#CBD5E1' : '#334155';

    const glass = currentTheme.id === 'liquid-glass';
    const c = currentTheme.colors;
    const content = (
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
            {tabs.map((item, idx) => {
              const selected = item.id === tab;
              const color = glass
                ? (selected ? activeColor : inactiveColor)
                : (selected ? c.onPrimaryContainer : c.muted);
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="tab"
                  accessibilityLabel={item.title}
                  accessibilityState={{ selected }}
                  onPressIn={() => {
                    pressStartIndexRef.current = idx;
                    pressingRef.current = true;
                    syncInteracting();
                  }}
                  onPressOut={() => {
                    if (!draggingRef.current) {
                      pressStartIndexRef.current = null;
                    }
                    pressingRef.current = false;
                    syncInteracting();
                  }}
                  onPress={() => switchTab(item.id)}
                  style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
                >
                  <View style={glass ? styles.glassIndicator : styles.tabIndicator}>
                    {!glass && selected && (
                      <View
                        pointerEvents="none"
                        collapsable={false}
                        style={[styles.materialPill, { backgroundColor: c.primaryContainer }]}
                      />
                    )}
                    <AppIcon
                      name={selected ? item.selectedIcon || item.icon : item.icon}
                      size={glass ? 20 : 22}
                      color={color}
                    />
                  </View>
                  <Text
                    style={[
                      styles.tabText,
                      {
                        fontSize: glass ? 11 : 12,
                        color: glass ? color : (selected ? c.ink : c.muted),
                        fontWeight: selected ? '700' : glass ? '600' : '500',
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
    );
    if (!glass) {
      return (
        <View style={[styles.tabs, {
          position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20,
          backgroundColor: c.surface, borderColor: c.line,
          paddingBottom: 8 + insetsBottom, height: 68 + insetsBottom,
        }]}>
          {content}
        </View>
      );
    }
    return (
      <LiquidGlassNavigation
        quality={preferences.glassQuality}
        dark={isDark}
        reduceTransparency={preferences.reduceTransparency}
        reduceMotion={reduceMotion}
        bottomInset={glassLayout.navBottom}
        lensX={lensX}
        lensStretch={lensStretch}
        rimLagX={rimLagX}
        lensWidth={hasActiveTab ? lensWidth : 0}
        railWidth={capsuleLayout.width}
        interacting={navInteracting}
      >
        {content}
      </LiquidGlassNavigation>
    );
  }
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
  const { radii: prismRadii } = usePrismTheme();
  const windowDims = useWindowDimensions();
  const insets = useContext(SafeInsetsContext);
  const insetsBottom = insets?.bottom ?? 0;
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
  const [width, setWidth] = useState(() => windowDims.width || 390);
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
        account.favorite && !card && { backgroundColor: c.accentSurface },
        pressed && styles.pressed,
      ]}
    >
      {props.busyFavorite === account._id ? (
        <ActivityIndicator size="small" color={c.accent} />
      ) : (
        <AppIcon
          name={account.favorite ? 'starFilled' : 'star'}
          size={card ? 17 : 20}
          color={account.favorite ? c.accent : c.muted}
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
    return (
      <PrismChip
        key={id}
        label={label}
        selected={selected}
        accessibilityLabel={'筛选' + label}
        onPress={() => {
          feedback.light();
          action();
        }}
        style={{ minWidth: 46 }}
      />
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
          <Text accessibilityRole="header" style={[styles.title, { color: c.ink }]}>密码库</Text>
          <View
            style={[
              styles.countBadge,
              {
                backgroundColor: isGlass ? glassSurfaceBg : c.favorite,
                borderColor: isGlass ? glassBorderColor : c.favoriteBorder,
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
              {
                backgroundColor: isGlass ? glassSurfaceBg : c.soft,
                borderColor: isGlass ? glassBorderColor : c.line,
              },
              syncSynced && {
                backgroundColor: c.accentSurface,
                borderColor: c.accentBorder,
              },
              props.syncWarning && {
                backgroundColor: c.dangerSurface,
                borderColor: c.dangerBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            {props.syncing ? (
              <ActivityIndicator size="small" color={c.accent} />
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
                color={props.syncWarning ? c.danger : c.accent}
              />
            )}
            <Text
              numberOfLines={1}
              style={[
                styles.syncText,
                { color: c.muted },
                syncSynced && { color: c.accent },
                props.syncWarning && { color: c.danger },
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
                {
                  backgroundColor: isGlass ? glassSurfaceBg : c.soft,
                  borderColor: isGlass ? glassBorderColor : c.line,
                },
                pressed && styles.pressed,
              ]}
            >
              <AppIcon name="shield" size={18} color={c.accent} />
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
              {
                backgroundColor: isGlass ? glassSurfaceBg : c.soft,
                borderColor: isGlass ? glassBorderColor : c.line,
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
            width: Math.max(0, Math.min(width - spacing.lg * 2, 640 - spacing.lg * 2)),
            alignSelf: 'center',
            marginHorizontal: 0,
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
            style={({ pressed }) => [
              styles.clearBtn,
              { backgroundColor: c.line },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.clearBtnText, { color: c.ink }]}>清空</Text>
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
          { paddingBottom: glassLayout.listPaddingBottom },
          !isGlass && { paddingTop: 10 },
          isGlass && { paddingTop: topPanelHeight },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={props.syncing}
            onRefresh={props.onRefresh}
            progressViewOffset={isGlass ? topPanelHeight : 0}
            colors={[c.primary]}
            tintColor={c.primary}
          />
        }
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        updateCellsBatchingPeriod={50}
        windowSize={5}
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
                    <PrismCard
                      key={account._id}
                      padded={false}
                      radius={prismRadii.lg}
                      bordered={!isGlass}
                      gap={0}
                      style={[
                        styles.shortcut,
                        {
                          width: Math.min(220, Math.max(142, (width - 46) / 2)),
                        },
                        isGlass && {
                          backgroundColor: glassSurfaceBg,
                          borderColor: glassBorderColor,
                          borderWidth: 1,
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
                          <PrismText
                            variant="subhead"
                            weight="600"
                            color={c.ink}
                            numberOfLines={1}
                            style={styles.shortcutTitle}
                          >
                            {account.title || '未命名账号'}
                          </PrismText>
                          <AppIcon
                            name="right"
                            size={12}
                            color={c.muted}
                          />
                        </View>
                        <PrismText
                          variant="footnote"
                          color={c.muted}
                          numberOfLines={1}
                        >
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
                        </PrismText>
                      </Pressable>
                      {favoriteButton(account, true)}
                    </PrismCard>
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
              <Text style={[styles.resultCaption, { color: c.muted }]}>
                找到 {props.accounts.length} 个账号
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View
            style={[
              styles.empty,
              {
                backgroundColor: isGlass ? glassSurfaceBg : c.surface,
                borderColor: isGlass ? glassBorderColor : c.line,
              },
            ]}
          >
            <View style={[styles.emptyIconWrap, { backgroundColor: c.favorite }]}>
              <AppIcon name="folder" size={32} color={c.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: c.ink }]}>
              {props.query.trim()
                ? '没有找到账号'
                : props.favoritesOnly
                ? '还没有收藏账号'
                : '这里还没有账号'}
            </Text>
            <Text style={[styles.emptyText, { color: c.muted }]}>
              {props.query.trim()
                ? '试试名称、用户名、网址或分组。'
                : props.favoritesOnly
                ? '点击账号旁的星标，添加到常用账号。'
                : '新增账号，或从电脑同步。'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <PrismCard
            padded={false}
            radius={isGlass ? 18 : prismRadii.lg}
            bordered={!isGlass}
            gap={0}
            style={[
              styles.accountRow,
              isGlass && {
                backgroundColor: glassSurfaceBg,
                borderColor: glassBorderColor,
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
                <PrismText
                  variant="subhead"
                  weight="600"
                  color={c.ink}
                  numberOfLines={1}
                  style={styles.accountTitle}
                >
                  {item.title || '未命名账号'}
                </PrismText>
                <PrismText
                  variant="footnote"
                  color={c.muted}
                  numberOfLines={1}
                >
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
                </PrismText>
                {Array.isArray(item.tags) && item.tags.length > 0 ? (
                  <PrismText
                    variant="footnote"
                    color={c.muted}
                    numberOfLines={1}
                    style={{ marginTop: 2 }}
                  >
                    {item.tags.slice(0, 3).map(t => `#${t}`).join('  ')}
                  </PrismText>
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
          </PrismCard>
        )}
      />
      </View>

      {/* 可拖动液态玻璃新增按钮（紧随 backdropHost 之后以便绑定全屏背景采样） */}
      <DraggableGlassFab
        label="新增账号"
        onPress={props.onAddAccount}
        isGlass={isGlass}
        isDark={currentTheme.dark}
        bottomOffset={glassLayout.fabBottom}
        primaryColor={c.primary}
        onPrimaryColor={c.onPrimary}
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
          cornerRadius={Math.round(searchRect.height / 2)}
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
          animationType={currentTheme.motion.springEnabled ? 'fade' : 'none'}
          onRequestClose={() => setMenuAccount(null)}
        >
          <Pressable
            style={[styles.modalOverlay, { backgroundColor: c.scrim }]}
            onPress={() => setMenuAccount(null)}
          >
            <Pressable
              accessibilityViewIsModal
              style={[
                styles.menuSheet,
                {
                  backgroundColor: currentTheme.dark
                    ? c.elevated
                    : c.background,
                  paddingBottom: spacing.xl + insetsBottom,
                },
              ]}
              onPress={e => e.stopPropagation()}
            >
              <View style={[styles.sheetHandle, { backgroundColor: c.line }]} />

              <View style={[styles.menuHeader, { borderColor: c.line }]}>
                <AccountAvatar account={menuAccount} large />
                <View style={styles.menuHeaderText}>
                  <Text numberOfLines={1} style={[styles.menuTitle, { color: c.ink }]}>
                    {menuAccount.title || '未命名账号'}
                  </Text>
                  <Text numberOfLines={1} style={[styles.menuSubtitle, { color: c.muted }]}>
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
                    <View style={[styles.menuActionIcon, { backgroundColor: c.soft }]}>
                      <AppIcon name="copy" size={18} color={c.primary} />
                    </View>
                    <Text style={[styles.menuActionLabel, { color: c.ink }]}>
                      复制用户名
                    </Text>
                  </Pressable>
                ) : null}

                {props.onCopyPassword &&
                menuAccount.templateType !== 'note' &&
                menuAccount.templateType !== 'identity' &&
                menuAccount.templateType !== 'card' ? (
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
                    <View style={[styles.menuActionIcon, { backgroundColor: c.soft }]}>
                      <AppIcon name="key" size={18} color={c.primary} />
                    </View>
                    <Text style={[styles.menuActionLabel, { color: c.ink }]}>
                      复制密码
                    </Text>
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
                    <View style={[styles.menuActionIcon, { backgroundColor: c.soft }]}>
                      <AppIcon name="shield" size={18} color={c.accent} />
                    </View>
                    <Text style={[styles.menuActionLabel, { color: c.ink }]}>
                      复制动态验证码
                    </Text>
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
                  <View style={[styles.menuActionIcon, { backgroundColor: c.soft }]}>
                    <AppIcon
                      name={menuAccount.favorite ? 'starFilled' : 'star'}
                      size={18}
                      color={menuAccount.favorite ? c.accent : c.primary}
                    />
                  </View>
                  <Text style={[styles.menuActionLabel, { color: c.ink }]}>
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
                  <View style={[styles.menuActionIcon, { backgroundColor: c.soft }]}>
                    <AppIcon name="edit" size={18} color={c.primary} />
                  </View>
                  <Text style={[styles.menuActionLabel, { color: c.ink }]}>
                    查看与编辑详情
                  </Text>
                </Pressable>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭菜单"
                onPress={() => setMenuAccount(null)}
                style={({ pressed }) => [
                  styles.menuCloseBtn,
                  { backgroundColor: c.soft },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.menuCloseText, { color: c.muted }]}>关闭</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
    </View>
  );
}

const palette = fallbackColors;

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
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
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
    color: palette.primary,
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
    minHeight: 36,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 18,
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
  syncSuccessText: { color: palette.accent },
  warning: { color: palette.danger },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: palette.soft,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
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
    borderColor: palette.primary,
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
    backgroundColor: palette.primary,
    borderColor: palette.primary,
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
    width: 60,
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 1,
  },
  materialPill: {
    ...StyleSheet.absoluteFill,
    borderRadius: 16,
    overflow: 'hidden',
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
    maxWidth: 640,
    width: '100%',
    alignSelf: 'center',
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
    minHeight: 48,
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
