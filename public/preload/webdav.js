'use strict'

const { requestText } = require('./network')

const webdavHeaders = (username, password, extraHeaders = {}) => {
  const headers = { ...extraHeaders }
  if (username || password) {
    headers.Authorization =
      'Basic ' + Buffer.from(String(username || '') + ':' + String(password || '')).toString('base64')
  }
  return headers
}

const WEBDAV_DEFAULT_BACKUP_FILE = 'utools-password-manager-backup.json'

const WEBDAV_HISTORY_PREFIX = 'utools-password-manager-backup-'

const normalizeWebdavFileUrl = (urlText) => {
  const normalized = String(urlText || '').trim()
  if (!normalized) throw new Error('请输入 WebDAV 地址')
  if (!/^https?:\/\//i.test(normalized)) throw new Error('WebDAV 地址需要以 http:// 或 https:// 开头')
  const url = new URL(normalized)
  const pathname = url.pathname || '/'
  const lastSegment = pathname.split('/').filter(Boolean).pop() || ''
  if (pathname.endsWith('/') || !lastSegment || !lastSegment.includes('.')) {
    url.pathname = pathname.replace(/\/?$/, '/') + WEBDAV_DEFAULT_BACKUP_FILE
  }
  return url.toString()
}

const padNumber = (value) => String(value).padStart(2, '0')

const formatBackupTimestamp = (date = new Date()) => {
  return (
    [date.getFullYear(), padNumber(date.getMonth() + 1), padNumber(date.getDate())].join('') +
    '-' +
    [padNumber(date.getHours()), padNumber(date.getMinutes()), padNumber(date.getSeconds())].join('')
  )
}

const getWebdavDirectoryUrl = (fileUrl) => {
  const url = new URL(fileUrl)
  const parts = url.pathname.split('/')
  parts.pop()
  url.pathname = parts.join('/').replace(/\/?$/, '/')
  url.search = ''
  return url.toString()
}

const parseBackupTimestampFromFileName = (fileName) => {
  const match = /^utools-password-manager-backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.json$/.exec(
    String(fileName || '')
  )
  if (!match) return 0
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6])
  )
  const time = date.getTime()
  return Number.isFinite(time) ? time : 0
}

const buildWebdavBackupUrls = (urlText) => {
  const fixedUrl = normalizeWebdavFileUrl(urlText)
  const directoryUrl = getWebdavDirectoryUrl(fixedUrl)
  const historyUrl = new URL(directoryUrl)
  historyUrl.pathname =
    historyUrl.pathname.replace(/\/?$/, '/') + WEBDAV_HISTORY_PREFIX + formatBackupTimestamp() + '.json'
  return {
    fixedUrl,
    directoryUrl,
    historyUrl: historyUrl.toString()
  }
}

const parseWebdavHrefs = (xmlText) => {
  const hrefs = []
  String(xmlText || '').replace(/<[^:>]*:?href[^>]*>([\s\S]*?)<\/[^:>]*:?href>/gi, (match, href) => {
    hrefs.push(href.replace(/&amp;/g, '&').trim())
    return match
  })
  return hrefs
}

const getFileNameFromUrl = (urlText) => {
  const url = new URL(urlText)
  return decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '')
}

const resolveWebdavHref = (directoryUrl, href) => {
  if (/^https?:\/\//i.test(href)) return href
  return new URL(href, directoryUrl).toString()
}

const listWebdavHistoryBackups = async (directoryUrl, username, password) => {
  const body =
    '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype /></d:prop></d:propfind>'
  const xmlText = await requestText(
    directoryUrl,
    {
      method: 'PROPFIND',
      headers: webdavHeaders(username, password, {
        Depth: '1',
        'Content-Type': 'application/xml; charset=utf-8',
        'Content-Length': Buffer.byteLength(body)
      })
    },
    body
  )
  return parseWebdavHrefs(xmlText)
    .map((href) => resolveWebdavHref(directoryUrl, href))
    .filter((urlText) => /^utools-password-manager-backup-\d{8}-\d{6}\.json$/.test(getFileNameFromUrl(urlText)))
    .sort((a, b) => getFileNameFromUrl(b).localeCompare(getFileNameFromUrl(a)))
}

const cleanupWebdavHistoryBackups = async ({ directoryUrl, username, password, retentionCount }) => {
  const keepCount = Math.max(1, Math.min(100, parseInt(retentionCount || 10, 10) || 10))
  const historyUrls = await listWebdavHistoryBackups(directoryUrl, username, password)
  const expiredUrls = historyUrls.slice(keepCount)
  for (const urlText of expiredUrls) {
    await requestText(urlText, {
      method: 'DELETE',
      headers: webdavHeaders(username, password)
    })
  }
  return { total: historyUrls.length, deleted: expiredUrls.length }
}

module.exports = {
  webdavHeaders,
  WEBDAV_DEFAULT_BACKUP_FILE,
  WEBDAV_HISTORY_PREFIX,
  normalizeWebdavFileUrl,
  padNumber,
  formatBackupTimestamp,
  getWebdavDirectoryUrl,
  parseBackupTimestampFromFileName,
  buildWebdavBackupUrls,
  parseWebdavHrefs,
  getFileNameFromUrl,
  resolveWebdavHref,
  listWebdavHistoryBackups,
  cleanupWebdavHistoryBackups
}
