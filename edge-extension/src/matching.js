import { isLoginEntry, normalizeMatchMode } from '../../public/entry-policy'
import { getDomain } from 'tldts'

export const parseHttpUrl = (value) => {
  try {
    const url = new URL(String(value || ''))
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null
  } catch (error) {
    return null
  }
}

const registrableDomain = (hostname) => getDomain(hostname, { allowPrivateDomains: true }) || hostname

const uriEntriesForAccount = (account) => {
  if (Array.isArray(account?.uris) && account.uris.length) return account.uris
  if (account?.link) return [{ uri: account.link, match: 'domain' }]
  return []
}

const evaluateUriMatch = (rawUri, matchMode, page, fallbackMode = 'domain') => {
  const mode = normalizeMatchMode(matchMode)
  if (mode === 'never') return 0
  const effectiveMode = mode === 'domain' ? normalizeMatchMode(fallbackMode) : mode
  if (effectiveMode === 'never') return 0
  const candidate = String(rawUri || '').trim()
  if (!candidate) return 0
  if (effectiveMode === 'regex') {
    try {
      return new RegExp(candidate, 'i').test(page.href) ? 3 : 0
    } catch (_) {
      return 0
    }
  }
  const target = parseHttpUrl(candidate)
  if (!target) return 0
  if (effectiveMode === 'exact') return page.href === target.href ? 3 : 0
  const baseRank = page.origin === target.origin
    ? 3
    : page.hostname === target.hostname
      ? 2
      : (() => {
        const pageDomain = registrableDomain(page.hostname)
        const targetDomain = registrableDomain(target.hostname)
        return pageDomain && pageDomain === targetDomain ? 1 : 0
      })()
  if (effectiveMode === 'origin') return baseRank >= 3 ? 3 : 0
  if (effectiveMode === 'host') return baseRank >= 2 ? baseRank : 0
  return baseRank
}

export const rankAccountForUrl = (account, pageUrl) => {
  if (!isLoginEntry(account)) return 0
  const page = parseHttpUrl(pageUrl)
  if (!page) return 0
  let best = 0
  for (const item of uriEntriesForAccount(account)) {
    const rank = evaluateUriMatch(item?.uri, item?.match, page, 'domain')
    if (rank > best) best = rank
  }
  return best
}

export const matchesDetection = (account, pageUrl, mode = 'domain') => {
  if (!isLoginEntry(account)) return false
  const page = parseHttpUrl(pageUrl)
  if (!page) return false
  const threshold = { domain: 1, host: 2, origin: 3, exact: 3, regex: 3 }[mode] || 3
  return uriEntriesForAccount(account).some(item => evaluateUriMatch(item?.uri, item?.match, page, mode) >= threshold)
}

export const sortAccountsForUrl = (accounts, pageUrl, mode = 'domain') => accounts
  .map(account => ({ account, rank: rankAccountForUrl(account, pageUrl) }))
  .filter(item => item.rank > 0 && matchesDetection(item.account, pageUrl, mode))
  .sort((a, b) => b.rank - a.rank || a.account.title.localeCompare(b.account.title, 'zh-Hans-CN'))
  .map(item => ({ ...item.account, matchRank: item.rank }))

export const isInsecurePage = (pageUrl) => {
  const page = parseHttpUrl(pageUrl)
  return Boolean(page && page.protocol === 'http:')
}
