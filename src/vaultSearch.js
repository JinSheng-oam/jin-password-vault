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
  const accounts = Object.values(decryptAccountDic || {})
    .filter(item => item && item.account && [item.title, item.username, item.link].some(value => String(value || '').toLocaleLowerCase().includes(keyword)))
    .sort((left, right) => {
      const rank = item => {
        const title = String(item.title || '').toLocaleLowerCase()
        const username = String(item.username || '').toLocaleLowerCase()
        if (title.startsWith(keyword)) return 3
        if (username.startsWith(keyword)) return 2
        if (title.includes(keyword) || username.includes(keyword)) return 1
        return 0
      }
      return rank(right) - rank(left) || String(left.title || '').localeCompare(String(right.title || ''), 'zh-CN')
    })
    .map(item => ({ ...item, groupPath: groupPaths.get(item.account.groupId) || '未知分组' }))

  return { groups: groupResults, accounts }
}
