'use strict'

function savedLocally(status) {
  if (!status?.enabled) return '已保存到本机'
  if (status.syncMode === 'paused') return '已保存到本机 · 同步已暂停'
  if (status.syncMode === 'pull-only') return '已保存到本机 · 此设备仅接收同步'
  if (status.pending > 0) return '已保存到本机 · 待上传'
  return '已保存到本机'
}

function syncOutcome(status, previous) {
  if (status.syncMode === 'paused') return '同步已暂停'
  if (status.conflicts) return '需要处理同步冲突'
  if (status.syncMode === 'pull-only') return '已检查远端 · 本机不会上传'
  if (status.pending) return '仍有本机修改待上传'
  if (previous?.pending > 0 && status.lastSuccess > (previous.lastSuccess || 0)) return '本机修改已同步到 WebDAV'
  return '本机同步完成 · 没有待上传修改'
}

function peerPullStatus(peer) {
  if (peer?.pulledLocalChanges === true) return '已拉取本机当前改动'
  if (peer?.pulledLocalChanges === false) return '尚未确认拉取本机最新改动'
  return '暂无拉取确认'
}

module.exports = { savedLocally, syncOutcome, peerPullStatus }
