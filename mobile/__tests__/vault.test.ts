// The controller tests exercise lifecycle and concurrent I/O with a native boundary mock.
// Actual JVM cipher/scrypt/TOTP compatibility is covered by VaultCryptoTest.
jest.mock('react-native', () => {
  const crypto = require('crypto');
  const Buffer = require('buffer').Buffer;
  const core = require('../../public/mobile-sync-core');
  const fixture = require('../android/app/src/test/resources/desktop-vault.json');
  const state = {local: null as string | null, remote: fixture.envelope as any, etag: '"1"', objects: new Map<string, {body: string; etag: string}>(), connection: {url: 'https://nas.example.invalid/dav/', username: 'test', allowHttp: false, writeMode: 'conditional' as 'conditional' | 'lock'}, lockToken: null as string | null, paused: null as null | (() => Promise<void>), key: false, failSave: false, activePassword: null as string | null, activeHeader: null as any};
  let pendingConfig: any = null;
  let staged: {config: any; envelope: string} | null = null;
  const probes = new Map<string, {body: string; etag: string}>();
  let probeRevision = 0;
  const commit = () => { if (pendingConfig) { state.connection = pendingConfig; pendingConfig = null; staged = null; } };
  const key = Buffer.from(fixture.keyHex, 'hex');
  const decrypt = (envelope: any) => {
    if (!state.key) { throw new Error('locked'); }
    const cipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'hex'));
    cipher.setAAD(Buffer.from(core.stable(core.envelopeHeader(envelope)))); cipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    return Buffer.concat([cipher.update(Buffer.from(envelope.ciphertext, 'hex')), cipher.final()]).toString();
  };
  const baseHeader = {
    app: fixture.envelope.app,
    protocol: 3,
    vaultId: fixture.envelope.vaultId,
    epoch: fixture.envelope.epoch,
    salt: fixture.envelope.salt,
    passwordHash: fixture.envelope.passwordHash,
  };
  const encrypt = (text: string) => {
    if (!state.key) { throw new Error('locked'); }
    const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const parsed = JSON.parse(text);
    const header = {...(state.activeHeader || baseHeader), protocol: (parsed.state || parsed).protocol || 3}; cipher.setAAD(Buffer.from(core.stable(header)));
    const encrypted = Buffer.concat([cipher.update(text), cipher.final()]);
    return {...header, iv: iv.toString('hex'), tag: cipher.getAuthTag().toString('hex'), ciphertext: encrypted.toString('hex')};
  };
  const transform = (doc: any, encode: boolean) => {
    if (!state.key) { throw new Error('locked'); }
    const field = (value: string) => {
      if (!value) { return ''; }
      if (encode) { const iv = crypto.randomBytes(12); const cipher = crypto.createCipheriv('aes-256-gcm', key, iv); const encrypted = Buffer.concat([cipher.update(value), cipher.final()]); return 'v2:' + iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + encrypted.toString('hex'); }
      const parts = value.split(':'); const cipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'hex')); cipher.setAuthTag(Buffer.from(parts[2], 'hex')); return Buffer.concat([cipher.update(Buffer.from(parts[3], 'hex')), cipher.final()]).toString();
    };
    core.FIELDS.forEach((name: string) => { if (doc[name]) { doc[name] = field(doc[name]); } });
    if (doc.uris) { doc.uris = doc.uris.map((entry: any) => ({...entry, uri: entry.uri ? field(entry.uri) : ''})); }
    if (doc.customFields) { doc.customFields = doc.customFields.map((entry: any) => ({...entry, name: entry.name ? field(entry.name) : '', value: entry.value ? field(entry.value) : ''})); }
    if (doc.passwordHistory) { doc.passwordHistory = doc.passwordHistory.map((entry: any) => ({...entry, value: field(entry.value)})); }
    return JSON.stringify(doc);
  };
  return {NativeModules: {VaultNative: {
    __test: state, __encrypt: encrypt, __decrypt: decrypt,
    configure: async (text: string) => { pendingConfig = JSON.parse(text); }, cancelConnection: async () => { pendingConfig = null; staged = null; }, commitConnection: async () => { commit(); },
    stageConnection: async (envelope: string) => { staged = {config: {...pendingConfig}, envelope}; },
    resumeConnection: async () => { if (!staged) { return null; } pendingConfig = {...staged.config}; return staged.envelope; },
    getConnection: async () => { const config = {...(pendingConfig || state.connection)}; delete config.password; return JSON.stringify(config); }, readLocal: async () => state.local,
    previewBackup: async (envelope: string, password: string) => { if (password !== fixture.password) { throw new Error('wrong password'); } return decrypt(JSON.parse(envelope)); },
    unlock: async (envelope: string, password: string) => {
      const expectedPwd = state.activePassword || fixture.password;
      if (password !== expectedPwd) { throw new Error('wrong password'); }
      const parsed = JSON.parse(envelope);
      state.activeHeader = core.envelopeHeader(parsed);
      state.key = true;
      return decrypt(parsed);
    },
    createSession: async (password: string, vaultId: string, epoch: string, protocol: number) => {
      const header = { ...baseHeader, vaultId, epoch, protocol };
      state.activeHeader = header;
      state.activePassword = password;
      state.key = true;
      return JSON.stringify(header);
    },
    decryptEnvelope: async (text: string) => {
      const envelope = JSON.parse(text);
      const remoteHeader = core.envelopeHeader(envelope);
      const active = state.activeHeader || baseHeader;
      if (remoteHeader.vaultId === active.vaultId && remoteHeader.epoch !== active.epoch) {
        const err = new Error('云端密码库已更换主密码与同步代次') as Error & {code?: string};
        err.code = 'SYNC_EPOCH_TAKEOVER';
        throw err;
      }
      return decrypt(envelope);
    },
    lock: async () => { state.key = false; pendingConfig = null; }, touch: async () => {}, randomId: async () => crypto.randomBytes(16).toString('hex'),
    saveLocal: async (text: string) => { if (state.failSave) { state.failSave = false; throw new Error('disk full'); } state.local = JSON.stringify(encrypt(text)); commit(); },
    encryptEnvelope: async (text: string) => JSON.stringify(encrypt(text)),
    decryptFields: async (text: string) => transform(JSON.parse(text), false), encryptFields: async (text: string) => transform(JSON.parse(text), true), totp: async () => '{"code":"123456"}',
    request: async (method: string, _url: string, headersJson: string, body: string) => {
      const headers = JSON.parse(headersJson);
      if (_url.includes('/snapshot-') || _url.includes('/segment-')) {
        const current = state.objects.get(_url);
        if (method === 'GET') { return JSON.stringify({status: current ? 200 : 404, headers: {etag: current?.etag}, body: current?.body || ''}); }
        if (method === 'PUT') {
          if (state.connection.writeMode === 'lock' ? (!state.lockToken || headers.If !== '(' + state.lockToken + ')') : (headers['If-None-Match'] === '*' && current)) { return JSON.stringify({status: 412, headers: {}, body: ''}); }
          state.objects.set(_url, {body, etag: '"object-' + (++probeRevision) + '"'}); return JSON.stringify({status: 201, headers: {}, body: ''});
        }
      }
      if (_url.includes('/probe-')) {
        const current = probes.get(_url);
        if (method === 'GET') { return JSON.stringify({status: current ? 200 : 404, headers: {etag: current?.etag}, body: current?.body || ''}); }
        if (method === 'DELETE') { probes.delete(_url); return JSON.stringify({status: 204, headers: {}, body: ''}); }
        if (method === 'PUT') {
          if ((headers['If-None-Match'] === '*' && current) || (headers['If-Match'] && headers['If-Match'] !== current?.etag)) { return JSON.stringify({status: 412, headers: {}, body: ''}); }
          probes.set(_url, {body, etag: '"' + (++probeRevision) + '"'}); return JSON.stringify({status: 201, headers: {}, body: ''});
        }
      }
      if (method === 'LOCK') { if (state.lockToken) { return JSON.stringify({status: 423, headers: {}, body: ''}); } state.lockToken = '<urn:uuid:mock-lock>'; return JSON.stringify({status: 200, headers: {'lock-token': state.lockToken}, body: ''}); }
      if (method === 'UNLOCK') { state.lockToken = null; return JSON.stringify({status: 204, headers: {}, body: ''}); }
      if (method === 'GET') { if (state.paused) { const pause = state.paused; state.paused = null; await pause(); } if (!state.remote) { return JSON.stringify({status: 404, headers: {}, body: ''}); } return JSON.stringify({status: 200, headers: {etag: state.etag}, body: JSON.stringify(state.remote)}); }
      if (method === 'PUT') {
        const ok = state.connection.writeMode === 'lock'
          ? (state.lockToken && headers.If === '(' + state.lockToken + ')')
          : (headers['If-None-Match'] === '*' ? !state.remote : headers['If-Match'] === state.etag);
        if (!ok) { return JSON.stringify({status: 412, headers: {}, body: ''}); }
        state.remote = JSON.parse(body); state.etag = '"' + (Number(state.etag.replace(/"/g, '')) + 1) + '"'; return JSON.stringify({status: 204, headers: {etag: state.etag}, body: ''});
      }
      return JSON.stringify({status: 201, headers: {}, body: ''});
    },
  }}};
});

import {core, native, parseTotpInput, vault} from '../src/vault';
import {NativeModules} from 'react-native';
const fixture = require('../android/app/src/test/resources/desktop-vault.json');
const bridge = NativeModules.VaultNative;
const journal = require('../../public/mobile-sync-journal');
const stateV3 = {...fixture.state, protocol: 3, minWriter: 3};
const setRemoteV3 = (targetState = stateV3, baseUrl = 'https://nas.example.invalid/dav') => {
  const snapshotName = 'snapshot-1234567890abcdef1234567890abcdef.json';
  const snapshotPayload = journal.makeSnapshot(targetState, snapshotName, 1);
  const manifestPayload = journal.makeManifest(targetState, snapshotName, 1);
  const snapshotBody = JSON.stringify(bridge.__encrypt(JSON.stringify(snapshotPayload)));
  bridge.__test.objects.set(`${core.syncUrl(baseUrl)}${snapshotName}`, {body: snapshotBody, etag: '"object-0"'});
  bridge.__test.remote = bridge.__encrypt(JSON.stringify(manifestPayload));
  bridge.__test.etag = '"1"';
};
const setup = async () => {
  await vault.lock();
  bridge.__test.key = true;
  setRemoteV3(stateV3);
  bridge.__test.local = JSON.stringify(bridge.__encrypt(JSON.stringify({state: stateV3, deviceId: 'android-test-1234', pending: 0, lastSuccess: 0})));
  bridge.__test.key = false;
  await vault.unlock(fixture.password);
};
beforeEach(async () => { jest.useFakeTimers(); await native.cancelConnection(); bridge.__test.objects.clear(); bridge.__test.connection = {url: 'https://nas.example.invalid/dav/', username: 'test', allowHttp: false, writeMode: 'conditional'}; bridge.__test.lockToken = null; });
afterEach(async () => { await vault.lock(); jest.clearAllTimers(); jest.useRealTimers(); });

test('selfhost re-login replaces the device token without changing the local outbox or vault', async () => {
  await setup();
  const origin = 'https://selfhost.example.invalid';
  const accountId = 'a'.repeat(32);
  const oldToken = 'A'.repeat(43);
  const newToken = 'B'.repeat(43);
  bridge.__test.connection = {provider: 'selfhost', url: origin, username: 'selfhost-test', accountId, token: oldToken, allowHttp: false};
  await vault.lock();
  await vault.unlock(fixture.password);
  const account = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  await vault.saveAccount({...await vault.decrypt(account), remark: 'local selfhost edit', _base: core.stable(account)});
  const pending = vault.view().pending;
  let returnedAccount = 'c'.repeat(32);
  const oldRequest = bridge.request;
  bridge.request = async (_method: string, url: string) => JSON.stringify(url.endsWith('/status')
    ? {status: 200, headers: {}, body: '{"format":"moxia-selfhost-1"}'}
    : {status: 401, headers: {}, body: '{}'});
  bridge.verifyCurrentPassword = async (value: string) => value === fixture.password;
  bridge.selfhostAuthRequest = async (url: string, _headers: string, body: string) => {
    if (url.endsWith('/logout')) return JSON.stringify({status: 204, headers: {}, body: ''});
    expect(JSON.parse(body)).toEqual(expect.objectContaining({username: 'selfhost-test', password: 'fixture-server-password'}));
    expect(body).not.toContain(fixture.password);
    return JSON.stringify({status: 200, headers: {}, body: JSON.stringify({accountId: returnedAccount, token: newToken})});
  };
  const input = {provider: 'selfhost' as const, url: origin, username: 'selfhost-test', password: 'fixture-server-password', masterPassword: fixture.password, allowHttp: false};
  try {
    await expect(vault.sync()).rejects.toMatchObject({code: 'SYNC_AUTH'});
    const before = bridge.__test.local;
    await expect(vault.configureSelfhost(input)).rejects.toThrow('账号标识已变化');
    expect(bridge.__test.connection.token).toBe(oldToken);
    returnedAccount = accountId;
    await expect(vault.configureSelfhost(input)).resolves.toEqual({provider: 'selfhost', url: origin, username: 'selfhost-test', accountId, allowHttp: false});
    expect(bridge.__test.connection.token).toBe(newToken);
    expect(bridge.__test.local).toBe(before);
    expect(vault.view().pending).toBe(pending);
    expect((await vault.decrypt(vault.view().docs.find(doc => doc._id === account._id)!)).remark).toBe('local selfhost edit');
  } finally {
    bridge.request = oldRequest;
    delete bridge.verifyCurrentPassword;
    delete bridge.selfhostAuthRequest;
  }
});

test('server change merges the same vault and keeps the original connection if saving fails', async () => {
  await setup();
  const original = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  await vault.saveAccount({...await vault.decrypt(original), password: 'fictional-local-change', _base: core.stable(original)});
  const old = {...bridge.__test.connection};
  const next = {...old, url: 'https://new.example.invalid/dav/', password: 'fictional-dav'};
  const stored = bridge.__test.local;
  setRemoteV3(stateV3, 'https://new.example.invalid/dav/');
  bridge.__test.failSave = true;
  await expect(vault.changeServer(next)).rejects.toThrow('disk full');
  expect(bridge.__test.connection).toEqual(old);
  expect(bridge.__test.local).toBe(stored);
  await expect(vault.changeServer(next)).resolves.toMatchObject({url: next.url, password: ''});
  expect(vault.view().pending).toBeGreaterThan(0);
  expect(vault.view().unlocked).toBe(true);
  await vault.sync();
  expect(vault.view().pending).toBe(0);
  expect((await vault.decrypt(vault.view().docs.find(doc => doc._id === original._id)!)).password).toBe('fictional-local-change');
});

test('switching from selfhost to WebDAV clears the old provider and keeps local edits', async () => {
  await setup();
  const old = {provider: 'selfhost', url: 'https://selfhost.example.invalid',
    username: 'selfhost-test', accountId: 'a'.repeat(32), token: 'A'.repeat(43), allowHttp: false};
  bridge.__test.connection = old;
  await vault.lock();
  await vault.unlock(fixture.password);
  const account = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  await vault.saveAccount({...await vault.decrypt(account), remark: 'pending edit', _base: core.stable(account)});
  const next = {url: 'https://new.example.invalid/dav/', username: 'dav-test', password: 'fictional-dav', allowHttp: false};
  setRemoteV3(stateV3, next.url);
  await expect(vault.changeServer(next)).resolves.toMatchObject({url: next.url, username: next.username});
  expect(bridge.__test.connection).not.toHaveProperty('provider');
  expect(bridge.__test.connection).not.toHaveProperty('token');
  await vault.sync();
  expect(vault.view().pending).toBe(0);
  expect((await vault.decrypt(vault.view().docs.find(doc => doc._id === account._id)!)).remark).toBe('pending edit');
});

test('first WebDAV binding publishes the local vault and can retry a failed local commit', async () => {
  await setup();
  const oldConnection = bridge.__test.connection;
  const readConnection = jest.spyOn(native, 'getConnection').mockResolvedValue(null);
  bridge.__test.remote = null;
  const next = {url: 'https://new.example.invalid/dav/', username: 'dav-test', password: 'fixture-dav', allowHttp: false};
  try {
    bridge.__test.failSave = true;
    await expect(vault.changeServer(next)).rejects.toThrow('disk full');
    expect(bridge.__test.connection).toEqual(oldConnection);
    expect(bridge.__test.remote).toBeTruthy();

    await expect(vault.changeServer(next)).resolves.toMatchObject({url: next.url});
    expect(bridge.__test.connection.url).toBe(next.url);
    const manifest = JSON.parse(bridge.__decrypt(bridge.__test.remote));
    const file = bridge.__test.objects.get(core.syncUrl(next.url) + manifest.snapshot.file);
    expect(JSON.parse(bridge.__decrypt(JSON.parse(file!.body))).state).toEqual(stateV3);
  } finally {
    readConnection.mockRestore();
  }
});

test('offline unlock, edit and restart retain encrypted pending changes and password history', async () => {
  await setup();
  const original = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  const plain = await vault.decrypt(original);
  await vault.saveAccount({...plain, password: 'new-password', _base: core.stable(original)});
  expect(vault.view().pending).toBe(1);
  expect(bridge.__test.local).not.toContain('new-password');
  await vault.lock(); expect(vault.view().docs).toHaveLength(0);
  await vault.unlock(fixture.password);
  const stored = vault.view().docs.find(doc => doc._id === original._id)!;
  const decrypted = await vault.decrypt(stored);
  expect(decrypted.password).toBe('new-password');
  expect(decrypted.passwordHistory?.at(-1)?.value).toBe(plain.password);
  expect(vault.view().pending).toBe(1);
});
test('lock compatibility survives unlock and preserves pending edits while another client holds the lock', async () => {
  await setup();
  bridge.__test.connection.writeMode = 'lock';
  await vault.lock(); await vault.unlock(fixture.password);
  expect(vault.view().warning).toContain('不支持条件写入');
  const original = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  const plain = await vault.decrypt(original);
  await vault.saveAccount({...plain, username: 'lock-compatible-mobile', _base: core.stable(original)});
  bridge.__test.lockToken = '<urn:uuid:other-client>';
  await expect(vault.sync()).rejects.toThrow('其他设备正在同步，请稍后重试');
  expect(vault.view().pending).toBeGreaterThanOrEqual(1);
  bridge.__test.lockToken = null;
  await vault.sync();
  expect(vault.view().pending).toBe(0);
  expect(bridge.__test.lockToken).toBeNull();
  await vault.lock(); await vault.unlock(fixture.password);
  expect(vault.view().warning).toContain('不支持条件写入');
});

test('a validated first connection resumes after wrong password and restart without reentering WebDAV settings', async () => {
  await vault.lock(); bridge.__test.local = null;
  bridge.__test.key = true;
  setRemoteV3(stateV3, 'https://new.example.invalid/dav');
  bridge.__test.key = false;
  await vault.connect({url: 'https://new.example.invalid/dav/', username: 'new-user', password: 'fictional-webdav-password', allowHttp: false});
  expect(await native.getConnection()).not.toContain('fictional-webdav-password');
  await expect(vault.unlock('wrong')).rejects.toThrow('wrong password');
  await vault.lock();
  expect(await vault.resumeConnection()).toBe(true);
  expect(JSON.parse((await native.getConnection())!).url).toBe('https://new.example.invalid/dav/');
  await vault.unlock(fixture.password);
  expect(vault.view().unlocked).toBe(true);
  expect(await native.resumeConnection()).toBeNull();
  await vault.lock(); await vault.unlock(fixture.password);
  expect(vault.view().unlocked).toBe(true);
});

test('canceling a staged replacement retains the original local vault and active connection', async () => {
  await setup(); const original = bridge.__test.local;
  await vault.connect({url: 'https://replacement.example.invalid/dav/', username: 'replacement', password: 'fictional-password', allowHttp: false});
  await vault.cancelConnection();
  expect(await vault.resumeConnection()).toBe(false);
  expect(bridge.__test.local).toBe(original);
  expect(JSON.parse((await native.getConnection())!).url).toBe('https://nas.example.invalid/dav/');
  await vault.unlock(fixture.password);
  expect(vault.view().unlocked).toBe(true);
});

test('a failed local transaction leaves the visible vault and pending count unchanged', async () => {
  await setup(); const before = core.stable(vault.view().docs);
  bridge.__test.failSave = true;
  await expect(vault.saveGroup({_id: 'group/new', name: '新分组', parentId: ''})).rejects.toThrow('disk full');
  expect(core.stable(vault.view().docs)).toBe(before); expect(vault.view().pending).toBe(0);
});
test('remote edits merge and stale open editors cannot overwrite them', async () => {
  await setup(); const original = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  const plain = await vault.decrypt(original);
  const changed = JSON.parse(await native.encryptFields(JSON.stringify({...plain, username: 'remote-user'})));
  setRemoteV3(core.write(stateV3, 'desktop-test-5678', original._id, changed));
  await vault.sync();
  await expect(vault.saveAccount({...plain, username: 'stale-user', _base: core.stable(original)})).rejects.toThrow('同步更新');
  expect((await vault.decrypt(vault.view().docs.find(doc => doc._id === original._id)!)).username).toBe('remote-user');
});
test('offline same-record changes become a conflict and retaining both creates a second account', async () => {
  await setup(); const original = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  const plain = await vault.decrypt(original);
  await vault.saveAccount({...plain, username: 'mobile-user', _base: core.stable(original)});
  const changed = JSON.parse(await native.encryptFields(JSON.stringify({...plain, username: 'desktop-user'})));
  setRemoteV3(core.write(stateV3, 'desktop-test-5678', original._id, changed));
  await vault.sync(); expect(vault.view().conflicts).toHaveLength(1);
  await vault.resolve(vault.view().conflicts[0], 0, 1);
  await vault.sync(); expect(vault.view().conflicts).toHaveLength(0); expect(vault.view().docs.filter(d => d._id.startsWith('account/'))).toHaveLength(2);
});
test('lock during pending network I/O prevents both remote application and upload', async () => {
  await setup(); const etag = bridge.__test.etag;
  let entered!: () => void; let release!: () => void;
  const ready = new Promise<void>(resolve => { entered = resolve; });
  const paused = new Promise<void>(resolve => { release = resolve; });
  bridge.__test.paused = async () => { entered(); await paused; };
  const syncing = vault.sync(); await ready; await vault.lock(); release();
  await expect(syncing).rejects.toThrow('锁定'); expect(vault.view().unlocked).toBe(false); expect(vault.view().docs).toHaveLength(0); expect(bridge.__test.etag).toBe(etag);
});
test('wrong password leaves the controller locked and failed deletes cannot remove nonempty groups', async () => {
  await setup(); await vault.lock(); await expect(vault.unlock('wrong')).rejects.toThrow('wrong password'); expect(vault.view().unlocked).toBe(false);
  await vault.unlock(fixture.password); const group = vault.view().docs.find(d => d._id === 'group/fixture')!;
  await expect(vault.remove(group)).rejects.toThrow('子分组'); expect(vault.view().docs).toHaveLength(2);
});

test('summary cache coalesces native calls, reflects metadata and is discarded on lock', async () => {
  await setup();
  const doc = vault.view().docs.find(d => d._id === 'account/fixture')!;
  const spy = jest.spyOn(native, 'decryptFields');
  await Promise.all([vault.summary(doc), vault.summary(doc)]);
  expect(spy).toHaveBeenCalledTimes(1);
  const favorite = await vault.summary({...doc, favorite: true});
  expect(favorite.favorite).toBe(true);
  expect(spy).toHaveBeenCalledTimes(1);
  await vault.lock();
  await expect(vault.summary(doc)).rejects.toThrow('锁定');
  await vault.unlock(fixture.password);
  await vault.summary(doc);
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});

test('changed encrypted summaries are refreshed and pairing cannot connect a different generation', async () => {
  await setup();
  const doc = vault.view().docs.find(d => d._id === 'account/fixture')!;
  await vault.summary(doc);
  const changed = JSON.parse(await native.encryptFields(JSON.stringify({_id: doc._id, title: 'changed', username: '', link: ''})));
  expect((await vault.summary({...doc, ...changed})).title).toBe('changed');
  await expect(vault.connect(bridge.__test.connection, {vaultId: fixture.state.vaultId, epoch: 'different-generation'})).rejects.toThrow('重新生成配对码');
  expect(await vault.resumeConnection()).toBe(false);
});

test('a new desktop generation stops automatic retries and preserves the local vault', async () => {
  await setup();
  const before = core.stable(vault.view().docs);
  const spy = jest.spyOn(native, 'decryptEnvelope').mockRejectedValue(Object.assign(new Error('请重新连接'), {code: 'SYNC_GENERATION_CHANGED'}));
  await expect(vault.sync()).rejects.toThrow('重新连接');
  expect(vault.view().reconnectRequired).toBe(true);
  expect(core.stable(vault.view().docs)).toBe(before);
  await vault.sync();
  expect(spy).toHaveBeenCalledTimes(1);
  await vault.lock();
  expect(vault.view().reconnectRequired).toBe(false);
  spy.mockRestore();
});

test('decryptAllAccounts returns all decrypted account documents in vault', async () => {
  await setup();
  const accounts = await vault.decryptAllAccounts();
  expect(accounts.length).toBeGreaterThan(0);
  const fixtureAcc = accounts.find(a => a._id === 'account/fixture');
  expect(fixtureAcc).toBeDefined();
  expect(fixtureAcc?.password).toBeDefined();
});

test('exportEncryptedBackup and importEncryptedBackup correctly backup and restore vault', async () => {
  await setup();
  const backupJson = await vault.exportEncryptedBackup();
  const parsed = JSON.parse(backupJson);
  expect(parsed.type).toBe('utpm-encrypted-backup');
  expect(parsed.vaultId).toBe(fixture.state.vaultId);
  expect(parsed.envelope).toBeDefined();

  // Preview neither replaces nor locks the current vault, even on password failure.
  await expect(vault.previewEncryptedBackup(backupJson, 'wrong-password')).rejects.toThrow('wrong password');
  const beforePreview = await bridge.readLocal();
  const wasUnlocked = vault.view().unlocked;
  await expect(vault.previewEncryptedBackup(backupJson, fixture.password)).resolves.toMatchObject({ accounts: 1, merge: true });
  expect(await bridge.readLocal()).toBe(beforePreview);
  expect(wasUnlocked).toBe(true);
  expect(vault.view().unlocked).toBe(true);
  // Test successful restore
  const count = await vault.importEncryptedBackup(backupJson, fixture.password);
  expect(count).toBeGreaterThan(0);
  expect(vault.view().unlocked).toBe(true);
  expect(vault.view().docs.some(d => d._id === 'account/fixture')).toBe(true);
});

test('restoring an older backup uploads edits that were pending before restore', async () => {
  await setup();
  await vault.sync();
  const older = await vault.exportEncryptedBackup();
  const account = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  await vault.saveAccount({...await vault.decrypt(account), remark: 'pending restore edit', _base: core.stable(account)});
  await vault.setSyncMode('pull-only');

  await vault.importEncryptedBackup(older, fixture.password);
  expect(vault.view().syncMode).toBe('pull-only');
  expect(vault.view().pending).toBeGreaterThan(0);
  await vault.setSyncMode('bidirectional');
  await vault.sync();
  expect(vault.view().pending).toBe(0);

  const manifest = JSON.parse(bridge.__decrypt(bridge.__test.remote));
  const file = bridge.__test.objects.get(core.syncUrl('https://nas.example.invalid/dav/') + manifest.snapshot.file);
  const snapshot = JSON.parse(bridge.__decrypt(JSON.parse(file!.body)));
  const remoteAccount = core.materialize(snapshot.state).find(doc => doc._id === account._id)!;
  expect((await vault.decrypt(remoteAccount)).remark).toBe('pending restore edit');
});

test('restoring on an empty device assigns its own writer identity', async () => {
  await setup();
  const backup = await vault.exportEncryptedBackup();
  const original = JSON.parse(bridge.__decrypt(JSON.parse(bridge.__test.local)));
  bridge.__test.local = null;
  const readConnection = jest.spyOn(native, 'getConnection').mockResolvedValue(null);
  try {
    await vault.importEncryptedBackup(backup, fixture.password);
    const restored = JSON.parse(bridge.__decrypt(JSON.parse(bridge.__test.local)));
    expect(restored.deviceId).not.toBe(original.deviceId);
    expect(restored.remoteCursor).toBeUndefined();
    const group = vault.view().docs.find(doc => doc._id.startsWith('group/'))!;
    const onOriginal = core.write(original.state, original.deviceId, group._id, {...group, name: 'Original edit'});
    const onRestored = core.write(restored.state, restored.deviceId, group._id, {...group, name: 'Restored edit'});
    expect(core.merge(onOriginal, onRestored).records[group._id]).toHaveLength(2);
  } finally {
    readConnection.mockRestore();
  }
});

test('editing and backup roundtrips preserve tags, type and unknown fields without replacing unsynced data', async () => {
  await setup();
  let original = vault.view().docs.find(doc => doc._id === 'account/fixture')!;
  const changed = {...original, templateType: 'note', tags: ['fixture-tag'], unknownMetadata: {kept: true}};
  setRemoteV3(core.write(stateV3, 'desktop-test-5678', original._id, changed));
  await vault.sync();
  original = vault.view().docs.find(doc => doc._id === original._id)!;
  const plain = await vault.decrypt(original);
  await vault.saveAccount({...plain, remark: 'fictional-note-update', _base: core.stable(original)});
  const backup = await vault.exportEncryptedBackup();
  original = vault.view().docs.find(doc => doc._id === original._id)!;
  await vault.saveAccount({...await vault.decrypt(original), remark: 'fictional-pending-newer', _base: core.stable(original)});
  await vault.importEncryptedBackup(backup, fixture.password);
  const restored = vault.view().docs.find(doc => doc._id === original._id)!;
  expect(restored.templateType).toBe('note'); expect(restored.tags).toEqual(['fixture-tag']); expect(restored.unknownMetadata).toEqual({kept: true});
  expect((await vault.decrypt(restored)).remark).toBe('fictional-pending-newer');
  await vault.saveAccount({_id: 'account/new-card', title: 'New Card', groupId: original.groupId, templateType: 'card', cardholder: 'Alice', number: '4111111111111234', uris: [{uri: 'https://bank.example.com', match: 'host'}]});
  const cardDoc = vault.view().docs.find(doc => doc._id === 'account/new-card')!;
  expect((await vault.summary(cardDoc)).cardLast4).toBe('1234');
  expect((await vault.summary(cardDoc)).number).toBeUndefined();
  const other = JSON.parse(backup); other.envelope.epoch = 'other-epoch-1234';
  const before = bridge.__test.local;
  await expect(vault.importEncryptedBackup(JSON.stringify(other), fixture.password)).rejects.toThrow('其他密码库或同步代次');
  expect(bridge.__test.local).toBe(before);
});


test('protocol 3 shared recovery survives native persistence and a second sync', async () => {
  await setup();
  await vault.sync();
  expect(bridge.__test.remote.protocol).toBe(3);
  const doc = vault.view().docs.find(row => row._id.startsWith('account/'))!;
  await vault.remove(doc);
  await vault.sync();
  let info = await vault.manage({action: 'status'});
  expect(info.recovery).toHaveLength(1);
  expect(info.snapshots.length).toBeGreaterThan(0);
  await vault.manage({action: 'recovery.restore', id: info.recovery[0].id, revision: info.revision, confirmed: true});
  await vault.sync();
  expect(vault.view().docs.some(row => row._id === doc._id)).toBe(true);
  await vault.lock();
  await vault.unlock(fixture.password);
  expect((await vault.manage({action: 'status'})).protocol).toBe(3);
  expect(vault.view().docs.some(row => row._id === doc._id)).toBe(true);
});

test('Android protocol 3 stores journal files through native encryption and preserves pull-only edits', async () => {
  await setup();
  await vault.sync();
  expect(bridge.__test.remote.protocol).toBe(3);
  expect(bridge.__test.objects.size).toBe(2);

  let account = vault.view().docs.find(row => row._id.startsWith('account/'))!;
  await vault.saveAccount({...await vault.decrypt(account), username: 'fixture-journal-edit', _base: core.stable(account)});
  await vault.sync();
  expect(bridge.__test.objects.size).toBe(3);

  await vault.setSyncMode('pull-only');
  account = vault.view().docs.find(row => row._id.startsWith('account/'))!;
  await vault.saveAccount({...await vault.decrypt(account), remark: 'fictional-pull-only-note', _base: core.stable(account)});
  const remoteBefore = JSON.stringify(bridge.__test.remote);
  const objectsBefore = bridge.__test.objects.size;
  await vault.sync();
  expect(JSON.stringify(bridge.__test.remote)).toBe(remoteBefore);
  expect(bridge.__test.objects.size).toBe(objectsBefore);
  expect(vault.view().pending).toBeGreaterThan(0);

  await vault.setSyncMode('bidirectional');
  await vault.sync();
  expect(bridge.__test.objects.size).toBe(objectsBefore + 1);
  expect(vault.view().pending).toBe(0);

  await vault.lock();
  await vault.connect({url: 'https://nas.example.invalid/dav/', username: 'test', password: 'fixture-dav-password', allowHttp: false});
  await vault.unlock(fixture.password);
  expect(vault.view().protocol).toBe(3);
  expect(vault.view().docs.some(row => row._id.startsWith('account/'))).toBe(true);
});

test('Android createLocalVault creates offline or WebDAV vault independently and resets cleanly', async () => {
  bridge.__test.local = null;
  bridge.__test.remote = null;
  bridge.__test.objects.clear();
  bridge.__test.activeHeader = null;
  bridge.__test.activePassword = null;

  await vault.createLocalVault('fictional-android-master', {
    url: 'https://nas.example.invalid/dav/new/',
    username: 'mobile-user',
    password: 'dav-password',
    allowHttp: false,
  });
  expect(vault.view().unlocked).toBe(true);
  expect(vault.view().docs.some(d => d._id === 'group/default')).toBe(true);
  expect(bridge.__test.remote).toBeTruthy();

  await vault.saveAccount({
    _id: 'account/mobile-created',
    title: 'Mobile Created',
    username: 'alice',
    password: 'strong-secret-password',
    templateType: 'login',
    groupId: 'group/default',
    tags: ['work'],
  });
  expect(vault.view().docs.some(d => d._id === 'account/mobile-created')).toBe(true);

  await vault.lock();
  await vault.unlock('fictional-android-master');
  expect(vault.view().unlocked).toBe(true);
  expect(vault.view().docs.some(d => d._id === 'account/mobile-created')).toBe(true);
});

test('Android detects remote epoch takeover and takeoverEpoch rebinds with new master password', async () => {
  bridge.__test.activeHeader = null;
  bridge.__test.activePassword = null;
  await setup();
  await vault.sync();

  const newEpochState = { ...stateV3, epoch: 'epoch-takeover-next-123456' };
  const snapshotName = 'snapshot-abcdef1234567890abcdef1234567890.json';
  const snapshotPayload = journal.makeSnapshot(newEpochState, snapshotName, 1);
  const manifestPayload = journal.makeManifest(newEpochState, snapshotName, 1);

  bridge.__test.activeHeader = {
    app: 'utpm-mobile-sync',
    protocol: 3,
    vaultId: stateV3.vaultId,
    epoch: newEpochState.epoch,
    salt: fixture.envelope.salt,
    passwordHash: fixture.envelope.passwordHash,
  };
  bridge.__test.activePassword = 'new-epoch-password';
  const nextSnapBody = JSON.stringify(bridge.__encrypt(JSON.stringify(snapshotPayload)));
  bridge.__test.objects.set('https://nas.example.invalid/dav/utpm-sync-v1/' + snapshotName, { body: nextSnapBody, etag: '"snap-next"' });
  bridge.__test.remote = bridge.__encrypt(JSON.stringify(manifestPayload));
  bridge.__test.etag = '"manifest-next"';
  bridge.__test.activeHeader = null;
  bridge.__test.activePassword = fixture.password;

  await expect(vault.sync()).rejects.toThrow();
  expect(vault.view().epochTakeoverRequired).toBe(true);

  bridge.__test.activePassword = 'new-epoch-password';
  const takenOver = await vault.takeoverEpoch('new-epoch-password');
  expect(takenOver.epochTakeoverRequired).toBe(false);
  expect(vault.view().epochTakeoverRequired).toBe(false);
});

test('TOTP links replace previous settings and reject invalid input', () => {
  const uri = 'otpauth://totp/test?secret=JBSWY3DPEHPK3PXP';
  expect(parseTotpInput(uri, {algorithm: 'SHA512', digits: 8, period: 60}).totpConfig)
    .toEqual({algorithm: 'SHA1', digits: 6, period: 30});
  for (const suffix of ['digits=7', 'algorithm=invalid', 'period=9', 'period=30.5']) {
    expect(() => parseTotpInput(uri + '&' + suffix)).toThrow();
  }
});
