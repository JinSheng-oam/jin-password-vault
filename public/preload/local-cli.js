'use strict'

const fs = require('fs')
const path = require('path')
const os = require('os')
const { spawn } = require('child_process')
const { spawnCodex, listCodexModels } = require('../codex-models.js')
const { extractJsonObjectText } = require('./ai-import')
const { sanitizeJsonText } = require('./ai-import')

const resolveCliPath = (cliType) => {
  if (cliType === 'agy' || cliType === 'cli_agy') {
    const candidates = [
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe') : null,
      'agy.exe',
      'agy'
    ].filter(Boolean)
    for (const c of candidates) {
      if (path.isAbsolute(c) && fs.existsSync(c)) return c
    }
    return 'agy.exe'
  }
  return 'codex'
}

const checkLocalCli = async ({ cliType }) => {
  const isAgy = cliType === 'agy' || cliType === 'cli_agy'
  const isCodex = cliType === 'codex' || cliType === 'cli_codex'
  if (!isAgy && !isCodex) throw new Error('未知 CLI 类型: ' + cliType)
  if (isCodex) {
    try {
      return await listCodexModels()
    } catch (error) {
      return { ok: false, error: error.message }
    }
  }

  return new Promise((resolve) => {
    if (isAgy) {
      const agyBin = resolveCliPath('agy')
      const proc = spawn(agyBin, ['--version'], { shell: false, windowsHide: true })
      let stdout = ''
      let stderr = ''
      proc.stdout.on('data', (d) => {
        stdout += d
      })
      proc.stderr.on('data', (d) => {
        stderr += d
      })
      proc.on('close', (code) => {
        if (code === 0) {
          const version = stdout.trim() || '已就绪'
          resolve({
            ok: true,
            version,
            models: [
              'gemini-3.8-flash-high',
              'gemini-3.8-flash-medium',
              'gemini-3.8-flash-low',
              'claude-sonnet-4-6',
              'claude-opus-4-6-thinking',
              'gpt-oss-120b-medium'
            ]
          })
        } else {
          resolve({
            ok: false,
            error:
              '未检测到可用 agy CLI (退出码 ' +
              code +
              '): ' +
              (stderr.trim() || stdout.trim() || '请确认已安装并加入系统环境变量')
          })
        }
      })
      proc.on('error', (err) => {
        resolve({
          ok: false,
          error: '启动 agy CLI 失败: ' + (err.message || '找不到命令，请确认已安装并加入系统环境变量')
        })
      })
    }
  })
}

const callLocalCli = async ({ cliType, model, instructions, schema, messages, timeoutMs = 120000 }) => {
  const isAgy = cliType === 'agy' || cliType === 'cli_agy'
  const isCodex = cliType === 'codex' || cliType === 'cli_codex'
  if (!isAgy && !isCodex) throw new Error('未知的 CLI 类型: ' + cliType)

  const promptParts = []
  if (instructions) promptParts.push('系统指令：\n' + instructions)
  if (schema)
    promptParts.push(
      '输出契约：必须输出且仅输出符合以下 JSON Schema 的纯 JSON 对象，严禁 Markdown、解释、注释或任何多余文字：\n' +
        JSON.stringify(schema)
    )
  if (Array.isArray(messages)) {
    messages.forEach((m) => {
      promptParts.push((m.role === 'user' ? '用户：\n' : m.role === 'assistant' ? '助手：\n' : '系统：\n') + m.content)
    })
  }
  const fullPrompt = promptParts.join('\n\n---\n\n')

  if (isAgy) {
    const agyBin = resolveCliPath('agy')
    const args = [
      '-p',
      fullPrompt,
      '--output-format',
      'text',
      '--dangerously-skip-permissions',
      '--disable-slash-commands'
    ]
    if (model && model !== 'default') args.push('--model', model)
    return new Promise((resolve, reject) => {
      let stdout = ''
      let stderr = ''
      let timer = null
      const proc = spawn(agyBin, args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true })
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          try {
            proc.kill()
          } catch (e) {}
          reject(new Error('本地 agy 执行超时'))
        }, timeoutMs)
      }
      proc.stdout.on('data', (d) => {
        stdout += d
      })
      proc.stderr.on('data', (d) => {
        stderr += d
      })
      proc.on('close', (code) => {
        if (timer) clearTimeout(timer)
        if (code !== 0) {
          const detail = (stderr.slice(0, 300) || stdout.slice(0, 300)).trim()
          return reject(new Error('agy CLI 异常 (退出码 ' + code + '): ' + (detail || '未知错误')))
        }
        const text = sanitizeJsonText(extractJsonObjectText(stdout))
        if (!text) return reject(new Error('agy CLI 未输出可解析的 JSON'))
        resolve(text)
      })
      proc.on('error', (err) => {
        if (timer) clearTimeout(timer)
        reject(new Error('启动本地 agy CLI 失败: ' + (err.message || '请确认已安装并加入系统环境变量')))
      })
    })
  }

  if (isCodex) {
    const tmpOut = path.join(
      os.tmpdir(),
      'codex_out_' + Date.now() + '_' + Math.random().toString(36).slice(2) + '.json'
    )
    const args = ['exec', '-o', tmpOut, '--skip-git-repo-check', '--ephemeral']
    if (model && model !== 'default') args.push('-m', model)
    args.push('-')
    return new Promise((resolve, reject) => {
      let stderr = ''
      let timer = null
      const proc = spawnCodex(args, { stdio: ['pipe', 'pipe', 'pipe'] })
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          try {
            proc.kill()
          } catch (e) {}
          if (fs.existsSync(tmpOut))
            try {
              fs.unlinkSync(tmpOut)
            } catch (e) {}
          reject(new Error('本地 codex 执行超时'))
        }, timeoutMs)
      }
      proc.stdin.write(fullPrompt + '\n')
      proc.stdin.end()
      proc.stderr.on('data', (d) => {
        stderr += d
      })
      proc.on('close', (code) => {
        if (timer) clearTimeout(timer)
        let content = null
        if (fs.existsSync(tmpOut)) {
          try {
            content = fs.readFileSync(tmpOut, 'utf8')
            fs.unlinkSync(tmpOut)
          } catch (e) {}
        }
        if (code !== 0 && !content) {
          return reject(new Error('codex CLI 异常 (退出码 ' + code + '): ' + stderr.slice(0, 300).trim()))
        }
        const text = sanitizeJsonText(extractJsonObjectText(content || ''))
        if (!text) return reject(new Error('codex CLI 未输出可解析的 JSON'))
        resolve(text)
      })
      proc.on('error', (err) => {
        if (timer) clearTimeout(timer)
        if (fs.existsSync(tmpOut))
          try {
            fs.unlinkSync(tmpOut)
          } catch (e) {}
        reject(new Error('启动本地 codex CLI 失败: ' + (err.message || '请确认已安装并加入系统环境变量')))
      })
    })
  }
}

module.exports = { resolveCliPath, checkLocalCli, callLocalCli }
