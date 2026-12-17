// src/prism/PrismShowcase.tsx
// Prism UI 展示页：可直接挂载到任意页面，预览风格、明暗与全部组件。

import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  PrismBanner,
} from './Banner';
import { PrismButton } from './Button';
import { PrismChip } from './Chip';
import { PrismDialog } from './Dialog';
import { PrismGroupedList, PrismListRow } from './ListRow';
import { PrismSearchField, PrismTextField } from './TextField';
import { PrismSegmentedControl } from './SegmentedControl';
import { PrismSheet } from './Sheet';
import { PrismSkeleton, PrismSpinner } from './Feedback';
import { PrismSurface, PrismCard } from './Surface';
import { PrismSwitch } from './Switch';
import { PrismText } from './PrismText';
import { PrismThemeProvider, usePrismTheme } from './theme';
import type { ColorStyle } from './color';

const SEEDS: ReadonlyArray<{ label: string; value: string }> = [
  { label: '海蓝', value: '#2563EB' },
  { label: '松绿', value: '#0F9D7A' },
  { label: '琥珀', value: '#D97706' },
  { label: '紫罗兰', value: '#7C3AED' },
  { label: '玫瑰', value: '#DB2777' },
  { label: '石墨', value: '#5B6472' },
];

const STYLE_OPTIONS: ReadonlyArray<{ label: string; value: ColorStyle }> = [
  { label: '鲜明', value: 'vivid' },
  { label: '沉浸', value: 'tinted' },
  { label: '柔和', value: 'soft' },
  { label: '黑白', value: 'monochrome' },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const { scheme } = usePrismTheme();
  return (
    <View style={{ gap: 10 }}>
      <PrismText
        variant="footnote"
        weight="700"
        color={scheme.onSurfaceVariant}
        style={{ marginLeft: 4, letterSpacing: 0.6, textTransform: 'uppercase' }}
      >
        {title}
      </PrismText>
      {children}
    </View>
  );
}

export function PrismShowcase() {
  const [style, setStyle] = useState<ColorStyle>('vivid');
  const [dark, setDark] = useState(false);
  const [seed, setSeed] = useState<string>(SEEDS[0].value);

  return (
    <PrismThemeProvider
      seedColor={seed}
      style={style}
      brightness={dark ? 'dark' : 'light'}
    >
      <ShowcaseBody
        style={style}
        dark={dark}
        seed={seed}
        onStyleChange={setStyle}
        onDarkChange={setDark}
        onSeedChange={setSeed}
      />
    </PrismThemeProvider>
  );
}

function ShowcaseBody({
  style,
  dark,
  seed,
  onStyleChange,
  onDarkChange,
  onSeedChange,
}: {
  style: ColorStyle;
  dark: boolean;
  seed: string;
  onStyleChange: (value: ColorStyle) => void;
  onDarkChange: (value: boolean) => void;
  onSeedChange: (value: string) => void;
}) {
  const { scheme, spacing } = usePrismTheme();
  const [autoLock, setAutoLock] = useState(true);
  const [notify, setNotify] = useState(false);
  const [filter, setFilter] = useState<'all' | 'favorite' | 'work'>('all');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('123');
  const [query, setQuery] = useState('');
  const [dialogVisible, setDialogVisible] = useState(false);
  const [sheetVisible, setSheetVisible] = useState(false);

  return (
    <PrismSurface level="page" style={styles.root}>
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingTop: 56,
          paddingBottom: 48,
          gap: spacing.xxl,
          maxWidth: 640,
          width: '100%',
          alignSelf: 'center',
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ gap: 4 }}>
          <PrismText variant="display">Prism UI</PrismText>
          <PrismText variant="callout" color={scheme.onSurfaceVariant}>
            一个种子色 · 四种风格 · 明暗如一
          </PrismText>
        </View>

        <Section title="主题">
          <PrismCard>
            <PrismSegmentedControl
              accessibilityLabel="配色风格"
              options={STYLE_OPTIONS}
              value={style}
              onChange={onStyleChange}
            />
            <View style={styles.between}>
              <PrismText variant="headline">深色模式</PrismText>
              <PrismSwitch
                accessibilityLabel="深色模式"
                value={dark}
                onChanged={onDarkChange}
              />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {SEEDS.map(item => (
                <PrismChip
                  key={item.value}
                  label={item.label}
                  selected={seed === item.value}
                  onPress={() => onSeedChange(item.value)}
                />
              ))}
            </View>
          </PrismCard>
        </Section>

        <Section title="按钮">
          <PrismCard>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <PrismButton title="保存" variant="filled" />
              <PrismButton title="已着色" variant="tinted" />
              <PrismButton title="纯文字" variant="plain" />
              <PrismButton title="删除" variant="destructive" />
              <PrismButton title="玻璃" variant="glass" />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <PrismButton title="小号" size="small" variant="tinted" />
              <PrismButton title="中号" size="medium" variant="tinted" />
              <PrismButton title="大号" size="large" variant="tinted" />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <PrismButton title="加载中" loading />
              <PrismButton title="不可用" disabled />
              <PrismButton title="保存" fullWidth onPress={() => setDialogVisible(true)} />
            </View>
          </PrismCard>
        </Section>

        <Section title="控件">
          <PrismCard>
            <View style={styles.between}>
              <View style={{ flex: 1, gap: 2 }}>
                <PrismText variant="headline">自动锁定</PrismText>
                <PrismText variant="footnote" color={scheme.onSurfaceVariant}>
                  离开应用 5 分钟后锁定密码库
                </PrismText>
              </View>
              <PrismSwitch
                accessibilityLabel="自动锁定"
                value={autoLock}
                onChanged={setAutoLock}
              />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <PrismChip
                label="全部"
                selected={filter === 'all'}
                onPress={() => setFilter('all')}
              />
              <PrismChip
                label="收藏"
                selected={filter === 'favorite'}
                onPress={() => setFilter('favorite')}
              />
              <PrismChip
                label="工作"
                selected={filter === 'work'}
                onPress={() => setFilter('work')}
              />
            </View>
            <View style={{ gap: 8 }}>
              <PrismSkeleton width="72%" height={14} />
              <PrismSkeleton width="48%" height={14} />
            </View>
            <PrismSpinner label="正在同步…" />
          </PrismCard>
        </Section>

        <Section title="分组列表">
          <PrismGroupedList header="账户" footer="分组列表会跟随纸张与卡片层级自动调整底色。">
            <PrismListRow
              title="自动锁定"
              subtitle={autoLock ? '已开启' : '已关闭'}
              leading={<LeadingBadge text="锁" />}
              onPress={() => setAutoLock(!autoLock)}
              chevron
            />
            <PrismListRow
              title="消息通知"
              subtitle="同步冲突与新设备登录提醒"
              leading={<LeadingBadge text="铃" />}
              trailing={
                <PrismSwitch
                  accessibilityLabel="消息通知"
                  value={notify}
                  onChanged={setNotify}
                />
              }
            />
            <PrismListRow
              title="同步管理"
              subtitle="上次同步：刚刚"
              leading={<LeadingBadge text="云" />}
              chevron
              onPress={() => setSheetVisible(true)}
            />
            <PrismListRow
              title="清除本地缓存"
              leading={<LeadingBadge text="删" destructive />}
              destructive
              onPress={() => setDialogVisible(true)}
            />
          </PrismGroupedList>
        </Section>

        <Section title="输入框">
          <PrismCard>
            <PrismTextField
              label="邮箱"
              placeholder="name@example.com"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
              helper="仅用于本机密码库条目"
            />
            <PrismTextField
              label="主密码"
              placeholder="请输入主密码"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              error="密码长度不足 8 位"
            />
            <PrismSearchField
              placeholder="搜索账号或分组"
              value={query}
              onChangeText={setQuery}
              onClear={() => setQuery('')}
            />
          </PrismCard>
        </Section>

        <Section title="状态提示">
          <View style={{ gap: 10 }}>
            <PrismBanner
              tone="info"
              title="发现新版本"
              message="新版本已准备好，下次启动时生效。"
              action={{ label: '查看', onPress: () => {} }}
            />
            <PrismBanner tone="success" message="密码库已同步到最新快照。" />
            <PrismBanner tone="warning" message="WebDAV 凭据将在 3 天后过期。" />
            <PrismBanner tone="error" message="同步失败：无法连接到服务器。" />
          </View>
        </Section>

        <Section title="浮层">
          <PrismCard>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <PrismButton
                title="打开对话框"
                variant="tinted"
                onPress={() => setDialogVisible(true)}
              />
              <PrismButton
                title="打开底部面板"
                variant="tinted"
                onPress={() => setSheetVisible(true)}
              />
            </View>
          </PrismCard>
        </Section>
      </ScrollView>

      <PrismDialog
        visible={dialogVisible}
        title="清除本地缓存？"
        message="缓存清除后需要重新从 WebDAV 拉取快照，本地未同步的修改不会丢失。"
        onRequestClose={() => setDialogVisible(false)}
        actions={[
          {
            label: '取消',
            variant: 'plain',
            onPress: () => setDialogVisible(false),
          },
          {
            label: '确认清除',
            variant: 'destructive',
            onPress: () => setDialogVisible(false),
            testID: 'prism-dialog-confirm',
          },
        ]}
      />

      <PrismSheet
        visible={sheetVisible}
        title="同步管理"
        onRequestClose={() => setSheetVisible(false)}
        footer={
          <PrismButton
            title="立即同步"
            fullWidth
            onPress={() => setSheetVisible(false)}
          />
        }
      >
        <PrismText variant="callout" color={scheme.onSurfaceVariant}>
          当前同步状态、冲突与快照恢复入口。
        </PrismText>
        <PrismGroupedList>
          <PrismListRow title="上次同步" trailing={<PrismText variant="footnote" color={scheme.onSurfaceVariant}>刚刚</PrismText>} />
          <PrismListRow title="冲突记录" trailing={<PrismText variant="footnote" color={scheme.onSurfaceVariant}>0 条</PrismText>} />
        </PrismGroupedList>
      </PrismSheet>
    </PrismSurface>
  );
}

function LeadingBadge({
  text,
  destructive = false,
}: {
  text: string;
  destructive?: boolean;
}) {
  const { scheme } = usePrismTheme();
  return (
    <View
      style={{
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: destructive
          ? scheme.errorContainer
          : scheme.primaryContainer,
      }}
    >
      <PrismText
        variant="footnote"
        weight="700"
        color={destructive ? scheme.onErrorContainer : scheme.onPrimaryContainer}
      >
        {text}
      </PrismText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  between: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
});
