const https = require('node:https')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const { createTransport } = require('../public/mobile-sync-transport')

async function main () {
  if (!process.env.DAV_TEST_AUTH || !process.env.DAV_TEST_URL) throw new Error('通过进程环境提供 DAV_TEST_AUTH 和 DAV_TEST_URL；不要将凭据写入文件')
  const base = new URL(process.env.DAV_TEST_URL)
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('测试地址必须为不含凭据的 HTTPS 目录')
  const directory = base.toString().replace(/\/?$/, '/')
  const ownedFile = directory + 'utpm-diagnostic-' + crypto.randomBytes(16).toString('hex') + '.json'
  const roundtrip = process.argv.includes('--lock-roundtrip')
  const request = (method, url, headers, body) => new Promise((resolve, reject) => {
    if (roundtrip && url === directory + 'vault.json') url = ownedFile
    const target = new URL(url)
    if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname)) return reject(new Error('测试请求超出指定目录'))
    const req = https.request({ hostname: target.hostname, port: target.port || undefined, path: target.pathname, method, headers: { ...headers, Authorization: 'Basic ' + Buffer.from(process.env.DAV_TEST_AUTH).toString('base64'), 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-cache' } }, res => {
      let text = ''
      res.on('data', chunk => { text += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text }))
      res.on('error', () => reject(new Error('测试响应中断')))
    })
    req.on('error', () => reject(new Error('测试连接失败')))
    req.setTimeout(20000, () => req.destroy(new Error('测试超时')))
    req.end(body)
  })
  const transport = createTransport(request, directory, () => crypto.randomBytes(16).toString('hex'))
  const capabilities = await transport.probe()
  console.log(JSON.stringify(capabilities))
  if (roundtrip) {
    const other = createTransport(request, directory, () => crypto.randomBytes(16).toString('hex'), capabilities)
    try {
      assert.equal(await transport.put({ diagnostic: 'initial' }), true)
      const first = await transport.read()
      const results = await Promise.all([transport.put({ diagnostic: 'client-a' }, first.etag), other.put({ diagnostic: 'client-b' }, first.etag)])
      assert.equal(results.filter(Boolean).length, 1)
      const winner = await transport.read()
      assert.equal(await other.put({ diagnostic: 'stale' }, first.etag), false)
      assert.equal(await other.put({ diagnostic: 'merged-clients-a-b' }, winner.etag), true)
      assert.equal((await transport.read()).envelope.diagnostic, 'merged-clients-a-b')
      console.log(JSON.stringify({ concurrentUploads: 'one-winner', staleUpload: 'rejected', retryUpload: 'passed' }))
    } finally {
      const removed = await request('DELETE', ownedFile, {}, '')
      const absent = await request('GET', ownedFile, {}, '')
      assert.ok([204, 404].includes(removed.status) && absent.status === 404, '随机测试文件清理失败')
      console.log(JSON.stringify({ diagnosticFileRemoved: true }))
    }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
