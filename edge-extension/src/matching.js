import { isLoginEntry } from '../../public/entry-policy'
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

export const rankAccountForUrl = (account, pageUrl) => {
  if (!isLoginEntry(account)) return 0
  const page = parseHttpUrl(pageUrl)
  const target = parseHttpUrl(account && account.link)
  if (!page || !target) return 0
  if (page.origin === target.origin) return 3
  if (page.hostname === target.hostname) return 2
  const pageDomain = registrableDomain(page.hostname)
  const targetDomain = registrableDomain(target.hostname)
  return pageDomain && pageDomain === targetDomain ? 1 : 0
}

export const matchesDetection = (account, pageUrl, mode = 'domain') => {
  const rank = rankAccountForUrl(account, pageUrl)
  if (!isLoginEntry(account)) return false
  if (mode === 'exact') {
    const page = parseHttpUrl(pageUrl)
    const target = parseHttpUrl(account && account.link)
    return Boolean(page && target && page.href === target.href)
  }
  return rank >= ({ domain: 1, host: 2, origin: 3 }[mode] || 3)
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
