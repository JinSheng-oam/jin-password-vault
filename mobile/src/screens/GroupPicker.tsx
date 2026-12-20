import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../ui/controls';
import { AppIcon } from '../ui/icons';
import { feedback } from '../ui/feedback';
import { useTheme } from '../ui/theme';
import type { VaultDoc } from '../../public-types';
import { createGroupPathLookup } from '../vaultPresentation';
import { useAppStyles } from '../ui/appStyles';

interface TreeGroupRow {
  doc: VaultDoc;
  depth: number;
  hasChildren: boolean;
  childCount: number;
}

export function GroupPicker({
  docs,
  value,
  onChange,
  allowRoot = false,
  exclude = '',
}: {
  docs: VaultDoc[];
  value: string;
  onChange: (id: string) => void;
  allowRoot?: boolean;
  exclude?: string;
}) {
  const s = useAppStyles();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  // 默认所有父分组收起（仅记录已展开节点）
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const { currentTheme } = useTheme();
  const c = currentTheme.colors;
  const isGlass = currentTheme.id === 'liquid-glass';
  const groupPath = useMemo(() => createGroupPathLookup(docs), [docs]);

  const groups = useMemo(
    () =>
      docs
        .filter(d => d._id.startsWith('group/') && d._id !== exclude)
        .sort((a, b) => {
          const sa = typeof a.sort === 'number' ? a.sort : 0;
          const sb = typeof b.sort === 'number' ? b.sort : 0;
          if (sa !== sb) return sa - sb;
          return (a.name || '').localeCompare(b.name || '');
        }),
    [docs, exclude],
  );

  const treeRows = useMemo<TreeGroupRow[]>(() => {
    const groupIds = new Set(groups.map(g => g._id));
    const childrenMap = new Map<string, VaultDoc[]>();
    const roots: VaultDoc[] = [];

    for (const g of groups) {
      if (g.parentId && groupIds.has(g.parentId)) {
        const list = childrenMap.get(g.parentId) || [];
        list.push(g);
        childrenMap.set(g.parentId, list);
      } else {
        roots.push(g);
      }
    }

    const result: TreeGroupRow[] = [];
    const visited = new Set<string>();
    const traverse = (node: VaultDoc, depth: number) => {
      if (visited.has(node._id)) return;
      visited.add(node._id);
      const children = childrenMap.get(node._id) || [];
      result.push({
        doc: node,
        depth,
        hasChildren: children.length > 0,
        childCount: children.length,
      });
      if (expanded[node._id]) {
        for (const child of children) {
          traverse(child, depth + 1);
        }
      }
    };

    for (const root of roots) {
      traverse(root, 0);
    }
    return result;
  }, [groups, expanded]);

  const query = search.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!query) return [];
    return groups
      .filter(g => groupPath(g._id).toLowerCase().includes(query))
      .sort((a, b) => groupPath(a._id).localeCompare(groupPath(b._id)));
  }, [groupPath, groups, query]);

  const selectedTitle = groupPath(value) || (allowRoot ? '顶级分组' : '选择分组');

  const openModal = () => {
    setSearch('');
    setExpanded({});
    setOpen(true);
  };

  const closeModal = () => {
    setOpen(false);
  };

  const selectGroup = (id: string) => {
    feedback.light();
    onChange(id);
    setOpen(false);
  };

  const toggleExpand = (id: string) => {
    feedback.light();
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <View style={s.field}>
      <Text style={[s.label, { color: c.ink }]}>
        {allowRoot ? '父分组' : '所属分组'}
      </Text>
      <Button
        secondary
        icon="folder"
        title={selectedTitle}
        onPress={openModal}
      />
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
      >
        <SafeAreaProvider>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
          <Pressable style={s.scrim} onPress={closeModal}>
            <SafeAreaView
              edges={['bottom', 'left', 'right']}
              style={[
                s.sheet,
                {
                  backgroundColor: currentTheme.dark ? c.elevated : c.background,
                  borderTopColor: c.line,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  maxHeight: '82%',
                },
              ]}
            >
              <Pressable onPress={e => e.stopPropagation()} style={{ gap: 14, flexShrink: 1 }}>
              <View style={s.sheetHandle} />
              <Text style={[s.h2, { color: c.ink }]}>选择分组</Text>

              <View
                style={[
                  styles.searchBox,
                  {
                    backgroundColor: currentTheme.dark
                      ? 'rgba(30, 41, 59, 0.72)'
                      : '#F1F5F9',
                    borderColor: currentTheme.dark
                      ? 'rgba(148, 163, 184, 0.36)'
                      : '#CBD5E1',
                    borderRadius: isGlass ? 16 : 12,
                  },
                ]}
              >
                <AppIcon name="search" size={17} color={c.muted} />
                <TextInput
                  accessibilityLabel="搜索分组"
                  placeholder="搜索分组名称…"
                  placeholderTextColor={c.muted}
                  value={search}
                  onChangeText={setSearch}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.searchInput, { color: c.ink }]}
                />
                {search.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="清空分组搜索"
                    hitSlop={8}
                    onPress={() => setSearch('')}
                    style={({ pressed }) => [pressed && styles.pressed]}
                  >
                    <Text style={[styles.clearText, { color: c.primary }]}>
                      清空
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={s.pickerOptions}
              >
                {allowRoot && !query ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="顶级分组"
                    accessibilityState={{ selected: !value }}
                    onPress={() => selectGroup('')}
                    style={({ pressed }) => [
                      styles.treeRow,
                      {
                        backgroundColor: !value
                          ? c.primaryContainer
                          : c.surfaceVariant,
                        borderColor: !value ? c.primary : c.line,
                        borderRadius: isGlass ? 16 : 12,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <AppIcon
                      name={!value ? 'check' : 'folder'}
                      size={18}
                      color={!value ? c.primary : c.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.rowTitle,
                        {
                          color: !value ? c.primary : c.ink,
                          fontWeight: !value ? '700' : '600',
                        },
                      ]}
                    >
                      顶级分组
                    </Text>
                  </Pressable>
                ) : null}

                {query ? (
                  searchResults.length > 0 ? (
                    searchResults.map(group => {
                      const selected = value === group._id;
                      const label = groupPath(group._id);
                      return (
                        <Pressable
                          key={group._id}
                          accessibilityRole="button"
                          accessibilityLabel={'选择分组 ' + label}
                          accessibilityState={{ selected }}
                          onPress={() => selectGroup(group._id)}
                          style={({ pressed }) => [
                            styles.treeRow,
                            {
                              backgroundColor: selected
                                ? c.primaryContainer
                                : c.surfaceVariant,
                              borderColor: selected ? c.primary : c.line,
                              borderRadius: isGlass ? 16 : 12,
                            },
                            pressed && styles.pressed,
                          ]}
                        >
                          <AppIcon
                            name={selected ? 'check' : 'folder'}
                            size={18}
                            color={selected ? c.primary : c.muted}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.rowTitle,
                              {
                                color: selected ? c.primary : c.ink,
                                fontWeight: selected ? '700' : '600',
                              },
                            ]}
                          >
                            {label}
                          </Text>
                        </Pressable>
                      );
                    })
                  ) : (
                    <Text style={[styles.emptyText, { color: c.muted }]}>
                      没有找到匹配的分组
                    </Text>
                  )
                ) : (
                  treeRows.map(item => {
                    const selected = value === item.doc._id;
                    const isExpanded = Boolean(expanded[item.doc._id]);
                    const label = item.doc.name || '未命名分组';
                    return (
                      <View
                        key={item.doc._id}
                        style={[
                          styles.treeRow,
                          {
                            marginLeft: Math.min(item.depth * 18, 54),
                            backgroundColor: selected
                              ? c.primaryContainer
                              : c.surfaceVariant,
                            borderColor: selected ? c.primary : c.line,
                            borderRadius: isGlass ? 16 : 12,
                          },
                        ]}
                      >
                        {item.hasChildren ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              (isExpanded ? '收起子分组 ' : '展开子分组 ') + label
                            }
                            accessibilityState={{ expanded: isExpanded }}
                            hitSlop={8}
                            onPress={() => toggleExpand(item.doc._id)}
                            style={({ pressed }) => [styles.chevronBtn, pressed && styles.pressed]}
                          >
                            <View
                              style={{
                                transform: [
                                  { rotate: isExpanded ? '90deg' : '0deg' },
                                ],
                              }}
                            >
                              <AppIcon name="right" size={14} color={c.muted} />
                            </View>
                          </Pressable>
                        ) : (
                          <View style={styles.chevronSpacer} />
                        )}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={'选择分组 ' + groupPath(item.doc._id)}
                          accessibilityState={{ selected }}
                          onPress={() => selectGroup(item.doc._id)}
                          style={({ pressed }) => [
                            styles.rowSelectArea,
                            pressed && styles.pressed,
                          ]}
                        >
                          <AppIcon
                            name={selected ? 'check' : 'folder'}
                            size={18}
                            color={selected ? c.primary : c.muted}
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.rowTitle,
                              {
                                color: selected ? c.primary : c.ink,
                                fontWeight: selected ? '700' : '600',
                              },
                            ]}
                          >
                            {label}
                          </Text>
                          {item.hasChildren ? (
                            <Text style={[styles.childBadge, { color: c.muted }]}>
                              {item.childCount}
                            </Text>
                          ) : null}
                        </Pressable>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              <Button secondary title="返回" onPress={closeModal} />
              </Pressable>
            </SafeAreaView>
          </Pressable>
          </KeyboardAvoidingView>
        </SafeAreaProvider>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1.2,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 8,
  },
  clearText: {
    fontSize: 13,
    fontWeight: '600',
  },
  treeRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingHorizontal: 10,
    gap: 6,
  },
  chevronBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronSpacer: {
    width: 10,
  },
  rowSelectArea: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  rowTitle: {
    flex: 1,
    fontSize: 14.5,
  },
  childBadge: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyText: {
    textAlign: 'center',
    paddingVertical: 20,
    fontSize: 14,
  },
  pressed: { opacity: 0.65 },
});
