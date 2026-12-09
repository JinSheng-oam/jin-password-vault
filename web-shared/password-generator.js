// 跨端密码生成与熵值估算（uTools / Windows / Edge 共享）
export const DEFAULT_SYMBOLS = '!@#$%^&*()_+-=,.?'

export function secureRandomIndex (length) {
  if (length <= 1) return 0
  const range = 0x100000000
  const limit = range - (range % length)
  const values = new Uint32Array(1)
  do {
    globalThis.crypto.getRandomValues(values)
  } while (values[0] >= limit)
  return values[0] % length
}

export function generateFromSources (sources, length) {
  const clean = (sources || []).filter(Boolean)
  if (!clean.length) return ''
  const all = clean.join('')
  const chars = clean.slice(0, length).map((source) => source[secureRandomIndex(source.length)])
  while (chars.length < length) chars.push(all[secureRandomIndex(all.length)])
  for (let index = chars.length - 1; index > 0; index--) {
    const target = secureRandomIndex(index + 1)
    const current = chars[index]
    chars[index] = chars[target]
    chars[target] = current
  }
  return chars.join('')
}

export function generatePassword (options = 20) {
  const settings = typeof options === 'object' && options ? options : { length: options }
  const classes = {
    uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lowercase: 'abcdefghijklmnopqrstuvwxyz',
    numbers: '0123456789',
    symbols: typeof settings.symbolChars === 'string' ? settings.symbolChars : DEFAULT_SYMBOLS
  }
  const sources = Object.entries(classes)
    .filter(([name]) => settings[name] !== false)
    .map(([, value]) => (settings.excludeAmbiguous ? value.replace(/[Iil1O0o|]/g, '') : value))
    .filter(Boolean)
  if (!sources.length) throw new Error('至少选择一种密码字符类型')
  const requested = Number(settings.length)
  const safeLength = Number.isFinite(requested) ? Math.max(8, Math.min(128, Math.trunc(requested))) : 20
  return generateFromSources(sources, safeLength)
}

export function estimatePasswordEntropy (options = {}) {
  let pool = 0
  if (options.uppercase) pool += 26
  if (options.lowercase) pool += 26
  if (options.numbers) pool += 10
  if (options.symbols) pool += 17
  if (options.excludeAmbiguous) pool = Math.max(1, pool - 8)
  const bits = pool && options.length ? Math.round(options.length * Math.log2(pool)) : 0
  const strength = bits >= 90
    ? { label: '极强', status: 'very-strong', percent: 100 }
    : bits >= 65
      ? { label: '强', status: 'strong', percent: 75 }
      : bits >= 45
        ? { label: '一般', status: 'medium', percent: 50 }
        : { label: '较弱', status: 'weak', percent: 25 }
  return { poolSize: pool, entropyBits: bits, strength }
}
