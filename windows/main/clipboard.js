function createClipboard(clipboard) {
  let clearClipboardTimer = null

  let lastCopiedText = ''

  const copyToClipboard = (value) => {
    if (!value || value.length > 20000) throw new Error('没有可复制的内容')
    clipboard.writeText(value)
    lastCopiedText = value
    clearTimeout(clearClipboardTimer)
    clearClipboardTimer = setTimeout(() => {
      if (clipboard.readText() === lastCopiedText) clipboard.clear()
      lastCopiedText = ''
    }, 30000)
  }
  return { copyToClipboard, cancelClipboardClear: () => clearTimeout(clearClipboardTimer) }
}
module.exports = { createClipboard }
