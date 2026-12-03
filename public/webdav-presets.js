'use strict'

const WEBDAV_PRESETS = [
  {
    key: 'jianguoyun',
    name: '坚果云',
    url: 'https://dav.jianguoyun.com/dav/墨匣/',
    placeholder: 'https://dav.jianguoyun.com/dav/墨匣/',
    allowHttp: false,
    tip: '坚果云需在网页端「账户信息 → 安全选项 → 第三方应用管理」生成专用应用密码，请勿直接使用账号登录密码。'
  },
  {
    key: 'synology',
    name: '群晖 NAS',
    url: 'https://nas.example.com:5006/墨匣/',
    placeholder: 'https://nas.example.com:5006/墨匣/',
    allowHttp: false,
    tip: '群晖默认 WebDAV HTTPS 端口为 5006；若仅在受信任局域网通过 5005 端口连接，请勾选允许局域网 HTTP。'
  },
  {
    key: 'alist',
    name: 'Alist / OpenList',
    url: 'https://alist.example.com/dav/墨匣/',
    placeholder: 'https://alist.example.com/dav/墨匣/',
    allowHttp: false,
    tip: 'Alist 默认 WebDAV 挂载路径为 /dav/，请确保所用账号拥有该目录的读写和创建文件夹权限。'
  },
  {
    key: 'nextcloud',
    name: 'Nextcloud',
    url: 'https://cloud.example.com/remote.php/dav/files/你的用户名/墨匣/',
    placeholder: 'https://cloud.example.com/remote.php/dav/files/用户名/墨匣/',
    allowHttp: false,
    tip: 'Nextcloud 请把路径中的「你的用户名」替换为实际登录名，并在个人安全设置中生成应用密码。'
  }
]

function detectWebdavPreset (url) {
  const value = String(url || '').toLowerCase()
  if (!value) return null
  if (value.includes('dav.jianguoyun.com')) return WEBDAV_PRESETS[0]
  if (value.includes(':5006') || value.includes(':5005')) return WEBDAV_PRESETS[1]
  if (value.includes('/remote.php/dav')) return WEBDAV_PRESETS[3]
  if (value.includes('/dav/')) return WEBDAV_PRESETS[2]
  return null
}

function httpOrigin (url) {
  try {
    const parsed = new URL(url.trim())
    return parsed.protocol === 'http:' ? parsed.origin : ''
  } catch {
    return ''
  }
}

module.exports = {
  httpOrigin,
  WEBDAV_PRESETS,
  detectWebdavPreset
}
