import { NativeModules } from 'react-native';
import { entryTags } from '../../public/entry-tags';
import * as core from '../../public/mobile-sync-core';
import type {
  Conflict,
  Envelope,
  SyncState,
  VaultDoc,
} from '../../public/mobile-sync-core';

const { createTransport } = require('../../public/mobile-sync-transport');
const { createSyncRuntime } = require('../../public/mobile-sync-runtime');
const maintenance = require('../../public/mobile-sync-maintenance');
export const native = NativeModules.VaultNative as {
  getConnection(): Promise<string | null>;
  configure(config: string): Promise<boolean>;
  commitConnection(): Promise<boolean>;
  stageConnection(envelope: string): Promise<boolean>;
  resumeConnection(): Promise<string | null>;
  cancelConnection(): Promise<boolean>;
  readLocal(): Promise<string | null>;
  unlock(envelope: string, password: string): Promise<string>;
  decryptEnvelope(envelope: string): Promise<string>;
  encryptEnvelope(content: string): Promise<string>;
  saveLocal(content: string): Promise<boolean>;
  decryptFields(doc: string): Promise<string>;
  encryptFields(doc: string): Promise<string>;
  randomId(): Promise<string>;
  scanPairing(): Promise<string>;
  exportBackupFile(content: string): Promise<boolean | null>;
  importBackupFile(): Promise<string | null>;
  decodePairing(code: string, password: string): Promise<string>;
  markPairingUsed(nonce: string, expiresAt: number): Promise<boolean>;
  generatePassword(length: number): Promise<string>;
  totp(secret: string): Promise<string>;
  copy(value: string): Promise<boolean>;
  request(
    method: string,
    url: string,
    headers: string,
    body: string,
  ): Promise<string>;
  biometricStatus(): Promise<string>;
  openAutofillSettings(): Promise<boolean>;
  biometric(enable: boolean, envelope: string): Promise<string | boolean>;
  disableBiometric(): Promise<boolean>;
  lock(): Promise<boolean>;
  touch(): Promise<boolean>;
};
export interface Connection {
  url: string;
  username: string;
  password?: string;
  allowHttp: boolean;
  writeMode?: 'conditional' | 'lock';
}
interface LocalVault {
  state: SyncState;
  deviceId: string;
  pending: number;
  lastSuccess: number;
  managementRevision?: number;
  snapshots?: {id: string; createdAt: number; reason: string; state: SyncState}[];
  protocolUpgradePending?: boolean;
}
interface Remote {
  envelope: Envelope;
  etag: string;
}
interface Transport {
  invalidateCache?(): void;
  read(): Promise<Remote | null>;
  put(envelope: Envelope, etag?: string): Promise<boolean>;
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
  warning: string;
  revision: number;
  phase?: string;
  action?: string;
  retryAt?: number;
  lastCheck?: number;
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
  private summaries = new Map<string, {fingerprint: string; value: Promise<VaultDoc>}>();
  private runtime = createSyncRuntime({ run: () => this.sync(), enabled: () => !!this.local && !!this.transport && !this.reconnectRequired, onChange: () => this.emit() });
  view(): VaultView {
    return {
      ...this.runtime.status(),
      unlocked: !!this.local,
      docs: this.local ? core.materialize(this.local.state) : [],
      conflicts: this.local ? core.conflicts(this.local.state) : [],
      pending: this.local?.pending || 0,
      lastSuccess: this.local?.lastSuccess || 0,
      syncing: this.busy,
      error: this.error,
      reconnectRequired: this.reconnectRequired,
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
  private async makeTransport(config: Connection): Promise<Transport> {
    const directory = core.syncUrl(config.url, config.allowHttp);
    const probeId = await native.randomId();
    return createTransport(
      async (method: string, url: string, headers: object, body: string) =>
        JSON.parse(
          await native.request(method, url, JSON.stringify(headers), body),
        ),
      directory,
      () => probeId,
      {writeMode: config.writeMode},
    );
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
    } catch (error) {
      await native.cancelConnection();
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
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
      core.validateState(parsed);
      local = {
        state: parsed,
        deviceId: await native.randomId(),
        pending: 0,
        lastSuccess: Date.now(),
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
    this.runtime.stop();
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
    this.runtime.stop();
    this.emit();
  }
  private queue<T>(action: () => Promise<T>): Promise<T> {
    const result = this.mutation.then(action);
    this.mutation = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  private async persist(local: LocalVault, generation: number) {
    this.assert(generation);
    if (this.local && core.stable(this.local.state) !== core.stable(local.state)) {
      local = {...local, managementRevision: (this.local.managementRevision || 0) + 1, snapshots: maintenance.changed(this.local.state, local.state) ? maintenance.snapshot(local.snapshots || this.local.snapshots, this.local.state, '修改或同步前', await native.randomId(), Date.now(), {nextState: local.state}) : local.snapshots || this.local.snapshots};
      this.assert(generation);
    }
    await native.saveLocal(JSON.stringify(local));
    this.assert(generation);
    this.local = local;
    this.emit();
  }
  async manage(params: {action: string; snapshotId?: string; ids?: string[]; id?: string; name?: string; revision?: number; confirmed?: boolean; groupId?: string; offset?: number}) {
    const generation = this.generation;
    return this.queue(async () => {
      this.assert(generation);
      if (!this.local) { throw new Error('密码库已锁定'); }
      if (params.action === 'status') {
        const result = maintenance.inspect(this.local);
        const rows: { _id: string; original: VaultDoc }[] = maintenance.rows(this.local.state, 'recovery/');
        for (const row of result.recovery) { const doc = rows.find(item => item._id === row.id)!.original; row.title = doc.name || (await this.summary(doc)).title || ''; }
        this.assert(generation);
        return result;
      }
      if (params.action === 'preview') {
        const result = maintenance.preview(this.local, params);
        const items = await Promise.all((result.rows as {id: string; doc: VaultDoc}[]).map(async row => ({id: row.id, title: row.doc.name || (await this.summary(row.doc)).title || '', type: row.doc.templateType || 'login'})));
        this.assert(generation);
        return {revision: result.revision, offset: result.offset, total: result.total, items};
      }
      if (params.action === 'upgrade' && (this.local.pending || core.conflicts(this.local.state).length)) { throw new Error('请先同步并处理冲突后升级协议'); }
      await this.persist(maintenance.apply(this.local, this.local.deviceId, params), generation);
      this.schedule();
      return maintenance.inspect(this.local);
    });
  }
  async decrypt(doc: VaultDoc): Promise<VaultDoc> {
    const generation = this.generation;
    const value = JSON.parse(await native.decryptFields(JSON.stringify(doc)));
    this.assert(generation);
    return value;
  }
  async summary(doc: VaultDoc): Promise<VaultDoc> {
    const generation = this.generation;
    if (!this.local) {
      throw new Error('密码库已锁定');
    }
    const fields = {
      _id: doc._id,
      title: doc.title || '',
      username: doc.username || '',
      link: doc.link || '',
    };
    const fingerprint = core.stable(fields);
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
    return {
      ...doc,
      title: plain.title,
      username: plain.username,
      link: plain.link,
    };
  }
  async decryptAllAccounts(): Promise<VaultDoc[]> {
    const generation = this.generation;
    if (!this.local) {
      throw new Error('密码库已锁定');
    }
    const accounts = core
      .materialize(this.local.state)
      .filter(doc => doc._id.startsWith('account/'));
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
  private async restoreBackup(backupText: string, password: string): Promise<number> {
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
    await this.lock();
    const generation = this.generation;
    const envelopeStr = JSON.stringify(parsed.envelope);
    const content = await native.unlock(envelopeStr, password);
    this.assert(generation);
    const localContent = JSON.parse(String(content));
    if (
      !localContent.state ||
      !/^[a-zA-Z0-9-]{8,100}$/.test(localContent.deviceId || '')
    ) {
      throw new Error('备份文件内部密码库格式异常');
    }
    core.validateState(localContent.state);
    const header = core.envelopeHeader(parsed.envelope);
    if (
      localContent.state.vaultId !== header.vaultId ||
      localContent.state.epoch !== header.epoch
    ) {
      throw new Error('密码库标识不一致');
    }
    if (currentEnvelope) {
      const current = JSON.parse(await native.decryptEnvelope(currentEnvelope));
      core.validateState(current.state);
      localContent.state = core.merge(current.state, localContent.state);
      localContent.deviceId = current.deviceId;
      localContent.pending = (Number(current.pending) || 0) + 1;
      localContent.snapshots = maintenance.snapshot(maintenance.mergeSnapshots(current.snapshots, localContent.snapshots), current.state, '文件恢复前', await native.randomId());
      localContent.lastSuccess = Number(current.lastSuccess) || 0;
    }
    await native.saveLocal(JSON.stringify(localContent));
    this.assert(generation);
    await native.commitConnection();
    this.assert(generation);
    this.local = localContent;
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
      const existing = core
        .materialize(this.local.state)
        .find(doc => doc._id === plain._id);
      if (!existing && Object.prototype.hasOwnProperty.call(plain, 'templateType') && plain.templateType !== 'login') {
        throw new Error('银行卡和便签新建暂未开放，已有数据可继续查看和编辑');
      }
      if (existing && existing.templateType !== plain.templateType) {
        throw new Error('不能把已有条目转换为其他类型');
      }
      if ((this.local.state.records[plain._id] || []).length > 1) {
        throw new Error('请先处理此账号的同步冲突');
      }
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
        if (!Array.isArray(plain.tags)) plain = { ...plain, tags: entryTags(old), tagsVersion: 1 };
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
            ],
          };
        }
      }
      if (plain.totp) {
        await native.totp(plain.totp);
      }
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
    this.runtime.start();
    this.runtime.schedule();
  }
  wake() { this.runtime.wake(); }
  async sync() {
    if (!this.local || !this.transport || this.busy || this.reconnectRequired) {
      return;
    }
    const generation = this.generation;
    const transport = this.transport;
    this.busy = true;
    this.error = '';
    this.runtime.begin();
    this.emit();
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const remote = await transport.read();
        this.assert(generation);
        if (!remote) {
          throw new Error('云端同步文件已删除，请在电脑重新建立同步');
        }
        if (this.local && remote.envelope.protocol < this.local.state.protocol && !this.local.protocolUpgradePending) {
          throw Object.assign(new Error('云端协议已回退，请保留本机数据并核对备份'), {code: 'SYNC_GENERATION_CHANGED'});
        }
        const remoteState: SyncState = JSON.parse(
          await native.decryptEnvelope(JSON.stringify(remote.envelope)),
        );
        this.assert(generation);
        core.validateState(remoteState);
        if (
          remoteState.vaultId !== remote.envelope.vaultId ||
          remoteState.epoch !== remote.envelope.epoch || remoteState.protocol !== remote.envelope.protocol
        ) {
          throw new Error('云端密码库标识不一致');
        }
        let merged!: SyncState;
        await this.queue(async () => {
          this.assert(generation);
          if (!this.local) {
            throw new Error('密码库已锁定');
          }
          merged = maintenance.heartbeat(core.merge(this.local.state, remoteState), this.local.deviceId, 'Android');
          await this.persist({ ...this.local, state: merged }, generation);
        });
        const envelope = JSON.parse(
          await native.encryptEnvelope(JSON.stringify(merged)),
        );
        this.assert(generation);
        const ok = core.stable(merged) === core.stable(remoteState) || await transport.put(envelope, remote.etag);
        this.assert(generation);
        if (!ok) {
          continue;
        }
        await this.queue(async () => {
          this.assert(generation);
          if (!this.local) {
            throw new Error('密码库已锁定');
          }
          const unchanged =
            core.stable(this.local.state) === core.stable(merged);
          await this.persist(
            {
              ...this.local,
              pending: unchanged ? 0 : this.local.pending,
              lastSuccess: Date.now(),
              protocolUpgradePending: false,
            },
            generation,
          );
          if (!unchanged) {
            this.schedule();
          }
        });
        this.runtime.success();
        return;
      }
      throw new Error('其他设备正在修改密码库，请稍后重试');
    } catch (error) {
      if (this.generation === generation) {
        transport.invalidateCache?.();
        this.error = error instanceof Error ? error.message : '同步失败';
        this.reconnectRequired = (error as {code?: string})?.code === 'SYNC_GENERATION_CHANGED';
        this.runtime.failure(error);
      }
      throw error;
    } finally {
      this.busy = false;
      this.emit();
    }
  }
}
export const vault = new VaultController();
export { core };
