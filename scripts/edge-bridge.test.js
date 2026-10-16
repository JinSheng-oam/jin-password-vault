const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createEdgeBridge,
  openEnvelope,
  sealEnvelope
} = require('../public/edge-bridge.js')

const EXTENSION_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const EXTENSION_ORIGIN = 'chrome-extension://' + EXTENSION_ID

test('edge bridge envelope rejects tampering, expiry, and replay', () => {
  const secret = '1'.repeat(64)
  const replayCache = new Map()
  const now = Date.now()
  const envelope = sealEnvelope(secret, { method: 'session.status', params: {} }, { now, requestId: 'request-1', nonce: 'nonce-1' })
  assert.deepEqual(openEnvelope(secret, envelope, { now, replayCache }), { method: 'session.status', params: {} })
  assert.throws(() => openEnvelope(secret, envelope, { now, replayCache }), error => error.code === 'REQUEST_REPLAYED')

  const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -2) + 'AA', nonce: 'nonce-2' }
  assert.throws(() => openEnvelope(secret, tampered, { now, replayCache: new Map() }), error => error.code === 'ENVELOPE_AUTH_FAILED')
  assert.throws(() => openEnvelope('2'.repeat(64), { ...envelope, nonce: 'nonce-3' }, { now, replayCache: new Map() }), error => error.code === 'ENVELOPE_AUTH_FAILED')

  const expired = sealEnvelope(secret, { method: 'session.status' }, { now: now - 60000, requestId: 'request-2', nonce: 'nonce-4' })
  assert.throws(() => openEnvelope(secret, expired, { now, replayCache: new Map() }), error => error.code === 'REQUEST_EXPIRED')
})

test('edge bridge pairs one extension origin and dispatches encrypted RPC', async () => {
  let secret = ''
  let pairedOrigin = ''
  let preferredPort = 32117
  const bridge = createEdgeBridge({
    getSecret: () => secret,
    setSecret: value => { secret = value },
    removeSecret: () => { secret = '' },
    getPairedOrigin: () => pairedOrigin,
    setPairedOrigin: value => { pairedOrigin = value },
    getPreferredPort: () => preferredPort,
    setPreferredPort: value => { preferredPort = value },
    dispatch: async (method, params) => ({ method, params })
  })
  try {
    const pairing = await bridge.generatePairing()
    assert.match(pairing.code, /^utpm1:321\d\d:[a-f0-9]{64}$/)
    const pairingRequest = sealEnvelope(secret, { method: 'pair.register', params: { extensionId: EXTENSION_ID } }, { requestId: 'pair-1' })
    const pairResponse = await fetch(`http://127.0.0.1:${pairing.port}/v1/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: EXTENSION_ORIGIN },
      body: JSON.stringify(pairingRequest)
    })
    assert.equal(pairResponse.status, 200)
    assert.equal((await openEnvelope(secret, await pairResponse.json())).result.paired, true)
    assert.equal(pairedOrigin, EXTENSION_ORIGIN)

    const rpcRequest = sealEnvelope(secret, { method: 'accounts.search', params: { query: 'mail' } }, { requestId: 'rpc-1' })
    const rpcResponse = await fetch(`http://127.0.0.1:${pairing.port}/v1/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: EXTENSION_ORIGIN },
      body: JSON.stringify(rpcRequest)
    })
    const payload = await openEnvelope(secret, await rpcResponse.json())
    assert.deepEqual(payload.result, { method: 'accounts.search', params: { query: 'mail' } })

    const wrongOrigin = await fetch(`http://127.0.0.1:${pairing.port}/v1/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'chrome-extension://' + 'b'.repeat(32) },
      body: JSON.stringify(sealEnvelope(secret, { method: 'session.status', params: {} }))
    })
    assert.equal(wrongOrigin.status, 403)

    const activeSecret = secret
    const revokeResponse = await fetch(`http://127.0.0.1:${pairing.port}/v1/rpc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: EXTENSION_ORIGIN },
      body: JSON.stringify(sealEnvelope(activeSecret, { method: 'pair.revoke', params: {} }, { requestId: 'revoke-1' }))
    })
    assert.equal((await openEnvelope(activeSecret, await revokeResponse.json())).result.revoked, true)
    assert.equal(secret, '')
    assert.equal(pairedOrigin, '')
  } finally {
    await bridge.stop()
  }
})
