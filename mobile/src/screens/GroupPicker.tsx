import React, { useMemo, useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../ui/controls';
import type { VaultDoc } from '../../public-types';
import { pathOf } from '../vaultPresentation';
import { s } from '../ui/appStyles';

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
  const [open, setOpen] = useState(false);
  const groups = useMemo(
    () =>
      docs
        .filter(d => d._id.startsWith('group/') && d._id !== exclude)
        .sort((a, b) => pathOf(a, docs).localeCompare(pathOf(b, docs))),
    [docs, exclude],
  );
  const selectedTitle = useMemo(
    () =>
      pathOf(
        docs.find(d => d._id === value),
        docs,
      ) || (allowRoot ? '顶级分组' : '选择分组'),
    [docs, value, allowRoot],
  );
  return (
    <View style={s.field}>
      <Text style={s.label}>{allowRoot ? '父分组' : '所属分组'}</Text>
      <Button
        secondary
        icon="folder"
        title={selectedTitle}
        onPress={() => setOpen(true)}
      />
      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <SafeAreaProvider>
          <View style={s.scrim}>
            <SafeAreaView
              edges={['bottom', 'left', 'right']}
              style={s.sheet}
            >
              <View style={s.sheetHandle} />
              <Text style={s.h2}>选择分组</Text>
              <ScrollView contentContainerStyle={s.pickerOptions}>
                {allowRoot ? (
                  <Button
                    secondary
                    selected={!value}
                    icon={!value ? 'check' : 'folder'}
                    title="顶级分组"
                    onPress={() => {
                      onChange('');
                      setOpen(false);
                    }}
                  />
                ) : null}
                {groups.map(group => (
                  <Button
                    key={group._id}
                    secondary
                    selected={value === group._id}
                    icon={value === group._id ? 'check' : 'folder'}
                    title={pathOf(group, docs)}
                    onPress={() => {
                      onChange(group._id);
                      setOpen(false);
                    }}
                  />
                ))}
              </ScrollView>
              <Button secondary title="返回" onPress={() => setOpen(false)} />
            </SafeAreaView>
          </View>
        </SafeAreaProvider>
      </Modal>
    </View>
  );
}
