'use strict'

function browserLoginKey({ link, username }) {
  try {
    const url = new URL(link)
    if (url.protocol === 'http:' || url.protocol === 'https:') return JSON.stringify([url.origin, username || ''])
  } catch (_) {
    // An unrecognized address must not match a different site.
  }
  return JSON.stringify([String(link || '').trim(), username || ''])
}

function planBrowserImport(accounts, existing) {
  const sites = new Map()
  const remember = account => {
    if (!account.password) return
    const key = browserLoginKey(account)
    if (!sites.has(key)) sites.set(key, new Set())
    sites.get(key).add(account.password)
  }
  existing.forEach(remember)
  const counts = { create: 0, duplicate: 0, review: 0, invalid: 0 }
  const rows = accounts.map((account, index) => {
    const passwords = sites.get(browserLoginKey(account))
    const action = !account.password ? 'invalid' : passwords?.has(account.password) ? 'duplicate' : passwords?.size ? 'review' : 'create'
    counts[action]++
    remember(account)
    return { sourceId: String(index), title: account.title, username: account.username, link: account.link, action }
  })
  return { counts, rows }
}

function selectBrowserImports(accounts, original, current, approved = []) {
  if (!Array.isArray(approved)) throw new Error('导入确认无效')
  const selected = new Set(approved)
  if (current.rows.some((row, index) => row.action !== original.rows[index].action)) {
    throw new Error('密码库已变化，请重新选择 CSV 并检查导入预览')
  }
  if ([...selected].some(id => !/^\d+$/.test(id) || original.rows[Number(id)]?.sourceId !== id || original.rows[Number(id)]?.action !== 'review')) {
    throw new Error('导入确认无效')
  }
  return accounts.filter((_, index) => current.rows[index].action === 'create' || selected.has(String(index)))
}

module.exports = { browserLoginKey, planBrowserImport, selectBrowserImports }
