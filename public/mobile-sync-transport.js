'use strict'

const { syncError } = require('./mobile-sync-runtime')
const { byteLength } = require('./mobile-sync-core')

// request(method, url, headers, body) must not follow redirects or disable TLS validation.
function createTransport (requestAdapter, directory, randomId, options = {}) {
  const file = directory + 'vault.json'
  const cache = options.cache || {}
  const leases = new Map()
  const checkResponse = response => {
    const codes = { 401: 'SYNC_AUTH', 403: 'SYNC_FORBIDDEN', 429: 'SYNC_RATE', 507: 'SYNC_QUOTA' }
    const retry = response.headers['retry-after'] || ''
    const retryAfterMs = Math.max(0, Math.min(3600000, /^\d+$/.test(retry) ? Number(retry) * 1000 : (Date.parse(retry) || 0) - Date.now()))
    if (codes[response.status]) throw syncError(codes[response.status], 'WebDAV 请求失败（HTTP ' + response.status + '）', { retryAfterMs })
    if (response.status >= 500) throw syncError('SYNC_SERVER', 'WebDAV 服务暂不可用（HTTP ' + response.status + '）', { retryAfterMs })
    return response
  }
  const request = async (...args) => checkResponse(await requestAdapter(...args))
  const send = request
  let writeMode = options.writeMode || 'conditional'
  const warning = () => writeMode === 'lock' ? '此服务不支持条件写入，已使用独占锁兼容模式。同一密码库的上传会串行执行；其他设备占用时需重试。所有设备须使用支持兼容模式的新版本。' : ''
  const requireETag = response => {
    const etag = response.headers.etag
    if (!etag || etag.startsWith('W/')) throw new Error('WebDAV 未提供强 ETag，无法安全同步')
    return etag
  }
  const lockBody = '<?xml version="1.0" encoding="utf-8"?><d:lockinfo xmlns:d="DAV:"><d:lockscope><d:exclusive/></d:lockscope><d:locktype><d:write/></d:locktype><d:owner>utpm-sync</d:owner></d:lockinfo>'
  const acquire = async url => {
    const response = await send('LOCK', url, { 'Content-Type': 'application/xml', Depth: '0', Timeout: 'Second-60' }, lockBody)
    if (response.status === 423 || response.status === 412) return null
    const token = response.headers['lock-token']
    if (![200, 201].includes(response.status) || !/^<[^<>\s\r\n]+>$/.test(token || '')) throw new Error('WebDAV 不支持可靠独占锁（HTTP ' + response.status + '），此服务仅可用于原有备份，无法双向同步')
    const seconds = /^Second-(\d+)$/i.exec(response.headers.timeout || '')
    leases.set(token, Date.now() + (seconds ? Number(seconds[1]) : 60) * 1000)
    return token
  }
  const refreshLease = async (url, token) => {
    if ((leases.get(token) || 0) - Date.now() >= 25000) return
    const response = await send('LOCK', url, { If: '(' + token + ')', Timeout: 'Second-60' }, '')
    const seconds = /^Second-(\d+)$/i.exec(response.headers.timeout || '')
    if (response.status !== 200 || (response.headers['lock-token'] && response.headers['lock-token'] !== token) || (seconds && Number(seconds[1]) < 25)) throw syncError('SYNC_BUSY', 'WebDAV 锁有效期不足，请稍后重试')
    leases.set(token, Date.now() + (seconds ? Number(seconds[1]) : 60) * 1000)
  }
  const release = async (url, token) => {
    try {
      const response = await request('UNLOCK', url, { 'Lock-Token': token }, '')
      if (response.status !== 204) throw new Error('WebDAV 独占锁释放失败（HTTP ' + response.status + '）；请等待锁到期后重试')
    } finally { leases.delete(token) }
  }
  const read = async () => {
    const response = await send('GET', file, cache.file === file && cache.etag ? { 'If-None-Match': cache.etag } : {}, '')
    if (response.status === 304) {
      if (!cache.envelope || cache.file !== file) throw syncError('SYNC_FORMAT', '服务器返回了无缓存的未修改响应')
      return { envelope: cache.envelope, etag: cache.etag }
    }
    if (response.status === 404) { delete cache.etag; delete cache.envelope; return null }
    if (response.status !== 200) throw new Error('读取同步文件失败（HTTP ' + response.status + '）')
    // LOCK on a new file creates an empty resource. An interrupted initialization
    // can leave it behind; an established vault still refuses to sync a null remote.
    if (response.body === '') return null
    requireETag(response)
    let envelope
    try { envelope = JSON.parse(response.body) } catch (_) { throw new Error('同步文件格式异常') }
    Object.assign(cache, { file, envelope, etag: response.headers.etag, bytes: response.body.length })
    return { envelope, etag: response.headers.etag }
  }
  const objectUrl = name => {
    if (!/^(snapshot|segment)-[a-f0-9-]{8,100}\.json$/i.test(String(name || ''))) throw new Error('同步对象名称无效')
    return directory + name
  }
  const readObject = async name => {
    const url = objectUrl(name)
    const response = await send('GET', url, {}, '')
    if (response.status === 404) return null
    if (response.status !== 200) throw new Error('读取同步对象失败（HTTP ' + response.status + '）')
    if (!response.body) throw new Error('同步对象内容为空')
    const etag = requireETag(response)
    let envelope
    try { envelope = JSON.parse(response.body) } catch (_) { throw new Error('同步对象格式异常') }
    return {envelope, etag, bytes: byteLength(response.body)}
  }
  const writeAt = async (url, envelope, etag) => {
    const body = JSON.stringify(envelope)
    // Authenticated envelope headers and hex ciphertext use ASCII on every host.
    if (byteLength(body) > 32 * 1024 * 1024) throw syncError('SYNC_SIZE', '同步文件超过 32 MiB，请先备份并维护同步代次')
    if (url === file) { delete cache.etag; delete cache.envelope }
    if (writeMode === 'lock') {
      const token = await acquire(url)
      if (!token) {
        if (url !== file) throw syncError('SYNC_BUSY', '其他设备正在同步，请稍后重试')
        return false
      }
      try {
        const current = await send('GET', url, {}, '')
        if (![200, 404].includes(current.status)) throw new Error('读取锁定的同步文件失败（HTTP ' + current.status + '）')
        if (etag ? current.status !== 200 || requireETag(current) !== etag : current.status === 200 && current.body !== '') return false
        await refreshLease(url, token)
        const response = await send('PUT', url, { 'Content-Type': 'application/json', If: '(' + token + ')' }, body)
        if ([412, 423].includes(response.status)) return false
        if (![200, 201, 204].includes(response.status)) throw new Error('上传同步文件失败（HTTP ' + response.status + '）')
        return true
      } finally {
        // A failed UNLOCK does not change the PUT result (or its original error).
        // The server can release the remaining lease when it expires.
        await release(url, token).catch(() => {})
      }
    }
    const response = await send('PUT', url, { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) }, body)
    if (response.status === 412) return false
    if (![200, 201, 204].includes(response.status)) throw new Error('上传同步文件失败（HTTP ' + response.status + '）')
    return true
  }
  const put = (envelope, etag) => writeAt(file, envelope, etag)
  const putObject = (name, envelope) => writeAt(objectUrl(name), envelope, null)
  const probe = async () => {
    const collection = await request('MKCOL', directory, {}, '')
    if (![200, 201, 204, 405].includes(collection.status)) throw new Error('创建同步目录失败（HTTP ' + collection.status + '）')
    const url = directory + 'probe-' + randomId() + '.json'
    let etag
    try {
      const created = await request('PUT', url, { 'If-None-Match': '*', 'Content-Type': 'application/json' }, '{"probe":1}')
      if (![200, 201, 204].includes(created.status)) throw new Error('WebDAV 不支持创建同步文件')
      const initial = await request('GET', url, {}, '')
      etag = initial.headers.etag
      if (initial.status !== 200 || !etag || etag.startsWith('W/')) throw new Error('WebDAV 缺少强 ETag')
      const invalid = await request('PUT', url, { 'If-Match': '"utpm-invalid-etag"', 'Content-Type': 'application/json' }, '{"probe":2}')
      const duplicate = await request('PUT', url, { 'If-None-Match': '*', 'Content-Type': 'application/json' }, '{"probe":3}')
      const unchanged = await request('GET', url, {}, '')
      if (invalid.status !== 412 || duplicate.status !== 412 || unchanged.status !== 200 || unchanged.body !== initial.body || unchanged.headers.etag !== etag) {
        // Probe a standards-based lock fallback rather than allowing blind PUT.
        const token = await acquire(url)
        if (!token) throw new Error('WebDAV 测试文件被锁定，请重试')
        try {
          const before = await request('GET', url, {}, '')
          requireETag(before)
          const second = await acquire(url)
          if (second) {
            await release(url, second)
            throw new Error('WebDAV 未执行独占锁，无法安全双向同步')
          }
          const unguarded = await request('PUT', url, { 'Content-Type': 'application/json' }, '{"probe":"unguarded"}')
          const wrong = await request('PUT', url, { 'Content-Type': 'application/json', If: '(<urn:uuid:utpm-invalid-lock>)' }, '{"probe":"invalid-lock"}')
          const checked = await request('GET', url, {}, '')
          if (![412, 423].includes(unguarded.status) || ![412, 423].includes(wrong.status) || checked.status !== 200 || checked.body !== before.body || checked.headers.etag !== before.headers.etag) throw new Error('WebDAV 不支持可靠的条件写入或独占锁，无法安全双向同步；可继续使用原有备份功能')
          await refreshLease(url, token)
          const valid = await request('PUT', url, { 'Content-Type': 'application/json', If: '(' + token + ')' }, '{"probe":"valid-lock-write"}')
          const changed = await request('GET', url, {}, '')
          if (![200, 201, 204].includes(valid.status) || changed.status !== 200 || changed.body !== '{"probe":"valid-lock-write"}' || requireETag(changed) === before.headers.etag) throw new Error('WebDAV 锁定写入或版本标识异常')
          etag = changed.headers.etag
        } finally { await release(url, token) }
        // A stale token must never authorize writing after unlock/restart/expiry.
        const stale = await request('PUT', url, { 'Content-Type': 'application/json', If: '(' + token + ')' }, '{"probe":"stale-lock"}')
        const after = await request('GET', url, {}, '')
        if (![412, 423].includes(stale.status) || after.status !== 200 || after.body !== '{"probe":"valid-lock-write"}' || after.headers.etag !== etag) throw new Error('WebDAV 接受失效锁令牌，无法安全双向同步')
        writeMode = 'lock'
        return { writeMode, warning: warning() }
      }
      const nextProbe = '{"probe":4,"changed":true}'
      const valid = await request('PUT', url, { 'If-Match': etag, 'Content-Type': 'application/json' }, nextProbe)
      if (![200, 201, 204].includes(valid.status)) throw new Error('WebDAV 不支持有效版本的条件写入')
      const changed = await request('GET', url, {}, '')
      etag = changed.headers.etag
      if (changed.status !== 200 || changed.body !== nextProbe || !etag || etag.startsWith('W/') || etag === initial.headers.etag) throw new Error('WebDAV 版本标识没有随写入变化')
      writeMode = 'conditional'
      return { writeMode, warning: warning() }
    } finally {
      if (etag) await request('DELETE', url, { 'If-Match': etag }, '').catch(() => {})
    }
  }
  const archiveManifest = async (oldEpoch, envelope) => {
    const safeEpoch = String(oldEpoch || '').replace(/[^a-zA-Z0-9-]/g, '').slice(0, 100)
    if (!safeEpoch || !envelope) return false
    const archiveDir = directory + 'archive-' + safeEpoch + '/'
    try {
      const col = await send('MKCOL', archiveDir, {}, '')
      if (![200, 201, 204, 405].includes(col.status)) return false
      const res = await send('PUT', archiveDir + 'vault-' + Date.now() + '.json', { 'Content-Type': 'application/json' }, JSON.stringify(envelope))
      return [200, 201, 204].includes(res.status)
    } catch (_) {
      return false
    }
  }
  return { read, put, readObject, putObject, archiveManifest, probe, invalidateCache: () => { delete cache.etag; delete cache.envelope }, getCapabilities: () => ({ writeMode, warning: warning() }) }
}
module.exports = { createTransport }
