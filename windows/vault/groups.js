export function buildGroupHierarchy(groups = []) {
  const byId = new Map()
  groups.forEach((g) => {
    byId.set(g.id, { ...g, children: [], depth: 0, path: [g.name] })
  })

  const roots = []
  groups.forEach((g) => {
    const node = byId.get(g.id)
    if (g.parentId && byId.has(g.parentId)) {
      byId.get(g.parentId).children.push(node)
    } else {
      roots.push(node)
    }
  })

  const computeDepthAndPath = (node, depth, path) => {
    node.depth = depth
    node.path = [...path, node.name]
    node.children.forEach((c) => computeDepthAndPath(c, depth + 1, node.path))
  }
  roots.forEach((r) => computeDepthAndPath(r, 0, []))

  return { roots, byId }
}

export function flattenGroupTree(nodes = [], collapsedSet = new Set()) {
  const result = []
  const traverse = (list) => {
    list.forEach((node) => {
      result.push(node)
      if (node.children && node.children.length > 0 && !collapsedSet.has(node.id)) {
        traverse(node.children)
      }
    })
  }
  traverse(nodes)
  return result
}

export function getDescendantGroupIds(groupId, byId) {
  const ids = new Set()
  if (!groupId) return ids
  ids.add(groupId)
  const traverse = (id) => {
    const node = byId.get(id)
    if (node && node.children) {
      node.children.forEach((c) => {
        ids.add(c.id)
        traverse(c.id)
      })
    }
  }
  traverse(groupId)
  return ids
}

export function isDescendant(targetId, sourceId, byId) {
  if (!targetId || !sourceId) return false
  if (targetId === sourceId) return true
  const descendants = getDescendantGroupIds(sourceId, byId)
  return descendants.has(targetId)
}
