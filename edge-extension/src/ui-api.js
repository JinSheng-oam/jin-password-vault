export class ExtensionUiError extends Error {
  constructor (code, message) {
    super(message)
    this.code = code
  }
}

export const sendUiMessage = async (type, payload = {}) => {
  const response = await chrome.runtime.sendMessage({ source: 'utpm-ui', type, payload })
  if (!response || !response.ok) {
    const error = response && response.error || {}
    throw new ExtensionUiError(error.code || 'EXTENSION_ERROR', error.message || '扩展操作失败')
  }
  return response.result
}

export const callVault = (method, params = {}) => sendUiMessage('VAULT_RPC', { method, params })

export const copyAccountField = async (accountId, field) => {
  if (field !== 'username' && field !== 'password') throw new Error('不支持复制此字段')
  const account = await callVault('accounts.get', { id: accountId, includePassword: field === 'password' })
  try {
    if (!account[field]) throw new Error(field === 'password' ? '该账号没有保存密码' : '该账号没有填写用户名')
    await navigator.clipboard.writeText(account[field])
    if (account.id && account.rev) {
      try {
        await callVault('accounts.markUsed', { id: account.id, expectedRev: account.rev })
      } catch (markUsedError) {}
    }
  } finally {
    if (Object.prototype.hasOwnProperty.call(account, 'password')) account.password = ''
  }
}

const secureRandomIndex = (length) => {
  if (length <= 1) return 0
  const range = 0x100000000
  const limit = range - (range % length)
  const values = new Uint32Array(1)
  do {
    crypto.getRandomValues(values)
  } while (values[0] >= limit)
  return values[0] % length
}

export const generatePassword = (options = 20) => {
  const settings = typeof options === 'object' && options ? options : { length: options }
  const classes = {
    uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lowercase: 'abcdefghijklmnopqrstuvwxyz',
    numbers: '0123456789',
    symbols: '!@#$%^&*()_+-=,.?'
  }
  const sources = Object.entries(classes).filter(([name]) => settings[name] !== false)
    .map(([, value]) => settings.excludeAmbiguous ? value.replace(/[Iil1O0o|]/g, '') : value)
  if (!sources.length) throw new Error('至少选择一种密码字符类型')
  const requested = Number(settings.length)
  const safeLength = Number.isFinite(requested) ? Math.max(8, Math.min(128, Math.trunc(requested))) : 20
  const characters = sources.map(source => source[secureRandomIndex(source.length)])
  const all = sources.join('')
  while (characters.length < safeLength) characters.push(all[secureRandomIndex(all.length)])
  for (let index = characters.length - 1; index > 0; index--) {
    const target = secureRandomIndex(index + 1)
    const current = characters[index]
    characters[index] = characters[target]
    characters[target] = current
  }
  return characters.join('')
}
