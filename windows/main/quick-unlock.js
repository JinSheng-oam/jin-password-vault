const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { execFile } = require('child_process')

const MAX_PIN_ATTEMPTS = 5
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000

const defaultReadJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (_) {
    return fallback
  }
}

const defaultWriteJsonAtomic = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = file + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 })
  fs.renameSync(temporary, file)
}

const runPowerShell = (script) =>
  new Promise((resolve, reject) => {
    if (process.platform !== 'win32') return reject(new Error('Windows Hello 仅支持 Windows 系统'))
    const exe = 'powershell.exe'
    execFile(
      exe,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      { timeout: 30000, windowsHide: true },
      (error, stdout) => {
        if (error) return reject(error)
        resolve(String(stdout || '').trim())
      }
    )
  })

const HELLO_CHECK_SCRIPT = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
[Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime] | Out-Null
$status = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
Write-Output $status.ToString()
`

const HELLO_VERIFY_SCRIPT = (promptMessage) => `
$msg = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${Buffer.from(String(promptMessage || '墨匣请求验证您的身份以解锁密码库'), 'utf8').toString('base64')}'))
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
[Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime] | Out-Null
$result = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($msg)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
Write-Output $result.ToString()
`

const defaultCheckHelloAvailable = async () => {
  if (process.platform !== 'win32') return false
  try {
    const result = await runPowerShell(HELLO_CHECK_SCRIPT)
    return result === 'Available'
  } catch (_) {
    return false
  }
}

const defaultVerifyHello = async (message) => {
  const result = await runPowerShell(HELLO_VERIFY_SCRIPT(message))
  if (result !== 'Verified') {
    if (result === 'Canceled') throw new Error('已取消 Windows Hello 验证')
    if (result === 'DeviceNotPresent' || result === 'NotConfiguredForUser' || result === 'DisabledByPolicy') {
      throw new Error('当前系统未就绪 Windows Hello，请改用主密码或 6 位 PIN')
    }
    throw new Error('Windows Hello 验证未通过')
  }
  return true
}

const derivePinKey = (pin, saltBuffer) => crypto.scryptSync(String(pin), saltBuffer, 32, { N: 16384, r: 8, p: 1 })

const combineSecret = (dpapiSecret, pinKey) =>
  pinKey ? crypto.createHmac('sha256', dpapiSecret).update(pinKey).digest() : dpapiSecret

const encryptEnvelope = (key, plaintextObj) => {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(plaintextObj), 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    payloadCipher: ciphertext.toString('base64')
  }
}

const decryptEnvelope = (key, record) => {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(record.tag, 'base64'))
  const plain = Buffer.concat([decipher.update(Buffer.from(record.payloadCipher, 'base64')), decipher.final()])
  return JSON.parse(plain.toString('utf8'))
}

function createQuickUnlockManager({
  filePath,
  safeStorage,
  isEncryptionAvailable,
  readJson = defaultReadJson,
  writeJsonAtomic = defaultWriteJsonAtomic,
  checkHelloAvailable = defaultCheckHelloAvailable,
  verifyHello = defaultVerifyHello,
  now = () => Date.now(),
  ttlMs = DEFAULT_TTL_MS
}) {
  let cachedHelloAvailable = null

  const dpapiReady = () => {
    try {
      return typeof isEncryptionAvailable === 'function' ? Boolean(isEncryptionAvailable()) : Boolean(safeStorage?.isEncryptionAvailable?.())
    } catch (_) {
      return false
    }
  }

  const readRecord = () => {
    const rec = readJson(filePath, null)
    if (!rec || rec.version !== 1 || !['pin', 'hello'].includes(rec.mode) || !rec.dpapiCipher || !rec.payloadCipher) return null
    return rec
  }

  const disable = () => {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath)
    } catch (_) {}
    return { enabled: false }
  }

  const status = async ({ vaultId = '' } = {}) => {
    const supported = dpapiReady()
    if (cachedHelloAvailable === null) {
      cachedHelloAvailable = supported ? await checkHelloAvailable().catch(() => false) : false
    }
    const rec = readRecord()
    const matchesVault = !rec || !vaultId || !rec.vaultId || rec.vaultId === vaultId
    const active = Boolean(supported && rec && matchesVault && rec.expiresAt > now() && Number(rec.failedAttempts || 0) < MAX_PIN_ATTEMPTS)
    return {
      supported,
      helloAvailable: Boolean(supported && cachedHelloAvailable),
      enabled: active,
      mode: active ? rec.mode : '',
      expired: Boolean(rec && matchesVault && rec.expiresAt <= now()),
      expiresAt: rec ? rec.expiresAt : 0,
      remainingAttempts: rec ? Math.max(0, MAX_PIN_ATTEMPTS - Number(rec.failedAttempts || 0)) : MAX_PIN_ATTEMPTS
    }
  }

  const enable = async ({ mode, pin = '', masterPassword, vaultId = '' }) => {
    if (!dpapiReady()) throw new Error('当前 Windows 安全存储（DPAPI）不可用，无法启用快速解锁')
    if (!['pin', 'hello'].includes(mode)) throw new Error('不支持的快速解锁方式')
    if (!masterPassword || typeof masterPassword !== 'string') throw new Error('请先验证主密码')
    if (mode === 'pin' && !/^\d{6}$/.test(String(pin || ''))) throw new Error('PIN 必须为 6 位数字')
    if (mode === 'hello') {
      const helloReady = await checkHelloAvailable().catch(() => false)
      cachedHelloAvailable = helloReady
      if (!helloReady) throw new Error('当前设备未配置 Windows Hello，请改用 6 位本地 PIN')
      await verifyHello('墨匣正在验证您的 Windows Hello 身份以启用快速解锁')
    }

    const dpapiSecret = crypto.randomBytes(32)
    const salt = mode === 'pin' ? crypto.randomBytes(16) : null
    const pinKey = mode === 'pin' ? derivePinKey(pin, salt) : null
    const aesKey = combineSecret(dpapiSecret, pinKey)
    const envelope = encryptEnvelope(aesKey, { masterPassword, vaultId: String(vaultId || '') })
    const dpapiCipher = safeStorage.encryptString(dpapiSecret.toString('base64')).toString('base64')
    const current = now()
    writeJsonAtomic(filePath, {
      version: 1,
      mode,
      vaultId: String(vaultId || ''),
      dpapiCipher,
      salt: salt ? salt.toString('base64') : '',
      ...envelope,
      createdAt: current,
      lastVerifiedAt: current,
      expiresAt: current + ttlMs,
      failedAttempts: 0
    })
    return status({ vaultId })
  }

  const unlock = async ({ pin = '', vaultId = '' } = {}) => {
    if (!dpapiReady()) throw new Error('Windows 安全存储暂不可用，请使用主密码解锁')
    const rec = readRecord()
    if (!rec) throw new Error('尚未启用快速解锁，请使用主密码解锁')
    if (vaultId && rec.vaultId && rec.vaultId !== vaultId) {
      disable()
      throw new Error('密码库已变更，快速解锁已重置，请使用主密码解锁')
    }
    if (rec.expiresAt <= now()) {
      disable()
      throw new Error('快速解锁已超过有效期，请使用主密码重新验证')
    }
    if (Number(rec.failedAttempts || 0) >= MAX_PIN_ATTEMPTS) {
      disable()
      throw new Error('快速解锁失败次数过多已重置，请使用主密码解锁')
    }

    let dpapiSecret
    try {
      const rawDpapi = safeStorage.decryptString(Buffer.from(rec.dpapiCipher, 'base64'))
      dpapiSecret = Buffer.from(rawDpapi, 'base64')
      if (dpapiSecret.length !== 32) throw new Error('invalid dpapi secret')
    } catch (_) {
      throw new Error('Windows 安全凭证无法读取，请使用主密码解锁')
    }

    if (rec.mode === 'hello') {
      await verifyHello('墨匣请求解锁密码库')
      const payload = decryptEnvelope(combineSecret(dpapiSecret, null), rec)
      writeJsonAtomic(filePath, { ...rec, lastVerifiedAt: now(), expiresAt: now() + ttlMs, failedAttempts: 0 })
      return payload.masterPassword
    }

    if (!/^\d{6}$/.test(String(pin || ''))) throw new Error('请输入 6 位数字 PIN')
    try {
      const pinKey = derivePinKey(pin, Buffer.from(rec.salt, 'base64'))
      const payload = decryptEnvelope(combineSecret(dpapiSecret, pinKey), rec)
      writeJsonAtomic(filePath, { ...rec, lastVerifiedAt: now(), expiresAt: now() + ttlMs, failedAttempts: 0 })
      return payload.masterPassword
    } catch (_) {
      const nextAttempts = Number(rec.failedAttempts || 0) + 1
      if (nextAttempts >= MAX_PIN_ATTEMPTS) {
        disable()
        throw new Error(`PIN 连续输错 ${MAX_PIN_ATTEMPTS} 次，快速解锁已关闭，请使用主密码解锁`)
      }
      writeJsonAtomic(filePath, { ...rec, failedAttempts: nextAttempts })
      throw new Error(`PIN 不正确，还可重试 ${MAX_PIN_ATTEMPTS - nextAttempts} 次`)
    }
  }

  return {
    MAX_PIN_ATTEMPTS,
    status,
    enable,
    disable,
    unlock
  }
}

module.exports = {
  MAX_PIN_ATTEMPTS,
  DEFAULT_TTL_MS,
  createQuickUnlockManager
}
