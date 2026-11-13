'use strict'

const os = require('os')
const { resolveCliLaunch, readCli, hasFlag } = require('./cli-runtime')
const { readCliHelp } = require('./cli-ai')
const { checkLocalCli } = require('./local-cli')

async function diagnoseCli ({ cliType = 'codex' } = {}, { resolve = resolveCliLaunch, read = readCli, help: readHelp = readCliHelp, check = checkLocalCli } = {}) {
  if (!['codex', 'agy'].includes(cliType)) throw new Error('未知 CLI 类型')
  const result = { cli: cliType, ok: false, location: '', launcher: '', version: '', modelSource: cliType === 'codex' ? 'app-server model/list' : 'agy models', modelCount: 0, capabilities: {}, error: '' }
  const homePattern = new RegExp(os.homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  const redact = text => String(text || '').replace(homePattern, '~').trim()
  try {
    const launch = resolve(cliType)
    result.location = redact(launch.command)
    result.launcher = launch.kind
    const help = await readHelp(cliType)
    for (const flag of cliType === 'codex' ? ['--sandbox', '--ephemeral', '--output-last-message', '--output-schema'] : ['--input-format', '--output-format', '--sandbox', '--mode', '--disable-slash-commands']) result.capabilities[flag] = hasFlag(help, flag)
    const version = await read(cliType, ['--version'], { timeoutMs: 10000 })
    result.version = (version.stdout || '').match(/\b\d+\.\d+(?:\.\d+)?(?:-(?:alpha|beta|rc)(?:[.-]\d+)*)?\b/i)?.[0] || '未提供'
    const models = await check({ cliType })
    result.modelCount = models.models?.length || 0
    result.ok = models.ok === true
    if (!result.ok) result.error = '模型发现失败，请检查 CLI 登录状态和配置'
    if (models.ok && !result.modelCount) result.error = '此版本未提供模型列表，可手动填写模型或更新 CLI'
  } catch (err) {
    result.error = redact(err?.message) || 'CLI 识别或能力检查失败，请检查安装路径、脚本运行环境及登录状态'
  }
  return result
}

module.exports = { diagnoseCli }
