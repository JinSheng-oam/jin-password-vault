import { NativeModules, Platform } from 'react-native';
import {
  ENTRY_TYPES,
  entryType,
  isLoginEntry,
  normalizeCustomFieldsInput,
  normalizeMatchMode,
  normalizePasskeysInput,
  normalizeTotpConfig,
  normalizeUrisInput,
} from '../../public/entry-policy';
import { entryTags, normalizeTags } from '../../public/entry-tags';
import type {
  TotpAlgorithm,
  TotpConfig,
} from '../../public/entry-policy';
import * as core from '../../public/mobile-sync-core';
import type {
  Conflict,
  Envelope,
  SyncState,
  VaultDoc,
} from '../../public/mobile-sync-core';

const { createTransport } = require('../../public/mobile-sync-transport');
const { connectionIdentity, loginSelfhost, revokeSelfhost, createSelfhostTransport } = require('../../public/selfhost-sync');
const { createSyncRuntime, classifyError } = require('../../public/mobile-sync-runtime');
const { createSyncCoordinator, runSyncCoordinator, syncDiagnostics } = require('../../public/mobile-sync-coordinator');
const maintenance = require('../../public/mobile-sync-maintenance');
const outbox = require('../../public/mobile-sync-outbox');
const journal = require('../../public/mobile-sync-journal');
export const native = NativeModules.VaultNative as {
  getConnection(): Promise<string | null>;
  configure(config: string): Promise<boolean>;
  commitConnection(): Promise<boolean>;
  stageConnection(envelope: string): Promise<boolean>;
  resumeConnection(): Promise<string | null>;
  cancelConnection(): Promise<boolean>;
  readLocal(): Promise<string | null>;
  unlock(envelope: string, password: string): Promise<string>;
  createSession?(password: string, vaultId: string, epoch: string, protocol: number): Promise<string>;
  previewBackup(envelope: string, password: string): Promise<string>;
  decryptEnvelope(envelope: string): Promise<string>;
  encryptEnvelope(content: string): Promise<string>;
  saveLocal(content: string): Promise<boolean>;
  decryptFields(doc: string): Promise<string>;
  decryptFieldsBatch?(docs: string): Promise<string>;
  encryptFields(doc: string): Promise<string>;
  randomId(): Promise<string>;
  scanPairing(): Promise<string>;
  scanTotp?(): Promise<string>;
  takePendingPairingScan(): Promise<string | null>;
  exportBackupFile(content: string): Promise<boolean | null>;
  importBackupFile(): Promise<string | null>;
  decodePairing(code: string, password: string): Promise<string>;
  markPairingUsed(nonce: string, expiresAt: number): Promise<boolean>;
  generatePassword(length: number): Promise<string>;
  generatePasswordWithOptions?(length: number, upper: boolean, lower: boolean, digits: boolean, symbols: boolean, avoidAmbiguous: boolean): Promise<string>;
  totp(secret: string): Promise<string>;
  totpWithConfig?(secret: string, algorithm: string, digits: number, period: number): Promise<string>;
  copy(value: string): Promise<boolean>;
  getSecurityPreferences?(): Promise<string>;
  setBackgroundLockDelay?(delayMs: number): Promise<boolean>;
  setAutofillCopyTotp?(enabled: boolean): Promise<boolean>;
  isSessionUnlocked?(): Promise<boolean>;
  getDeviceLabel?(): Promise<string>;
  request(
    method: string,
    url: string,
    headers: string,
    body: string,
  ): Promise<string>;
  selfhostAuthRequest(url: string, headers: string, body: string): Promise<string>;
  verifyCurrentPassword(password: string): Promise<boolean>;
  sealSelfhost(content: string, meta: string, accountId: string, name: string): Promise<string>;
  openSelfhost(wire: string, meta: string, accountId: string, name: string, password: string): Promise<string>;
  biometricStatus(): Promise<string>;
  getScreenshotAllowed(): Promise<boolean>;
  setScreenshotAllowed(allowed: boolean): Promise<boolean>;
  getDynamicColors(): Promise<{
    supported: boolean;
    primary?: string;
    primaryContainer?: string;
    surface?: string;
    onPrimary?: string;
    darkPrimary?: string;
    darkPrimaryContainer?: string;
    darkSurface?: string;
    darkOnPrimary?: string;
  }>;
  getThemePreferences(): Promise<string | null>;
  saveThemePreferences(preferencesJson: string): Promise<boolean>;
  pickBackgroundImage?(): Promise<string | null>;
  clearBackgroundImage?(): Promise<boolean>;
  setPredictiveBackState?(enabled: boolean, canGoBack: boolean): Promise<boolean>;
  openAutofillSettings(): Promise<boolean>;
  biometric(enable: boolean, envelope: string): Promise<string | boolean>;
  disableBiometric(): Promise<boolean>;
  lock(): Promise<boolean>;
  touch(): Promise<boolean>;
};

let cachedMobileDeviceLabel = '';

async function resolveMobileDeviceLabel(): Promise<string> {
  if (cachedMobileDeviceLabel) {
    return cachedMobileDeviceLabel;
  }
  const constants = (Platform as { constants?: { Brand?: string; Model?: string; Manufacturer?: string } } | undefined)?.constants;
  let brand = String(constants?.Brand || constants?.Manufacturer || '').trim();
  let model = String(constants?.Model || '').trim();
  let host = '';
  try {
    if (typeof native.getDeviceLabel === 'function') {
      const parsed = JSON.parse(await native.getDeviceLabel());
      brand = String(parsed?.brand || brand).trim();
      model = String(parsed?.model || model).trim();
      host = String(parsed?.host || '').trim();
    }
  } catch {}
  cachedMobileDeviceLabel = maintenance.formatDeviceLabel({
    fallback: 'Android',
    brand,
    model,
    host,
  });
  return cachedMobileDeviceLabel;
}
export interface Connection {
  url: string;
  username: string;
  password?: string;
  allowHttp: boolean;
  writeMode?: 'conditional' | 'lock';
  provider?: 'selfhost';
  accountId?: string;
}
export type SelfhostLogin = Connection & { masterPassword: string; newPassword?: string; seed?: boolean; confirmed?: boolean };
type SelfhostSession = Connection & { provider: 'selfhost'; accountId: string; token: string };
const selfhostRequest = async (_method: string, url: string, headers: object, body: string) =>
  JSON.parse(await native.selfhostAuthRequest(url, JSON.stringify(headers), body));
interface LocalVault {
  state: SyncState;
  deviceId: string;
  pending: number;
  lastSuccess: number;
  outbox?: ReturnType<typeof outbox.emptyOutbox>;
  syncMode?: 'bidirectional' | 'pull-only' | 'paused';
  remoteCursor?: {revision: number; snapshotId: string};
  managementRevision?: number;
  snapshots?: {id: string; createdAt: number; reason: string; state: SyncState}[];
}
interface Remote {
  envelope: Envelope;
  etag: string;
  state?: SyncState;
  manifest?: Record<string, unknown> | null;
  cursor?: {revision: number; snapshotId: string};
}
interface PreparedSync {
  merged: SyncState;
  remoteState: SyncState;
  remoteJournal?: Remote;
  changed: boolean;
  outboxIds: string[];
  outboxEntries: Record<string, unknown>[];
  remoteCursor?: {revision: number; snapshotId: string};
}
interface Transport {
  invalidateCache?(): void;
  read(): Promise<Remote | null>;
  put(envelope: Envelope, etag?: string): Promise<boolean>;
  readObject(name: string): Promise<{envelope: Envelope; etag: string; bytes: number} | null>;
  putObject(name: string, envelope: Envelope): Promise<boolean>;
  probe(): Promise<{writeMode: 'conditional' | 'lock'; warning: string}>;
  getCapabilities(): {writeMode: 'conditional' | 'lock'; warning: string};
}
export interface VaultView {
  unlocked: boolean;
  docs: VaultDoc[];
  conflicts: Conflict[];
  pending: number;
  lastSuccess: number;
  syncing: boolean;
  error: string;
  reconnectRequired: boolean;
  epochTakeoverRequired?: boolean;
  warning: string;
  revision: number;
  phase?: string;
  action?: string;
  retryAt?: number;
  lastCheck?: number;
  protocol?: number;
  writeMode?: 'conditional' | 'lock';
  lastRemoteDevice?: {platform?: string; name: string; lastSeen: number; lastSyncedAt?: number; uploadedCounter?: number; pulledCounter?: number; pulledLocalChanges?: boolean | null; cursorDevices?: number} | null;
  syncMode?: 'bidirectional' | 'pull-only' | 'paused';
}

export async function computeTotp(secret: string, config?: Partial<TotpConfig>): Promise<{code: string; remaining: number}> {
  const cfg = normalizeTotpConfig(config);
  if (typeof native.totpWithConfig === 'function') {
    return JSON.parse(await native.totpWithConfig(secret, cfg.algorithm, cfg.digits, cfg.period));
  }
  return JSON.parse(await native.totp(secret));
}

export function parseTotpInput(value: string, overrideConfig?: Partial<TotpConfig>): {secret: string; totpConfig: TotpConfig} {
  const raw = String(value || '').trim();
  if (!raw.toLowerCase().startsWith('otpauth://')) {
    return {
      secret: raw,
      totpConfig: normalizeTotpConfig(overrideConfig),
    };
  }
  const match = raw.match(/^otpauth:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?([^#]*))?(?:#.*)?$/i);
  if (!match) {
    throw new Error('otpauth 地址格式不正确');
  }
  if ((match[1] || '').toLowerCase() !== 'totp') {
    throw new Error('仅支持 TOTP 密钥或 otpauth://totp/ 地址');
  }
  const params = new URLSearchParams(match[3] || '');
  const secret = (params.get('secret') || '').trim();
  if (!secret) {
    throw new Error('otpauth 地址缺少 secret 参数');
  }
  const rawAlg = (params.get('algorithm') || overrideConfig?.algorithm || 'SHA1').toUpperCase();
  const rawDigits = Number(params.get('digits') || overrideConfig?.digits || 6);
  const totpConfig = normalizeTotpConfig({
    algorithm: (rawAlg === 'SHA256' || rawAlg === 'SHA512' ? rawAlg : 'SHA1') as TotpAlgorithm,
    digits: (rawDigits === 8 ? 8 : 6) as 6 | 8,
    period: Number(params.get('period') || overrideConfig?.period || 30),
  });
  return {secret, totpConfig};
}

class VaultController {
  private local: LocalVault | null = null;
  private generation = 0;
  private transport: Transport | null = null;
  private connecting: Envelope | null = null;
  private busy = false;
  private mutation: Promise<void> = Promise.resolve();
  private listeners = new Set<(view: VaultView) => void>();
  private revision = 0;
  private error = '';
  private reconnectRequired = false;
  private epochTakeoverRequired = false;
  private syncMode(): 'bidirectional' | 'pull-only' | 'paused' {
    const mode = this.local?.syncMode;
    return mode === 'pull-only' || mode === 'paused' ? mode : 'bidirectional';
  }
  private summaries = new Map<string, {fingerprint: string; value: Promise<VaultDoc>}>();
  private runtime = createSyncRuntime({ run: () => this.sync(), enabled: () => !!this.local && !!this.transport && !this.reconnectRequired && this.syncMode() !== 'paused', onChange: () => this.emit() });
  coordinator = createSyncCoordinator({
    runtime: this.runtime,
    syncNow: () => this.sync(),
    getStatus: () => ({
      ...this.runtime.status(),
      ...syncDiagnostics({ state: this.local?.state, deviceId: this.local?.deviceId, writeMode: this.transport?.getCapabilities().writeMode, maintenance }),
      enabled: !!this.local && !!this.transport,
      syncMode: this.syncMode(),
      busy: this.busy,
      pending: this.local?.pending || 0,
      conflicts: this.local ? core.conflicts(this.local.state).length : 0,
      lastSuccess: this.local?.lastSuccess || 0,
      epochTakeoverRequired: this.epochTakeoverRequired,
    }),
    getConflicts: () => this.local ? core.conflicts(this.local.state).map(conflict => ({
      ...conflict,
      fields: maintenance.differences(conflict.entries),
    })) : [],
    getMode: () => this.syncMode(),
    setMode: (mode: 'bidirectional' | 'pull-only' | 'paused') => this.setSyncMode(mode),
  });
  view(): VaultView {
    return {
      ...this.runtime.status(),
      unlocked: !!this.local,
      docs: this.local ? core.materialize(this.local.state) : [],
      conflicts: this.local ? core.conflicts(this.local.state).map(conflict => ({
        ...conflict,
        fields: maintenance.differences(conflict.entries),
      })) : [],
      pending: this.local?.pending || 0,
      lastSuccess: this.local?.lastSuccess || 0,
      ...syncDiagnostics({ state: this.local?.state, deviceId: this.local?.deviceId, writeMode: this.transport?.getCapabilities().writeMode, maintenance }),
      syncMode: this.syncMode(),
      syncing: this.busy,
      error: this.error,
      reconnectRequired: this.reconnectRequired,
      epochTakeoverRequired: this.epochTakeoverRequired,
      warning: this.transport?.getCapabilities().warning || '',
      revision: this.revision,
    };
  }
  subscribe(listener: (view: VaultView) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit() {
    const ids = new Set(this.local ? core.materialize(this.local.state).map(doc => doc._id) : []);
    this.summaries.forEach((_, id) => {if (!ids.has(id)) {this.summaries.delete(id);}});
    this.revision++;
    const view = this.view();
    this.listeners.forEach(fn => fn(view));
  }
  private assert(generation: number) {
    if (this.generation !== generation) {
      throw new Error('密码库已锁定');
    }
  }
  private async makeTransport(config: Connection, masterPassword = ''): Promise<Transport> {
    const request = async (method: string, url: string, headers: object, body: string) =>
      JSON.parse(await native.request(method, url, JSON.stringify(headers), body));
    if (config.provider === 'selfhost') {
      const codec = {
        seal: async (content: string, meta: object, accountId: string, name: string) =>
          JSON.parse(await native.sealSelfhost(content, JSON.stringify(meta), accountId, name)),
        open: async (wire: object, meta: object, accountId: string, name: string) =>
          JSON.parse(await native.openSelfhost(JSON.stringify(wire), JSON.stringify(meta), accountId, name, masterPassword)),
      };
      return createSelfhostTransport(request, config, codec, {}, true);
    }
    const directory = core.syncUrl(config.url, config.allowHttp);
    const probeId = await native.randomId();
    return createTransport(
      request,
      directory,
      () => probeId,
      {writeMode: config.writeMode},
    );
  }
  private async loginSelfhost(params: SelfhostLogin, previous?: Connection | null): Promise<SelfhostSession> {
    const session = await loginSelfhost(selfhostRequest, params, previous, await resolveMobileDeviceLabel());
    return {...session, allowHttp: false};
  }
  async joinSelfhost(params: SelfhostLogin): Promise<Connection> {
    if (this.busy || await native.readLocal()) throw new Error('本机已有密码库，请解锁后在同步设置中接入同一个库');
    if (!params.masterPassword) throw new Error('请输入密码库主密码');
    await this.lock();
    const generation = this.generation;
    this.busy = true;
    this.emit();
    let session: SelfhostSession | undefined;
    try {
      session = await this.loginSelfhost(params);
      this.assert(generation);
      await native.configure(JSON.stringify(session));
      const bootstrap = await this.makeTransport(session, params.masterPassword);
      await bootstrap.probe();
      const remote = await bootstrap.read();
      this.assert(generation);
      if (!remote) throw new Error('此账号还没有密码库，请选择创建新库');
      this.connecting = remote.envelope;
      this.transport = await this.makeTransport(session);
      await this.unlock(params.masterPassword);
      return { provider: 'selfhost', url: session.url, username: session.username, accountId: session.accountId, allowHttp: false };
    } catch (failure) {
      await revokeSelfhost(selfhostRequest, session).catch(() => {});
      await this.lock();
      throw failure;
    } finally { this.busy = false; this.emit(); this.schedule(); }
  }
  async connect(config: Connection, expected?: {vaultId: string; epoch: string}) {
    if (this.busy) {
      throw new Error('请等待当前操作结束');
    }
    config = { ...config, url: new URL(config.url.trim()).toString() };
    core.syncUrl(config.url, config.allowHttp);
    await this.lock();
    const generation = this.generation;
    this.busy = true;
    this.error = '';
    this.epochTakeoverRequired = false;
    this.emit();
    try {
      await native.configure(JSON.stringify(config));
      this.assert(generation);
      const transport = await this.makeTransport(config);
      const capabilities = await transport.probe();
      this.assert(generation);
      await native.configure(JSON.stringify({...config, writeMode: capabilities.writeMode}));
      this.assert(generation);
      const remote = await transport.read();
      this.assert(generation);
      if (!remote) {
        throw new Error('此目录没有密码库，请先在电脑插件启用手机同步');
      }
      core.envelopeHeader(remote.envelope);
      if (expected && (expected.vaultId !== remote.envelope.vaultId || expected.epoch !== remote.envelope.epoch)) {
        throw new Error('电脑端已更换密码库或同步代次，请重新生成配对码');
      }
      await native.stageConnection(JSON.stringify(remote.envelope));
      this.assert(generation);
      this.transport = transport;
      this.connecting = remote.envelope;
      this.epochTakeoverRequired = false;
    } catch (error) {
      await native.cancelConnection();
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  async changeServer(config: Connection) {
    if (this.busy || !this.local) throw new Error('请解锁密码库并等待当前同步结束');
    const generation = this.generation;
    this.busy = true;
    this.emit();
    try {
      return await this.queue(async () => {
        this.assert(generation);
        const current = this.local;
        if (!current) throw new Error('密码库已锁定');
        config = {...config, url: new URL(config.url.trim()).toString()};
        const saved = await native.getConnection();
        const old = saved ? JSON.parse(saved) as Connection : null;
        const same = old && old.provider === config.provider && core.syncUrl(old.url, old.allowHttp) === core.syncUrl(config.url, config.allowHttp);
        const assertCurrent = () => this.assert(generation);
        const transport = await this.makeTransport({...config, writeMode: undefined});
        try {
          await native.configure(JSON.stringify(config));
          assertCurrent();
          const next = await journal.prepareServerChange({
            transport, state: current.state, seed: !old, assertCurrent,
            randomId: () => native.randomId(), verifySeed: true, allowSeedRetry: !old,
            encode: async (value: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify(value))),
            cursor: same ? current.remoteCursor : undefined,
            decrypt: async (envelope: Envelope) => {
              const h = core.envelopeHeader(envelope);
              if (h.protocol !== current.state.protocol || h.vaultId !== current.state.vaultId || h.epoch !== current.state.epoch) throw new Error('目标同步文件不匹配');
              return JSON.parse(await native.decryptEnvelope(JSON.stringify(envelope)));
            },
          });
          let queue = outbox.normalizeOutbox(current.outbox);
          if (!same) {
            queue = {...queue, entries: []};
            if (next.needsUpload) {
              queue = await outbox.seedSnapshotOutbox(queue, next.state, current.deviceId, {
                encryptPayload: async (payload: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify({
                  state: {vaultId: next.state.vaultId, epoch: next.state.epoch, protocol: next.state.protocol, payload},
                }))),
              });
            }
          }
          assertCurrent();
          const connection = {...config, writeMode: next.writeMode};
          await native.configure(JSON.stringify(connection));
          await this.persist({...current, state: next.state, remoteCursor: next.cursor, outbox: queue,
            lastSuccess: same ? current.lastSuccess : 0}, generation, {preserveOutbox: !same});
          this.coordinator.stop();
          this.transport = transport;
          this.reconnectRequired = false;
          this.epochTakeoverRequired = false;
          this.error = '';
          this.schedule();
          return {...connection, password: ''};
        } catch (failure) {
          await native.cancelConnection();
          throw failure;
        }
      });
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  async configureSelfhost(params: SelfhostLogin): Promise<Connection> {
    if (this.busy || !this.local) throw new Error('请解锁密码库并等待当前同步结束');
    if (!params.masterPassword || !await native.verifyCurrentPassword(params.masterPassword)) throw new Error('请输入当前密码库的正确主密码');
    if (params.seed && !params.confirmed) throw new Error('请确认已导出加密备份并迁移到空密码库');
    const generation = this.generation;
    const saved = await native.getConnection();
    const previous = saved ? JSON.parse(saved) as Connection : null;
    const bound = previous?.provider === 'selfhost' ? previous : null;
    if (previous && !bound) {
      if (this.reconnectRequired || this.syncMode() === 'paused') throw new Error('请先恢复并完成原密码库同步');
      await this.sync();
      if (this.local?.pending || this.view().conflicts.length) throw new Error('请先完成原密码库同步并处理冲突');
    }
    this.assert(generation);
    if (this.busy || !this.local) throw new Error('请等待同步结束后再重试');
    this.busy = true;
    this.emit();
    try {
      return await this.queue(async () => {
        this.assert(generation);
        const current = this.local;
        if (!current) throw new Error('密码库已锁定');
        const session = await this.loginSelfhost(params, bound);
        let committed = false;
        try {
          this.assert(generation);
          await native.configure(JSON.stringify(session));
          const transport = await this.makeTransport(session);
          if (bound && connectionIdentity(bound) === connectionIdentity(session)) {
            await transport.probe();
            this.assert(generation);
            await native.commitConnection();
          } else {
            const assertCurrent = () => this.assert(generation);
            const next = await journal.prepareServerChange({
              transport, state: current.state, seed: Boolean(params.seed), assertCurrent,
              randomId: () => native.randomId(), verifySeed: true, allowSeedRetry: true,
              encode: async (value: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify(value))),
              decrypt: async (envelope: Envelope) => JSON.parse(await native.decryptEnvelope(JSON.stringify(envelope))),
            });
            let queue = { ...outbox.normalizeOutbox(current.outbox), entries: [] };
            if (next.needsUpload) {
              queue = await outbox.seedSnapshotOutbox(queue, next.state, current.deviceId, {
                encryptPayload: async (payload: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify({
                  state: { vaultId: next.state.vaultId, epoch: next.state.epoch, protocol: next.state.protocol, payload },
                }))),
              });
            }
            await this.persist({ ...current, state: next.state, remoteCursor: next.cursor, outbox: queue, lastSuccess: Date.now() }, generation, { preserveOutbox: true });
          }
          committed = true;
          this.coordinator.stop();
          this.transport = transport;
          this.reconnectRequired = false;
          this.epochTakeoverRequired = false;
          this.error = '';
          this.schedule();
          return { provider: 'selfhost', url: session.url, username: session.username, accountId: session.accountId, allowHttp: false };
        } finally {
          if (!committed) {
            await native.cancelConnection().catch(() => {});
            await revokeSelfhost(selfhostRequest, session).catch(() => {});
          }
        }
      });
    } finally { this.busy = false; this.emit(); }
  }
  async resumeConnection() {
    if (this.local || this.busy) {
      return false;
    }
    const generation = this.generation;
    const envelope = await native.resumeConnection();
    this.assert(generation);
    if (!envelope) {
      return false;
    }
    const remote = JSON.parse(envelope);
    core.envelopeHeader(remote);
    const config = await native.getConnection();
    this.assert(generation);
    if (!config) {
      throw new Error('已保存的连接无法读取，请检查设备安全存储');
    }
    const transport = await this.makeTransport(JSON.parse(config));
    this.assert(generation);
    this.connecting = remote;
    this.transport = transport;
    this.emit();
    return true;
  }
  async cancelConnection() {
    await this.lock();
    await native.cancelConnection();
  }
  async unlock(password: string, biometric = false) {
    const generation = this.generation;
    const envelope = this.connecting
      ? JSON.stringify(this.connecting)
      : await native.readLocal();
    if (!envelope) {
      throw new Error('请先连接电脑端初始化的密码库');
    }
    const content = biometric
      ? await native.biometric(false, envelope)
      : await native.unlock(envelope, password);
    this.assert(generation);
    const parsed = JSON.parse(String(content));
    let local: LocalVault;
    if (this.connecting) {
      let state: SyncState;
      let remoteCursor: {revision: number; snapshotId: string} | undefined;
      if (parsed?.kind === journal.MANIFEST_KIND) {
        if (!this.transport) throw new Error('WebDAV 连接未就绪，请重新扫描配对码');
        const remote = await this.transport.read();
        if (!remote) throw new Error('云端同步文件已删除，请重新连接');
        const loaded = await journal.readJournalRemote({
          remote,
          transport: this.transport,
          decrypt: async (envelope: Envelope) => JSON.parse(await native.decryptEnvelope(JSON.stringify(envelope))),
          cursor: null,
        });
        if (!loaded) throw new Error('云端密码库不存在');
        state = loaded.state;
        remoteCursor = loaded.cursor;
      } else {
        core.validateState(parsed);
        state = parsed;
      }
      local = {
        state,
        deviceId: await native.randomId(),
        pending: 0,
        lastSuccess: Date.now(),
        remoteCursor,
      };
    } else {
      if (
        !parsed.state ||
        !/^[a-zA-Z0-9-]{8,100}$/.test(parsed.deviceId || '')
      ) {
        throw new Error('本地密码库格式异常');
      }
      core.validateState(parsed.state);
      local = parsed;
    }
    this.assert(generation);
    const header = core.envelopeHeader(JSON.parse(envelope));
    if (
      local.state.vaultId !== header.vaultId ||
      local.state.epoch !== header.epoch
    ) {
      throw new Error('密码库标识不一致');
    }
    await native.saveLocal(JSON.stringify(local));
    this.assert(generation);
    await native.commitConnection();
    this.assert(generation);
    this.local = local;
    this.connecting = null;
    this.error = '';
    this.reconnectRequired = false;
    const config = await native.getConnection();
    this.assert(generation);
    if (config) {
      this.transport = await this.makeTransport(JSON.parse(config));
    }
    this.emit();
    this.schedule();
  }
  async lock() {
    this.generation++;
    this.summaries.clear();
    this.local = null;
    this.connecting = null;
    this.transport = null;
    this.error = '';
    this.reconnectRequired = false;
    this.epochTakeoverRequired = false;
    this.coordinator.stop();
    this.emit();
    await native.lock();
  }
  nativeLocked() {
    this.generation++;
    this.summaries.clear();
    this.local = null;
    this.connecting = null;
    this.transport = null;
    this.reconnectRequired = false;
    this.epochTakeoverRequired = false;
    this.coordinator.stop();
    this.emit();
  }
  async createLocalVault(password: string, connection?: Connection | SelfhostLogin) {
    if (this.busy) {
      throw new Error('请等待当前操作结束');
    }
    if (!password || password.length < 8) {
      throw new Error('新密码库主密码至少需要 8 个字符');
    }
    if (await native.readLocal()) {
      throw new Error('本机已有密码库，请先解锁或清除后再创建');
    }
    if (typeof native.createSession !== 'function') {
      throw new Error('当前原生版本不支持本机创建密码库');
    }
    await this.lock();
    const generation = this.generation;
    this.busy = true;
    this.error = '';
    this.epochTakeoverRequired = false;
    this.emit();
    let selfhostSession: SelfhostSession | undefined;
    let savedLocal = false;
    try {
      const vaultId = await native.randomId();
      const epoch = await native.randomId();
      const deviceId = await native.randomId();
      this.assert(generation);
      let state = core.createState(vaultId, epoch, deviceId, [
        { _id: 'group/default', name: '默认分组', parentId: '', sort: 0 },
      ]);
      const deviceLabel = await resolveMobileDeviceLabel();
      state = maintenance.recordSyncCursor(state, state, deviceId, deviceLabel, 'bidirectional', undefined, { platform: 'Android' });
      await native.createSession(password, vaultId, epoch, state.protocol);
      this.assert(generation);

      let local: LocalVault;
      let transport: Transport | null = null;
      if (connection?.url?.trim()) {
        const selfhost = connection.provider === 'selfhost';
        if (selfhost) selfhostSession = await this.loginSelfhost({ ...connection, masterPassword: password });
        const config = selfhostSession || { ...connection, url: new URL(connection.url.trim()).toString() };
        if (!selfhost) core.syncUrl(config.url, config.allowHttp);
        await native.configure(JSON.stringify(config));
        this.assert(generation);
        transport = await this.makeTransport(config);
        const capabilities = await transport.probe();
        this.assert(generation);
        const existingRemote = await transport.read();
        this.assert(generation);
        if (existingRemote) {
          throw new Error('目标 WebDAV 目录已有密码库，请选择空目录或连接已有密码库');
        }
        await native.configure(JSON.stringify({ ...config, writeMode: capabilities.writeMode }));
        const published = await journal.publishJournal({
          remote: {},
          transport,
          state,
          outboxEntries: [],
          encode: async (value: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify(value))),
          randomId: () => native.randomId(),
        });
        if (!published.ok) {
          throw new Error('未能写入 WebDAV 同步目录，请检查目录读写权限');
        }
        let cursor = published.cursor;
        if (selfhost) {
          const checked = await journal.readJournalRemote({ remote: await transport.read(), transport,
            decrypt: async (envelope: Envelope) => JSON.parse(await native.decryptEnvelope(JSON.stringify(envelope))) });
          if (!checked || checked.state.vaultId !== vaultId || checked.state.epoch !== epoch) throw new Error('无法读回服务器上的新密码库');
          state = checked.state; cursor = checked.cursor;
        }
        local = {
          state,
          deviceId,
          pending: 0,
          lastSuccess: Date.now(),
          remoteCursor: cursor,
        };
      } else {
        local = {
          state,
          deviceId,
          pending: 0,
          lastSuccess: 0,
        };
      }
      this.assert(generation);
      await native.saveLocal(JSON.stringify(local));
      savedLocal = true;
      this.assert(generation);
      if (transport) {
        await native.commitConnection();
      } else {
        await native.cancelConnection().catch(() => {});
      }
      this.local = local;
      this.connecting = null;
      this.transport = transport;
      this.error = '';
      this.reconnectRequired = false;
      this.epochTakeoverRequired = false;
    } catch (failure) {
      if (!savedLocal) await revokeSelfhost(selfhostRequest, selfhostSession).catch(() => {});
      await native.cancelConnection().catch(() => {});
      await native.lock().catch(() => {});
      throw failure;
    } finally {
      this.busy = false;
      this.emit();
      this.schedule();
    }
  }
  async takeoverEpoch(newPassword: string) {
    if (!this.local || !this.transport) {
      throw new Error('当前未连接 WebDAV 同步目录，无法接管同步代次');
    }
    if (!newPassword) {
      throw new Error('请输入新的密码库主密码');
    }
    if (this.busy) {
      throw new Error('请等待当前操作结束');
    }
    const generation = this.generation;
    const currentLocal = this.local;
    const stored = await native.getConnection();
    const connection = stored ? JSON.parse(stored) as Connection : null;
    if (connection?.provider === 'selfhost' && currentLocal.pending) throw new Error('本机有待同步的修改，请先导出加密备份并保留本机数据');
    const transport = connection?.provider === 'selfhost' ? await this.makeTransport(connection, newPassword) : this.transport;
    this.busy = true;
    this.error = '';
    this.epochTakeoverRequired = false;
    this.emit();
    try {
      const remote = await transport.read();
      this.assert(generation);
      if (!remote?.envelope) {
        throw new Error('云端同步目录为空，无法接管');
      }
      core.envelopeHeader(remote.envelope);
      if (remote.envelope.vaultId !== currentLocal.state.vaultId) {
        throw new Error('云端目录属于其他密码库，不能接管');
      }
      await native.unlock(JSON.stringify(remote.envelope), newPassword);
      this.assert(generation);
      const loaded = await journal.readJournalRemote({
        remote,
        transport: connection?.provider === 'selfhost' ? await this.makeTransport(connection) : transport,
        decrypt: async (envelope: Envelope) => JSON.parse(await native.decryptEnvelope(JSON.stringify(envelope))),
        cursor: null,
      });
      this.assert(generation);
      if (!loaded?.state) {
        throw new Error('云端密码库状态为空，无法接管');
      }
      const nextState = core.validateState(loaded.state);
      const nextLocal: LocalVault = {
        ...currentLocal,
        state: nextState,
        remoteCursor: loaded.cursor,
        outbox: outbox.emptyOutbox(),
        pending: 0,
        lastSuccess: Date.now(),
        snapshots: [],
      };
      await native.saveLocal(JSON.stringify(nextLocal));
      this.assert(generation);
      this.local = nextLocal;
      if (connection?.provider === 'selfhost') this.transport = await this.makeTransport(connection);
      this.summaries.clear();
      this.error = '';
      this.reconnectRequired = false;
      this.epochTakeoverRequired = false;
      this.schedule();
      return this.coordinator.getStatus();
    } catch (error) {
      if (connection?.provider === 'selfhost') await this.lock();
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }
  private queue<T>(action: () => Promise<T>): Promise<T> {
    const result = this.mutation.then(action);
    this.mutation = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  private async persist(local: LocalVault, generation: number, options: {preserveOutbox?: boolean} = {}) {
    this.assert(generation);
    const previous = this.local;
    if (options.preserveOutbox) {
      const queue = outbox.normalizeOutbox(local.outbox);
      local = {...local, outbox: queue, pending: queue.entries.length};
    } else if (previous?.state && local.state) {
      const sameEpoch = previous.state.vaultId === local.state.vaultId && previous.state.epoch === local.state.epoch;
      if (!sameEpoch) {
        const queue = outbox.emptyOutbox();
        local = {...local, outbox: queue, remoteCursor: undefined, pending: 0};
      } else {
        let queue = outbox.normalizeOutbox(previous.outbox);
        if (!previous.outbox && previous.pending > 0) {
          queue = await outbox.seedSnapshotOutbox(queue, previous.state, previous.deviceId, {
            encryptPayload: async (payload: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify({state: {vaultId: local.state.vaultId, epoch: local.state.epoch, protocol: local.state.protocol, payload}}))),
          });
        }
        const changes = outbox.collectLocalChanges(previous.state, local.state, previous.deviceId);
        if (changes.length) {
          queue = await outbox.appendOutbox(queue, changes, {
            deviceId: previous.deviceId,
            encryptPayload: async (payload: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify({state: {vaultId: local.state.vaultId, epoch: local.state.epoch, protocol: local.state.protocol, payload}}))),
          });
        }
        local = {...local, outbox: queue, pending: queue.entries.length};
      }
    } else if (local.state) {
      const queue = outbox.normalizeOutbox(local.outbox);
      local = {...local, outbox: queue, pending: queue.entries.length};
    }
    if (this.local && this.local.state !== local.state && core.stable(this.local.state) !== core.stable(local.state)) {
      local = {...local, managementRevision: (this.local.managementRevision || 0) + 1, snapshots: maintenance.changed(this.local.state, local.state) ? maintenance.snapshot(local.snapshots || this.local.snapshots, this.local.state, '修改或同步前', await native.randomId(), Date.now(), {nextState: local.state}) : local.snapshots || this.local.snapshots};
      this.assert(generation);
    }
    await native.saveLocal(JSON.stringify(local));
    this.assert(generation);
    this.local = local;
    this.emit();
  }
  async manage(params: {action: string; snapshotId?: string; ids?: string[]; id?: string; name?: string; revision?: number; confirmed?: boolean; groupId?: string; offset?: number; protocol?: number}) {
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (!this.local) { throw new Error('密码库已锁定'); }
      if (params.action === 'status') {
        const result = await maintenance.inspectWithTitles(this.local, this.local.deviceId, async (doc: VaultDoc) => (await this.summary(doc)).title || '');
        this.assert(generation);
        return result;
      }
      if (params.action === 'preview') {
        const result = await maintenance.previewWithTitles(this.local, params, async (doc: VaultDoc) => (await this.summary(doc)).title || '');
        this.assert(generation);
        return result;
      }
      await this.persist(maintenance.apply(this.local, this.local.deviceId, params), generation);
      this.schedule();
      return maintenance.inspect(this.local, this.local.deviceId);
    });
  }
  async decrypt(doc: VaultDoc): Promise<VaultDoc> {
    const generation = this.generation;
    const value = JSON.parse(await native.decryptFields(JSON.stringify(doc)));
    this.assert(generation);
    return value;
  }
  private summaryFields(doc: VaultDoc): VaultDoc {
    return {
      _id: doc._id,
      title: doc.title || '',
      username: doc.username || '',
      link: doc.link || '',
      cardholder: doc.cardholder || '',
      number: doc.number || '',
      fullName: doc.fullName || '',
      phone: doc.phone || '',
      email: doc.email || '',
      ...(Array.isArray(doc.uris) ? {uris: doc.uris} : {}),
    };
  }
  private summaryFingerprint(fields: VaultDoc): string {
    const uriKey = Array.isArray(fields.uris)
      ? fields.uris.map(u => `${u?.uri || ''}:${u?.match || ''}`).join('\x1f')
      : '';
    return [
      fields._id,
      fields.title || '',
      fields.username || '',
      fields.link || '',
      fields.cardholder || '',
      fields.number || '',
      fields.fullName || '',
      fields.phone || '',
      fields.email || '',
      uriKey,
    ].join('\x1e');
  }
  private buildSummary(doc: VaultDoc, plain: VaultDoc): VaultDoc & {cardLast4?: string} {
    const cleanNum = String(plain.number || '').replace(/\s+/g, '');
    const cardLast4 = cleanNum ? cleanNum.slice(-4) : '';
    const uris = Array.isArray(plain.uris) && plain.uris.length
      ? normalizeUrisInput(plain.uris)
      : (plain.link ? [{uri: plain.link, match: normalizeMatchMode('domain')}] : []);
    return {
      ...doc,
      number: undefined,
      title: plain.title,
      username: plain.username,
      link: plain.link || uris[0]?.uri || '',
      uris,
      cardholder: plain.cardholder,
      ...(cardLast4 ? {cardLast4} : {}),
      fullName: plain.fullName,
      phone: plain.phone,
      email: plain.email,
      tags: entryTags(doc),
      totpConfig: normalizeTotpConfig(doc.totpConfig),
      hasPasskey: Array.isArray(doc.passkeys) && doc.passkeys.length > 0,
      passkeysCount: Array.isArray(doc.passkeys) ? doc.passkeys.length : 0,
    };
  }
  async summary(doc: VaultDoc): Promise<VaultDoc & {cardLast4?: string}> {
    const generation = this.generation;
    if (!this.local) {
      throw new Error('密码库已锁定');
    }
    const fields = this.summaryFields(doc);
    const fingerprint = this.summaryFingerprint(fields);
    let cached = this.summaries.get(doc._id);
    if (!cached || cached.fingerprint !== fingerprint) {
      const value = this.decrypt(fields);
      cached = {fingerprint, value};
      this.summaries.set(doc._id, cached);
      value.catch(() => {
        if (this.summaries.get(doc._id)?.value === value) {
          this.summaries.delete(doc._id);
        }
      });
    }
    const plain = await cached.value;
    this.assert(generation);
    return this.buildSummary(doc, plain);
  }
  async summariesFor(docs: VaultDoc[]): Promise<(VaultDoc & {cardLast4?: string})[]> {
    const generation = this.generation;
    if (!this.local) {
      throw new Error('密码库已锁定');
    }
    if (!docs.length) {
      return [];
    }
    if (typeof native.decryptFieldsBatch !== 'function') {
      return Promise.all(docs.map(doc => this.summary(doc)));
    }
    const fingerprints: string[] = new Array(docs.length);
    const misses: {index: number; doc: VaultDoc; fields: VaultDoc; fingerprint: string}[] = [];
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const fields = this.summaryFields(doc);
      const fingerprint = this.summaryFingerprint(fields);
      fingerprints[i] = fingerprint;
      const cached = this.summaries.get(doc._id);
      if (!cached || cached.fingerprint !== fingerprint) {
        misses.push({index: i, doc, fields, fingerprint});
      }
    }
    if (misses.length) {
      const batchPromise = native
        .decryptFieldsBatch(JSON.stringify(misses.map(m => m.fields)))
        .then(raw => JSON.parse(raw) as VaultDoc[]);
      for (let i = 0; i < misses.length; i++) {
        const miss = misses[i];
        const value = batchPromise.then(list => list[i]);
        this.summaries.set(miss.doc._id, {fingerprint: miss.fingerprint, value});
        value.catch(() => {
          if (this.summaries.get(miss.doc._id)?.value === value) {
            this.summaries.delete(miss.doc._id);
          }
        });
      }
      await batchPromise;
      this.assert(generation);
    }
    const results: (VaultDoc & {cardLast4?: string})[] = new Array(docs.length);
    for (let i = 0; i < docs.length; i++) {
      const doc = docs[i];
      const cached = this.summaries.get(doc._id);
      const plain = await cached!.value;
      results[i] = this.buildSummary(doc, plain);
    }
    this.assert(generation);
    return results;
  }
  async decryptAllAccounts(): Promise<VaultDoc[]> {
    const generation = this.generation;
    if (!this.local) {
      throw new Error('密码库已锁定');
    }
    const accounts = core
      .materialize(this.local.state)
      .filter(doc => doc._id.startsWith('account/'));
    if (!accounts.length) {
      return [];
    }
    if (typeof native.decryptFieldsBatch === 'function') {
      const plains = JSON.parse(
        await native.decryptFieldsBatch(JSON.stringify(accounts)),
      ) as VaultDoc[];
      this.assert(generation);
      return accounts.map((account, i) => ({ ...account, ...plains[i] }));
    }
    const decrypted = await Promise.all(
      accounts.map(async account => {
        const plain = await this.decrypt(account);
        return { ...account, ...plain };
      }),
    );
    this.assert(generation);
    return decrypted;
  }
  async exportEncryptedBackup(): Promise<string> {
    const generation = this.generation;
    if (!this.local) {
      throw new Error('密码库已锁定');
    }
    const envelope = await native.readLocal();
    if (!envelope) {
      throw new Error('无法读取本地加密数据');
    }
    this.assert(generation);
    const backup = {
      type: 'utpm-encrypted-backup',
      version: 1,
      vaultId: this.local.state.vaultId,
      epoch: this.local.state.epoch,
      exportedAt: Date.now(),
      envelope: JSON.parse(envelope),
    };
    return JSON.stringify(backup, null, 2);
  }
  async importEncryptedBackup(
    backupText: string,
    password: string,
  ): Promise<number> {
    return this.queue(() => this.restoreBackup(backupText, password));
  }
  async previewEncryptedBackup(backupText: string, password: string) {
    return this.queue(async () => {
      const { envelope, currentEnvelope } = await this.readBackup(backupText);
      const content = await native.previewBackup(JSON.stringify(envelope), password);
      const { state } = this.validateBackupContent(envelope, content) as {state: SyncState};
      return {
        accounts: core.materialize(state).filter(doc => doc._id.startsWith('account/')).length,
        merge: Boolean(currentEnvelope),
        connected: Boolean(await native.getConnection()),
      };
    });
  }
  private async readBackup(backupText: string) {
    let parsed: any;
    try {
      parsed = JSON.parse(backupText.trim());
    } catch (_) {
      throw new Error('备份文件格式错误，非有效 JSON');
    }
    if (parsed.type !== 'utpm-encrypted-backup' || parsed.version !== 1 || !parsed.envelope) {
      throw new Error('不支持的备份文件格式');
    }
    const currentEnvelope = await native.readLocal();
    if (currentEnvelope && core.stable(core.envelopeHeader(JSON.parse(currentEnvelope))) !== core.stable(core.envelopeHeader(parsed.envelope))) {
      throw new Error('备份属于其他密码库或同步代次，未覆盖本机数据');
    }
    return { envelope: parsed.envelope, currentEnvelope };
  }
  private validateBackupContent(envelope: Envelope, content: string) {
    const localContent = JSON.parse(String(content));
    if (
      !localContent.state ||
      !/^[a-zA-Z0-9-]{8,100}$/.test(localContent.deviceId || '')
    ) {
      throw new Error('备份文件内部密码库格式异常');
    }
    core.validateState(localContent.state);
    const header = core.envelopeHeader(envelope);
    if (
      localContent.state.vaultId !== header.vaultId ||
      localContent.state.epoch !== header.epoch
    ) {
      throw new Error('密码库标识不一致');
    }
    return localContent;
  }
  private async restoreBackup(backupText: string, password: string): Promise<number> {
    const { envelope, currentEnvelope } = await this.readBackup(backupText);
    await this.lock();
    const generation = this.generation;
    const config = await native.getConnection();
    const content = await native.unlock(JSON.stringify(envelope), password);
    this.assert(generation);
    const localContent: LocalVault = this.validateBackupContent(envelope, content);
    let queue = outbox.emptyOutbox();
    if (currentEnvelope) {
      const current = JSON.parse(await native.decryptEnvelope(currentEnvelope));
      core.validateState(current.state);
      localContent.state = core.merge(current.state, localContent.state);
      localContent.deviceId = current.deviceId;
      localContent.snapshots = maintenance.snapshot(maintenance.mergeSnapshots(current.snapshots, localContent.snapshots), current.state, '文件恢复前', await native.randomId());
      localContent.lastSuccess = Number(current.lastSuccess) || 0;
      localContent.remoteCursor = current.remoteCursor;
      localContent.syncMode = current.syncMode;
      localContent.managementRevision = (current.managementRevision || 0) + 1;
      queue = {...outbox.normalizeOutbox(current.outbox), entries: []};
    } else {
      localContent.deviceId = await native.randomId();
      localContent.lastSuccess = 0;
      localContent.remoteCursor = undefined;
      localContent.syncMode = undefined;
      localContent.managementRevision = 0;
    }
    const transport = config ? await this.makeTransport(JSON.parse(config)) : null;
    if (transport) {
      const {vaultId, epoch, protocol} = localContent.state;
      queue = await outbox.seedSnapshotOutbox(queue, localContent.state, localContent.deviceId, {
        encryptPayload: async (payload: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify({
          state: {vaultId, epoch, protocol, payload},
        }))),
      });
    }
    localContent.outbox = queue;
    localContent.pending = queue.entries.length;
    this.assert(generation);
    await native.saveLocal(JSON.stringify(localContent));
    this.assert(generation);
    await native.commitConnection();
    this.assert(generation);
    this.local = localContent;
    this.connecting = null;
    this.error = '';
    this.reconnectRequired = false;
    this.transport = transport;
    if (this.syncMode() === 'paused') this.coordinator.pause();
    else this.coordinator.resume();
    this.emit();
    this.schedule();
    const accountCount = core
      .materialize(localContent.state)
      .filter(d => d._id.startsWith('account/')).length;
    return accountCount;
  }
  async saveAccount(plain: VaultDoc) {
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (!this.local) {
        throw new Error('密码库已锁定');
      }
      const existingRecords = this.local.state.records[plain._id] || [];
      if (existingRecords.length > 1) {
        throw new Error('请先处理此账号的同步冲突');
      }
      const existing = existingRecords.length === 1 ? existingRecords[0]?.doc || undefined : undefined;
      const targetType = Object.prototype.hasOwnProperty.call(plain, 'templateType')
        ? plain.templateType
        : entryType(existing || plain);
      if (!existing && !ENTRY_TYPES.includes(targetType as (typeof ENTRY_TYPES)[number])) {
        throw new Error('不支持的条目类型');
      }
      if (existing && entryType(existing) !== targetType) {
        throw new Error('不能把已有条目转换为其他类型');
      }
      plain = {...plain, templateType: targetType as VaultDoc['templateType']};
      if (
        !plain.title?.trim() ||
        !this.view().docs.some(
          doc => doc._id === plain.groupId && doc._id.startsWith('group/'),
        )
      ) {
        throw new Error('请填写账号名称并选择有效分组');
      }
      if (existing) {
        const old = await this.decrypt(existing);
        // An editor carries its original encrypted record fingerprint to reject stale saves.
        if (plain._base !== core.stable(existing)) {
          throw new Error('账号已被同步更新，请重新打开后编辑');
        }
        if (old.password && old.password !== plain.password) {
          plain = {
            ...plain,
            passwordHistory: [
              ...(old.passwordHistory || []),
              { value: old.password, updateAt: Date.now() },
            ].slice(-10),
          };
        }
      }
      if (plain.totp) {
        const parsed = parseTotpInput(plain.totp, plain.totpConfig);
        await computeTotp(parsed.secret, parsed.totpConfig);
        plain = {...plain, totp: parsed.secret, totpConfig: parsed.totpConfig};
      } else if (plain.totpConfig) {
        plain = {...plain, totpConfig: normalizeTotpConfig(plain.totpConfig)};
      }
      if (Array.isArray(plain.uris)) {
        const uris = normalizeUrisInput(plain.uris, plain.link);
        plain = {...plain, uris, link: plain.link !== undefined ? plain.link : (uris[0]?.uri || '')};
      } else if (plain.link) {
        plain = {...plain, uris: normalizeUrisInput([], plain.link)};
      }
      if (Array.isArray(plain.customFields)) {
        plain = {...plain, customFields: normalizeCustomFieldsInput(plain.customFields)};
      }
      if (Array.isArray(plain.passkeys)) {
        if (plain.passkeys.length && !isLoginEntry(plain)) {
          throw new Error('仅登录账号支持通行密钥');
        }
        plain = {...plain, passkeys: normalizePasskeysInput(plain.passkeys)};
      }
      plain = {
        ...plain,
        tags: normalizeTags(Array.isArray(plain.tags) ? plain.tags : []),
      };
      delete plain.tagsVersion;
      const doc = { ...plain };
      delete doc._base;
      const encrypted = JSON.parse(
        await native.encryptFields(JSON.stringify(doc)),
      );
      this.assert(generation);
      const state = core.write(
        this.local.state,
        this.local.deviceId,
        doc._id,
        encrypted,
      );
      await this.persist(
        { ...this.local, state, pending: this.local.pending + 1 },
        generation,
      );
      this.schedule();
    });
  }
  async saveGroup(doc: VaultDoc, original?: VaultDoc) {
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (!this.local || !doc.name?.trim()) {
        throw new Error('请输入分组名称');
      }
      if ((this.local.state.records[doc._id] || []).length > 1) {
        throw new Error('请先处理此分组的同步冲突');
      }
      const groups = new Map(
        this.view()
          .docs.filter(d => d._id.startsWith('group/'))
          .map(d => [d._id, d]),
      );
      if (
        original &&
        core.stable(original) !== core.stable(groups.get(doc._id))
      ) {
        throw new Error('分组已变化，请重新打开');
      }
      let parent = doc.parentId;
      const seen = new Set([doc._id]);
      while (parent) {
        if (seen.has(parent) || !groups.has(parent)) {
          throw new Error('父分组无效或形成循环');
        }
        seen.add(parent);
        parent = groups.get(parent)?.parentId;
      }
      const state = core.write(
        this.local.state,
        this.local.deviceId,
        doc._id,
        doc,
      );
      await this.persist(
        { ...this.local, state, pending: this.local.pending + 1 },
        generation,
      );
      this.schedule();
    });
  }
  async remove(doc: VaultDoc) {
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (!this.local) {
        throw new Error('密码库已锁定');
      }
      const current = this.view().docs.find(d => d._id === doc._id);
      if (core.stable(current) !== core.stable(doc)) {
        throw new Error('记录已变化，请刷新后再删除');
      }
      if ((this.local.state.records[doc._id] || []).length > 1) {
        throw new Error('请先处理同步冲突');
      }
      if (
        doc._id.startsWith('group/') &&
        this.view().docs.some(
          d => d.groupId === doc._id || d.parentId === doc._id,
        )
      ) {
        throw new Error('请先移动或删除账号与子分组');
      }
      const state = core.write(
        this.local.state,
        this.local.deviceId,
        doc._id,
        null,
      );
      await this.persist(
        { ...this.local, state, pending: this.local.pending + 1 },
        generation,
      );
      this.schedule();
    });
  }
  async resolve(conflict: Conflict, index: number, copyIndex = -1) {
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (
        !this.local ||
        core.stable(conflict.entries) !==
          core.stable(this.local.state.records[conflict.id])
      ) {
        throw new Error('冲突版本已变化，请刷新');
      }
      let state = core.resolve(
        this.local.state,
        this.local.deviceId,
        conflict.id,
        index,
      );
      if (copyIndex >= 0) {
        const doc = conflict.entries[copyIndex]?.doc;
        if (!doc || !conflict.id.startsWith('account/')) {
          throw new Error('仅账号可以另存');
        }
        const copy = { ...doc, _id: 'account/' + (await native.randomId()) };
        this.assert(generation);
        state = core.write(state, this.local.deviceId, copy._id, copy);
      }
      await this.persist(
        { ...this.local, state, pending: this.local.pending + 1 },
        generation,
      );
      this.schedule();
    });
  }
  schedule() {
    if (!this.local || !this.transport) {
      return;
    }
    this.coordinator.schedule();
  }
  wake() { this.coordinator.wake(); }
  async setSyncMode(mode: 'bidirectional' | 'pull-only' | 'paused') {
    if (!['bidirectional', 'pull-only', 'paused'].includes(mode)) throw new Error('同步模式无效');
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (!this.local) throw new Error('密码库已锁定');
      await this.persist({...this.local, syncMode: mode}, generation, {preserveOutbox: true});
      if (mode === 'paused') this.coordinator.pause();
      else { this.coordinator.resume(); this.schedule(); }
      return this.coordinator.getStatus();
    });
  }
  async sync() {
    if (!this.local || !this.transport || this.busy || this.reconnectRequired || this.syncMode() === 'paused') {
      return this.coordinator.getStatus();
    }
    const generation = this.generation;
    const transport = this.transport;
    this.busy = true;
    this.error = '';
    this.epochTakeoverRequired = false;
    this.emit();
    try {
      await runSyncCoordinator({
        runtime: this.runtime,
        readRemote: async () => {
          const remote = await transport.read();
          return journal.readJournalRemote({
            remote,
            transport,
            decrypt: async (envelope: Envelope) => {
              try { return JSON.parse(await native.decryptEnvelope(JSON.stringify(envelope))); }
              catch (failure) {
                if (this.generation !== generation || !this.local) throw new Error('密码库已锁定，同步已暂停');
                throw failure;
              }
            },
            cursor: this.local?.remoteCursor,
          });
        },
        mergeRemote: async (remote: Remote | null): Promise<PreparedSync> => {
          this.assert(generation);
          if (!remote) {
            throw new Error('云端同步文件已删除，请在电脑重新建立同步');
          }
          if (remote.envelope.protocol !== core.JOURNAL_PROTOCOL) {
            throw Object.assign(new Error('云端同步协议版本不兼容，请确保所有设备已更新至最新版本'), {code: 'SYNC_GENERATION_CHANGED'});
          }
          const remoteState: SyncState = remote.state || JSON.parse(await native.decryptEnvelope(JSON.stringify(remote.envelope)));
          this.assert(generation);
          core.validateState(remoteState);
          if (
            remoteState.vaultId !== remote.envelope.vaultId ||
            remoteState.epoch !== remote.envelope.epoch || remoteState.protocol !== remote.envelope.protocol
          ) {
            throw new Error('云端密码库标识不一致');
          }
          let merged!: SyncState;
          const deviceLabel = await resolveMobileDeviceLabel();
          await this.queue(async () => {
            this.assert(generation);
            if (!this.local) {
              throw new Error('密码库已锁定');
            }
            merged = maintenance.recordSyncCursor(core.merge(this.local.state, remoteState), remoteState, this.local.deviceId, deviceLabel, this.syncMode(), undefined, { platform: 'Android' });
            await this.persist({ ...this.local, state: merged }, generation);
          });
          return { merged, remoteState, remoteJournal: remote, ...outbox.prepareSyncOutbox(this.local?.outbox) };
        },
        writeRemote: async (prepared: PreparedSync, remote: Remote) => {
          const published = await journal.publishJournal({
            remote,
            transport,
            state: prepared.merged,
            outboxEntries: prepared.outboxEntries,
            encode: async (value: unknown) => JSON.parse(await native.encryptEnvelope(JSON.stringify(value))),
            randomId: () => native.randomId(),
          });
          if (published.ok) prepared.remoteCursor = published.cursor;
          return published.ok;
        },
        getWriteMode: () => transport.getCapabilities().writeMode,
        assertCurrent: () => this.assert(generation),
        getSyncMode: () => this.syncMode(),
        invalidateRemoteCache: () => transport.invalidateCache?.(),
        commit: async (prepared: PreparedSync, remote: Remote, context: {uploaded: boolean; mode: 'bidirectional' | 'pull-only' | 'paused'}) => this.queue(async () => {
          this.assert(generation);
          if (!this.local) {
            throw new Error('密码库已锁定');
          }
          const unchanged = core.stable(this.local.state) === core.stable(prepared.merged);
          const remaining = outbox.commitSyncOutbox(this.local.outbox, prepared.outboxIds, context.uploaded);
          await this.persist(
            {
              ...this.local,
              outbox: remaining,
              remoteCursor: prepared.remoteCursor || remote.cursor || this.local.remoteCursor,
              pending: remaining.entries.length,
              lastSuccess: Date.now(),
            },
            generation,
            {preserveOutbox: true},
          );
          if (context.mode === 'bidirectional' && !unchanged) this.schedule();
        }),
        onFailure: (error: unknown) => {
          if (this.generation !== generation) return false;
          transport.invalidateCache?.();
          const code = (error as {code?: string})?.code;
          this.error = error instanceof Error ? error.message : '同步失败';
          this.reconnectRequired = code === 'SYNC_GENERATION_CHANGED';
          this.epochTakeoverRequired = code === 'SYNC_EPOCH_TAKEOVER';
          if (classifyError(error).retry && outbox.normalizeOutbox(this.local?.outbox).entries.length) {
            return this.queue(async () => {
              this.assert(generation);
              if (!this.local) return false;
              const retried = outbox.retryAllOutbox(this.local.outbox);
              if (retried) await this.persist({...this.local, outbox: retried, pending: retried.entries.length}, generation, {preserveOutbox: true});
              return true;
            });
          }
          return true;
        }
      });
    } catch (error) {
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }
}
export const vault = new VaultController();
export { core };
