'use strict'

// request(method, url, headers, body) must not follow redirects or disable TLS validation.
function createTransport (request, directory, randomId, options = {}) {
  const file = directory + 'vault.json'
  let writeMode = options.writeMode || 'conditional'
  const warning = () => writeMode === 'lock' ? '此服务不支持条件写入，已使用独占锁兼容模式。同一密码库的上传会串行执行；其他设备占用时需重试。所有设备须使用支持兼容模式的新版本。' : ''
  const requireETag = response => {
    const etag = response.headers.etag
    if (!etag || etag.startsWith('W/')) throw new Error('WebDAV 未提供强 ETag，无法安全同步')
    return etag
  }
  const lockBody = '<?xml version="1.0" encoding="utf-8"?><d:lockinfo xmlns:d="DAV:"><d:lockscope><d:exclusive/></d:lockscope><d:locktype><d:write/></d:locktype><d:owner>utpm-sync</d:owner></d:lockinfo>'
  const acquire = async url => {
    const response = await request('LOCK', url, { 'Content-Type': 'application/xml', Depth: '0', Timeout: 'Second-60' }, lockBody)
    if (response.status === 423 || response.status === 412) return null
    const token = response.headers['lock-token']
    if (![200, 201].includes(response.status) || !/^<[^<>\s\r\n]+>$/.test(token || '')) throw new Error('WebDAV 不支持可靠独占锁（HTTP ' + response.status + '），此服务仅可用于原有备份，无法双向同步')
    return token
  }
  const release = async (url, token) => {
    const response = await request('UNLOCK', url, { 'Lock-Token': token }, '')
    if (response.status !== 204) throw new Error('WebDAV 独占锁释放失败（HTTP ' + response.status + '）；请等待锁到期后重试')
  }
  const read = async () => {
    const response = await request('GET', file, {}, '')
    if (response.status === 404) return null
    if (response.status !== 200) throw new Error('读取同步文件失败（HTTP ' + response.status + '）')
    // LOCK on a new file creates an empty resource. An interrupted initialization
    // can leave it behind; an established vault still refuses to sync a null remote.
    if (response.body === '') return null
    requireETag(response)
    let envelope
    try { envelope = JSON.parse(response.body) } catch (_) { throw new Error('同步文件格式异常') }
    return { envelope, etag: response.headers.etag }
  }
  const put = async (envelope, etag) => {
    if (writeMode === 'lock') {
      const token = await acquire(file)
      if (!token) return false
      try {
        const current = await request('GET', file, {}, '')
        if (current.status !== 200) throw new Error('读取锁定的同步文件失败（HTTP ' + current.status + '）')
        if (etag ? requireETag(current) !== etag : current.body !== '') return false
        const response = await request('PUT', file, { 'Content-Type': 'application/json', If: '(' + token + ')' }, JSON.stringify(envelope))
        if ([412, 423].includes(response.status)) return false
        if (![200, 201, 204].includes(response.status)) throw new Error('上传同步文件失败（HTTP ' + response.status + '）')
        return true
      } finally { await release(file, token) }
    }
    const response = await request('PUT', file, { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) }, JSON.stringify(envelope))
    if (response.status === 412) return false
    if (![200, 201, 204].includes(response.status)) throw new Error('上传同步文件失败（HTTP ' + response.status + '）')
    return true
  }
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
      const valid = await request('PUT', url, { 'If-Match': etag, 'Content-Type': 'application/json' }, '{"probe":4}')
      if (![200, 201, 204].includes(valid.status)) throw new Error('WebDAV 不支持有效版本的条件写入')
      const changed = await request('GET', url, {}, '')
      etag = changed.headers.etag
      if (changed.status !== 200 || changed.body !== '{"probe":4}' || !etag || etag === initial.headers.etag) throw new Error('WebDAV 版本标识没有随写入变化')
      writeMode = 'conditional'
      return { writeMode, warning: warning() }
    } finally {
      if (etag) await request('DELETE', url, { 'If-Match': etag }, '').catch(() => {})
    }
  }
  return { read, put, probe, getCapabilities: () => ({ writeMode, warning: warning() }) }
}
module.exports = { createTransport }
