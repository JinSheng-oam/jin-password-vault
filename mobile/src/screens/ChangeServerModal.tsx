import React, { useState } from 'react';
import { StyleSheet, Switch, Text, View } from 'react-native';
import { httpOrigin } from '../../../public/webdav-presets';
import { native, vault } from '../vault';
import type { Connection } from '../vault';
import { Button, Field, SectionHeading } from '../ui/controls';
import { AppIcon } from '../ui/icons';
import { ModalScreen } from '../ui/ScreenLayout';
import { WebdavPresetBar } from '../ui/WebdavPresetBar';
import { useAppStyles } from '../ui/appStyles';
import { SelfhostModal } from './SelfhostModal';
import { colors as C, useTheme } from '../ui/theme';

export function ChangeServerModal({
  connection,
  relogin,
  close,
  onSaved,
}: {
  connection: Connection;
  relogin: boolean;
  close: () => void;
  onSaved: (next: Connection) => void;
}) {
  const s = useAppStyles();
  const { colors } = useTheme();
  const [draft, setDraft] = useState<Connection>({
    url: connection.provider ? '' : connection.url,
    username: connection.provider ? '' : connection.username,
    allowHttp: !connection.provider && Boolean(httpOrigin(connection.url)) && connection.allowHttp,
    password: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selfhost, setSelfhost] = useState(false);

  const updateDraft = (patch: Partial<Connection>) => {
    setDraft(current => ({ ...current, ...patch }));
    if (error) setError('');
  };

  const updateUrl = (url: string) => {
    updateDraft({ url, allowHttp: draft.allowHttp && httpOrigin(url) === httpOrigin(draft.url) });
  };

  const save = async () => {
    const trimmedUrl = draft.url.trim();
    if (busy || !trimmedUrl) return;
    let parsed: URL;
    try {
      parsed = new URL(trimmedUrl);
    } catch {
      setError('请输入完整的 WebDAV 地址（以 https:// 或 http:// 开头）');
      return;
    }
    if (!['https:', 'http:'].includes(parsed.protocol)) {
      setError('仅支持 https:// 或 http:// WebDAV 地址');
      return;
    }
    if (parsed.protocol === 'http:' && !draft.allowHttp) {
      setError('使用 http:// 地址需开启下方「允许受信任局域网 HTTP」');
      return;
    }
    setBusy(true);
    setError('');
    try {
      onSaved(await vault.changeServer({ ...draft, url: trimmedUrl }));
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : '未能切换 WebDAV 连接',
      );
    } finally {
      setBusy(false);
    }
  };

  if (relogin || selfhost) return <SelfhostModal setup={false} connection={connection} close={relogin ? close : () => setSelfhost(false)} onSaved={onSaved} />;

  return (
    <ModalScreen
      title="更换 WebDAV 服务器"
      close={() => !busy && close()}
      onInteract={() => native.touch().catch(() => {})}
    >
      <View
        style={[
          s.card,
          { backgroundColor: colors.surface, borderColor: colors.line },
        ]}
      >
        <SectionHeading title="新服务器配置" icon="server" />
        {connection.provider !== 'selfhost' && (
          <Button secondary title="使用自建服务器" disabled={busy} onPress={() => setSelfhost(true)} />
        )}
        <Text style={[s.body, { color: colors.ink }]}>
          {connection.url
            ? '先把密码库迁移到新服务器。手机验证同一个库后切换，并保留本机待上传的修改。'
            : '使用一个空的 WebDAV 目录。验证后会把本机密码库加密上传，并开启同步。'}
        </Text>
        {connection.url ? (
          <View
            style={[
              styles.currentBox,
              { backgroundColor: colors.soft, borderColor: colors.line },
            ]}
          >
            <Text style={[styles.currentLabel, { color: colors.muted }]}>
              当前同步目录
            </Text>
            <Text style={[styles.currentValue, { color: colors.ink }]}>
              {connection.url}
            </Text>
          </View>
        ) : null}
        <WebdavPresetBar
          disabled={busy}
          url={draft.url}
          onSelect={preset =>
            updateUrl(preset.url)
          }
        />
        <Field
          label="WebDAV 目录"
          placeholder="https://example.com/dav/vault/"
          keyboardType="url"
          value={draft.url}
          editable={!busy}
          onChange={updateUrl}
        />
        <Field
          label="用户名"
          placeholder="输入服务器用户名"
          value={draft.username}
          editable={!busy}
          onChange={username => updateDraft({ username })}
        />
        <Field
          label="WebDAV 密码"
          placeholder="输入服务器密码或应用专用密码"
          secret
          value={draft.password || ''}
          editable={!busy}
          onChange={password => updateDraft({ password })}
        />
        <View style={s.switchRow}>
          <Text style={[s.body, { color: colors.ink }]}>
            允许受信任局域网 HTTP
          </Text>
          <Switch
            accessibilityLabel="允许受信任局域网 HTTP"
            trackColor={{ false: colors.line, true: colors.accent }}
            thumbColor="#FFFFFF"
            disabled={busy || !httpOrigin(draft.url)}
            value={draft.allowHttp}
            onValueChange={allowHttp => updateDraft({ allowHttp })}
          />
        </View>
        {draft.allowHttp ? (
          <View
            style={[
              styles.warningBox,
              {
                backgroundColor: colors.warningSurface,
                borderColor: colors.warningBorder,
              },
            ]}
          >
            <Text style={[styles.warningText, { color: colors.warning }]}>
              HTTP 会以未加密连接传输 WebDAV 凭据，仅供受信任的局域网使用。
            </Text>
          </View>
        ) : null}
        {error ? (
          <View
            style={[
              s.errorBanner,
              {
                backgroundColor: colors.dangerSurface,
                borderColor: colors.dangerBorder,
              },
            ]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <AppIcon name="warning" size={18} color={colors.danger} />
            <Text style={[s.error, { color: colors.danger }]}>{error}</Text>
          </View>
        ) : null}
        <Button
          icon="cloud"
          title={busy ? '正在验证…' : connection.url ? '验证并切换' : '上传并启用同步'}
          disabled={busy || !draft.url.trim()}
          onPress={save}
        />
        <Button secondary title="取消" disabled={busy} onPress={close} />
      </View>
    </ModalScreen>
  );
}

const styles = StyleSheet.create({
  currentBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    gap: 3,
  },
  currentLabel: {
    fontSize: 12,
    lineHeight: 16,
    color: C.muted,
  },
  currentValue: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
    color: C.ink,
  },
  warningBox: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  warningText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
});

