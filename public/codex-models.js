const { spawn } = require('child_process')
const { spawnCli, launchError } = require('./preload/cli-runtime')

function spawnCodex (args, options = {}, spawnProcess = spawn) {
  return spawnCli('codex', args, options, spawnProcess)
}

function listCodexModels ({ start = spawnCodex, timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    let proc
    try { proc = start(['app-server'], { stdio: ['pipe', 'pipe', 'pipe'] }) } catch (error) { reject(launchError('codex', error)); return }
    let done = false
    let buffer = ''
    let received = 0
    let version = ''
    let requestId = 1
    let phase = 'initialize'
    const entries = []
    const cursors = new Set()
    const finish = (error, result) => {
      if (done) return
      done = true
      clearTimeout(timer)
      proc.stdin.end()
      // EOF normally stops app-server; bound cleanup if a wrapper fails to exit.
      const cleanup = setTimeout(() => proc.kill(), 1000)
      cleanup.unref?.()
      proc.once('close', () => clearTimeout(cleanup))
      if (error) reject(error); else resolve(result)
    }
    const timer = setTimeout(() => finish(new Error('读取 Codex CLI 模型列表超时，请检查 CLI 登录和服务配置')), timeoutMs)
    const send = payload => proc.stdin.write(JSON.stringify(payload) + '\n')
    const list = cursor => {
      phase = 'models'
      send({ id: ++requestId, method: 'model/list', params: { limit: 100, includeHidden: false, ...(cursor ? { cursor } : {}) } })
    }
    proc.stdin.on('error', () => finish(new Error('Codex CLI 模型读取通道已关闭')))
    proc.stderr.on('data', () => {})
    proc.on('error', error => finish(launchError('codex', error)))
    proc.on('close', () => { if (!done) finish(new Error('Codex CLI 未返回模型列表，请检查 CLI 版本和登录状态')) })
    proc.stdout.setEncoding('utf8')
    proc.stdout.on('data', chunk => {
      if (done) return
      received += chunk.length
      if (received > 4 * 1024 * 1024) return finish(new Error('Codex CLI 模型响应过大'))
      buffer += chunk
      let newline
      while (!done && (newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (!line) continue
        let message
        try { message = JSON.parse(line) } catch (error) { continue }
        if (message.id !== requestId || message.method) continue
        if (message.error) return finish(new Error('Codex CLI 不支持模型读取或请求失败，请检查 CLI 版本和登录状态'))
        if (phase === 'initialize') {
          version = String(message.result?.userAgent || 'Codex CLI')
          send({ method: 'initialized' })
          list()
          continue
        }
        const result = message.result
        if (!result || !Array.isArray(result.data)) return finish(new Error('Codex CLI 返回的模型列表格式不正确'))
        entries.push(...result.data)
        if (result.nextCursor) {
          if (cursors.has(result.nextCursor) || cursors.size >= 50) return finish(new Error('Codex CLI 模型分页异常'))
          cursors.add(result.nextCursor)
          list(result.nextCursor)
          continue
        }
        const visible = entries.filter(m => m && !m.hidden && typeof m.model === 'string' && m.model.trim())
        const models = [...new Set(visible.map(m => m.model.trim()))]
        if (!models.length) return finish(new Error('Codex CLI 未提供可用模型，请检查 CLI 登录和服务商配置'))
        const preferred = visible.find(m => m.isDefault)
        finish(null, { ok: true, version, models, defaultModel: preferred ? preferred.model.trim() : models[0] })
      }
    })
    send({ id: requestId, method: 'initialize', params: { clientInfo: { name: 'utools_password_manager', version: '2.0.0' } } })
  })
}

module.exports = { spawnCodex, listCodexModels }
