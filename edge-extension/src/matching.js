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
const TITLE_COLLATOR = new Intl.Collator('zh-Hans-CN')
const MATCH_THRESHOLD = { domain: 1, host: 2, origin: 3, exact: 3, regex: 3 }

const uriEntriesForAccount = (account) => {
  if (Array.isArray(account?.uris) && account.uris.length) return account.uris
  if (account?.link) return [{ uri: account.link, match: 'domain' }]
  return []
}

const evaluateUriMatch = (rawUri, matchMode, page, pageDomain, fallbackMode = 'domain') => {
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
        const targetDomain = registrableDomain(target.hostname)
        return pageDomain && pageDomain === targetDomain ? 1 : 0
      })()
  if (effectiveMode === 'origin') return baseRank >= 3 ? 3 : 0
  if (effectiveMode === 'host') return baseRank >= 2 ? baseRank : 0
  return baseRank
}

const evaluateAccount = (account, page, pageDomain, mode = 'domain') => {
  if (!isLoginEntry(account) || !page) return { rank: 0, matched: false }
  const threshold = MATCH_THRESHOLD[mode] || 3
  let best = 0
  let matched = false
  for (const item of uriEntriesForAccount(account)) {
    const rank = evaluateUriMatch(item?.uri, item?.match, page, pageDomain, 'domain')
    if (rank > best) best = rank
    if (!matched) {
      const detRank = mode === 'domain' ? rank : evaluateUriMatch(item?.uri, item?.match, page, pageDomain, mode)
      if (detRank >= threshold) matched = true
    }
  }
  return { rank: best, matched }
}

export const rankAccountForUrl = (account, pageUrl) => {
  if (!isLoginEntry(account)) return 0
  const page = parseHttpUrl(pageUrl)
  if (!page) return 0
  const pageDomain = registrableDomain(page.hostname)
  let best = 0
  for (const item of uriEntriesForAccount(account)) {
    const rank = evaluateUriMatch(item?.uri, item?.match, page, pageDomain, 'domain')
    if (rank > best) best = rank
  }
  return best
}

export const matchesDetection = (account, pageUrl, mode = 'domain') => {
  if (!isLoginEntry(account)) return false
  const page = parseHttpUrl(pageUrl)
  if (!page) return false
  const pageDomain = registrableDomain(page.hostname)
  const threshold = MATCH_THRESHOLD[mode] || 3
  return uriEntriesForAccount(account).some(item => evaluateUriMatch(item?.uri, item?.match, page, pageDomain, mode) >= threshold)
}

export const sortAccountsForUrl = (accounts, pageUrl, mode = 'domain') => {
  const page = parseHttpUrl(pageUrl)
  if (!page) return []
  const pageDomain = registrableDomain(page.hostname)
  const results = []
  for (let i = 0; i < accounts.length; i++) {
    const account = accounts[i]
    const { rank, matched } = evaluateAccount(account, page, pageDomain, mode)
    if (rank > 0 && matched) results.push({ account, rank })
  }
  results.sort((a, b) => b.rank - a.rank || TITLE_COLLATOR.compare(a.account.title, b.account.title))
  return results.map(item => ({ ...item.account, matchRank: item.rank }))
}

export const isInsecurePage = (pageUrl) => {
  const page = parseHttpUrl(pageUrl)
  return Boolean(page && page.protocol === 'http:')
}
