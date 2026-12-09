import { entryTags } from '../public/entry-tags'

export function listGroups (groupTree) {
  const groups = []
  const visit = (nodes, names = [], ancestorIds = [], parentKey = '') => {
    ;(nodes || []).forEach((node, index) => {
      const key = parentKey ? parentKey + '-' + index : String(index)
      const path = [...names, node.name || '']
      groups.push({ node, key, path: path.join(' / '), ancestorIds })
      visit(node.childs, path, [...ancestorIds, node._id], key)
    })
  }
  visit(groupTree)
  return groups
}

export function searchVault (query, groupTree, decryptAccountDic) {
  const keyword = String(query || '').trim().toLocaleLowerCase()
  if (!keyword) return { groups: [], accounts: [] }

  const groups = listGroups(groupTree)
  const groupResults = groups
    .filter(item => item.path.toLocaleLowerCase().includes(keyword))
    .sort((left, right) => {
      const leftOwn = (left.node.name || '').toLocaleLowerCase().includes(keyword)
      const rightOwn = (right.node.name || '').toLocaleLowerCase().includes(keyword)
      return Number(rightOwn) - Number(leftOwn) || left.path.localeCompare(right.path, 'zh-CN')
    })
  const groupPaths = new Map(groups.map(item => [item.node._id, item.path]))
  const titleMatches = [], usernameMatches = [], partialMatches = [], linkMatches = []
  for (const item of Object.values(decryptAccountDic || {})) {
    if (!item?.account) continue
    const title = String(item.title || '').toLocaleLowerCase()
    if (title.startsWith(keyword)) {
      titleMatches.push(item)
      continue
    }
    const username = String(item.username || '').toLocaleLowerCase()
    const subtitle = String(item.subtitle || '').toLocaleLowerCase()
    const summaryText = [subtitle, item.cardholder, item.fullName, item.phone, item.email, ...entryTags(item.account)]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase()
    if (username.startsWith(keyword) || subtitle.startsWith(keyword)) usernameMatches.push(item)
    else if (title.includes(keyword) || username.includes(keyword) || summaryText.includes(keyword)) partialMatches.push(item)
    else if (String(item.link || '').toLocaleLowerCase().includes(keyword)) linkMatches.push(item)
  }
  const accounts = []
  for (const matches of [titleMatches, usernameMatches, partialMatches, linkMatches]) {
    matches.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'zh-CN'))
    for (const item of matches) accounts.push({ ...item, groupPath: groupPaths.get(item.account.groupId) || '未知分组' })
  }

  return { groups: groupResults, accounts }
}
