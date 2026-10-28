import React from 'react'
import TreeNode from './TreeNode'
import TreeRoot from './TreeRoot'
import TreeDropZone from './TreeDropZone'
import { Button, Dropdown, Tooltip } from 'antd'
import { DeleteOutlined, MoreOutlined, EditOutlined, FolderAddOutlined, RobotOutlined, SortAscendingOutlined, SortDescendingOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { getGroupSortLabel, getGroupSortValue, GROUP_SORT_MODE_LABELS, normalizeGroupSortMode, normalizeSortOrder, readGroupSortPreference, saveGroupSortPreference, sortGroupNodes } from './groupSort'
import { listGroups } from './vaultSearch'

export default class Tree extends React.Component {
  state = {
    expandIds: [],
    inputKey: '',
    selectedKey: '',
    selectedKeys: [],
    sortMode: readGroupSortPreference().mode,
    sortOrder: readGroupSortPreference().order
  }

  componentDidMount () {
    const sortPreference = readGroupSortPreference()
    if (sortPreference.mode !== this.state.sortMode || sortPreference.order !== this.state.sortOrder) {
      this.setState({ sortMode: sortPreference.mode, sortOrder: sortPreference.order })
    }
    let expandIds = window.localStorage.getItem('grouptree.expandIds')
    if (expandIds) {
      try {
        expandIds = JSON.parse(expandIds)
        if (!Array.isArray(expandIds)) expandIds = []
      } catch (error) {
        expandIds = []
        window.localStorage.removeItem('grouptree.expandIds')
      }
      this.setState({ expandIds })
      this.expandCleanupTimer = setTimeout(() => {
        if (this.props.groupIds && this.props.groupIds.length > 0) {
          const newExpandIds = expandIds.filter(x => this.props.groupIds.includes(x))
          if (newExpandIds.length !== expandIds.length) {
            this.setState({ expandIds: newExpandIds })
          }
        }
      }, 1000)
    }
    const restored = this.props.restoreGroupId ? listGroups(this.props.groupTree).find(item => item.node._id === this.props.restoreGroupId) : null
    if (restored) this.setState({ expandIds: [...new Set([...(Array.isArray(expandIds) ? expandIds : []), ...restored.ancestorIds])] })
    const selectedKey = restored ? restored.key : window.localStorage.getItem('grouptree.selectedKey')
    if (selectedKey) {
      this.initialSelectTimer = setTimeout(() => { this.select(selectedKey) }, 10)
    } else {
      this.initialSelectTimer = setTimeout(() => {
        if (this.props.groupTree && this.props.groupTree.length > 0) {
          this.select('0')
        }
      }, 10)
    }
  }

  componentWillUnmount () {
    if (this.expandCleanupTimer) clearTimeout(this.expandCleanupTimer)
    if (this.initialSelectTimer) clearTimeout(this.initialSelectTimer)
    window.localStorage.setItem('grouptree.expandIds', JSON.stringify(this.state.expandIds))
    window.localStorage.setItem('grouptree.selectedKey', this.state.selectedKey)
  }

  getNode = (key) => {
    if (!key) return null
    const keys = key.split('-')
    let target = this.props.groupTree[keys.shift()]
    if (!target) return null
    for (const index of keys) {
      if (!target.childs) return null
      target = target.childs[index]
      if (!target) return null
    }
    return target
  }

  deleteNode = (key) => {
    const parentKey = key.substr(0, key.lastIndexOf('-'))
    const nodeIndex = key.substr(key.lastIndexOf('-') + 1)
    if (parentKey) {
      const parentNode = this.getNode(parentKey)
      parentNode.childs.splice(nodeIndex, 1)
      if (parentNode.childs.length === 0) {
        delete parentNode.childs
        this.removeExpandNode(parentNode._id)
      }
    } else {
      this.props.groupTree.splice(nodeIndex, 1)
    }
  }

  addExpandNode = (id) => {
    if (this.state.expandIds.includes(id)) return
    this.setState(({ expandIds }) => ({ expandIds: [...expandIds, id] }))
  }

  removeExpandNode = (id) => {
    if (!this.state.expandIds.includes(id)) return
    this.setState(({ expandIds }) => ({ expandIds: expandIds.filter(item => item !== id) }))
  }

  sortChilds = (childs) => {
    // 手动排序时保持数组原样，同级顺序由分组文档的 sort 字段决定
    if (this.state.sortMode === 'manual') return childs
    return childs.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { sensitivity: 'accent' }))
  }

  getOrderedChilds = (childs) => {
    return sortGroupNodes(childs, this.state.sortMode, this.state.sortOrder, this.props.group2Accounts)
  }

  getManualOrderedChilds = (childs) => {
    return sortGroupNodes(childs, 'manual', 'asc', this.props.group2Accounts)
  }

  buildSortMenu = () => {
    const { sortMode, sortOrder } = this.state
    const manual = sortMode === 'manual'
    return {
      selectable: true,
      selectedKeys: manual ? [sortMode] : [sortMode, sortOrder],
      onClick: this.handleSortMenuClick,
      items: [
        {
          type: 'group',
          label: '排序方式',
          children: [
            { key: 'manual', label: GROUP_SORT_MODE_LABELS.manual + '（拖动同级）' },
            { key: 'name', label: GROUP_SORT_MODE_LABELS.name },
            { key: 'count', label: GROUP_SORT_MODE_LABELS.count }
          ]
        },
        { type: 'divider' },
        {
          type: 'group',
          label: '排序方向',
          children: [
            { key: 'asc', label: '升序（A → Z / 少 → 多）', disabled: manual },
            { key: 'desc', label: '降序（Z → A / 多 → 少）', disabled: manual }
          ]
        }
      ]
    }
  }

  handleSortMenuClick = ({ key }) => {
    if (key === 'asc' || key === 'desc') {
      this.handleSortChange(this.state.sortMode, key)
      return
    }
    this.handleSortChange(key, this.state.sortOrder)
  }

  handleSortChange = (nextMode, nextOrder) => {
    const sortMode = normalizeGroupSortMode(nextMode)
    const sortOrder = normalizeSortOrder(nextOrder)
    if (sortMode === this.state.sortMode && sortOrder === this.state.sortOrder) return
    // 切到手动排序时，把当前看到的顺序固化成 sort 字段
    if (sortMode === 'manual' && !this.initializeManualOrder()) return
    this.setState({ sortMode, sortOrder })
    saveGroupSortPreference({ mode: sortMode, order: sortOrder })
  }

  initializeManualOrder = () => {
    const updates = []
    const collect = (childs) => {
      this.getOrderedChilds(childs).forEach((node, index) => {
        if (getGroupSortValue(node) !== index) {
          updates.push({ node, previousSort: node.sort, nextSort: index })
        }
        if (node.childs) collect(node.childs)
      })
    }
    collect(this.props.groupTree || [])
    for (let i = 0; i < updates.length; i++) {
      updates[i].node.sort = updates[i].nextSort
      if (this.props.onUpdate(updates[i].node) === false) {
        for (let j = 0; j <= i; j++) {
          if (updates[j].previousSort === undefined) delete updates[j].node.sort
          else updates[j].node.sort = updates[j].previousSort
        }
        return false
      }
    }
    return true
  }

  appendManualSort = (node, parentNode) => {
    const childs = parentNode ? (parentNode.childs || []) : this.props.groupTree
    const maxSort = childs.reduce((max, item) => {
      const value = item === node ? null : getGroupSortValue(item)
      return value === null ? max : Math.max(max, value)
    }, -1)
    const nextSort = maxSort + 1
    if (getGroupSortValue(node) === nextSort) return true
    const previousSort = node.sort
    node.sort = nextSort
    if (this.props.onUpdate(node) === false) {
      if (previousSort === undefined) delete node.sort
      else node.sort = previousSort
      return false
    }
    return true
  }

  // 把一个或多个分组插入到目标父级的指定位置（手动排序）
  moveBeside = (sourceKey, parentKey, beforeKey) => {
    if (this.state.sortMode !== 'manual') return
    const sourceKeys = Array.isArray(sourceKey) ? sourceKey : [sourceKey]
    const normalizedKeys = this.normalizeMoveKeys(sourceKeys, parentKey)
    if (normalizedKeys.length === 0) return
    if (beforeKey && normalizedKeys.some(key => beforeKey === key || beforeKey.indexOf(key + '-') === 0)) return
    const parentNode = parentKey ? this.getNode(parentKey) : null
    if (parentKey && !parentNode) return
    const movingNodes = normalizedKeys.map(key => this.getNode(key)).filter(Boolean)
    if (movingNodes.length === 0) return

    const targetChilds = parentNode ? (parentNode.childs || []) : this.props.groupTree
    const remainingTargets = this.getManualOrderedChilds(targetChilds).filter(node => !movingNodes.includes(node))
    let insertIndex = remainingTargets.length
    if (beforeKey) {
      const beforeNode = this.getNode(beforeKey)
      const beforeIndex = beforeNode ? remainingTargets.indexOf(beforeNode) : -1
      if (beforeIndex !== -1) insertIndex = beforeIndex
    }
    const nextTargetOrder = [...remainingTargets.slice(0, insertIndex), ...movingNodes, ...remainingTargets.slice(insertIndex)]

    const sortPlan = new Map()
    const planOrder = (childs) => {
      childs.forEach((node, index) => {
        if (getGroupSortValue(node) !== index) sortPlan.set(node, index)
      })
    }
    planOrder(nextTargetOrder)
    const sourceParents = new Map()
    for (const key of normalizedKeys) {
      const sourceParentKey = key.substr(0, key.lastIndexOf('-'))
      const sourceParentNode = sourceParentKey ? this.getNode(sourceParentKey) : null
      if (sourceParentNode === parentNode || sourceParents.has(sourceParentNode)) continue
      const sourceChilds = sourceParentNode ? (sourceParentNode.childs || []) : this.props.groupTree
      sourceParents.set(sourceParentNode, sourceChilds)
      planOrder(this.getManualOrderedChilds(sourceChilds).filter(node => !movingNodes.includes(node)))
    }

    // 先写库，再改内存，避免数据库与界面不一致
    const nextParentId = parentNode ? parentNode._id : ''
    const parentChanges = []
    for (const node of movingNodes) {
      if ((node.parentId || '') === nextParentId) continue
      parentChanges.push({ node, previousParentId: node.parentId })
    }
    const rollback = []
    const restore = () => rollback.forEach(undo => undo())
    for (const change of parentChanges) {
      change.node.parentId = nextParentId
      rollback.push(() => { change.node.parentId = change.previousParentId })
    }
    for (const [node, nextSort] of sortPlan) {
      const previousSort = node.sort
      node.sort = nextSort
      rollback.push(() => {
        if (previousSort === undefined) delete node.sort
        else node.sort = previousSort
      })
    }
    for (const change of parentChanges) {
      if (this.props.onMove(change.node, parentNode) === false) {
        restore()
        return
      }
    }
    for (const node of sortPlan.keys()) {
      if (this.props.onUpdate(node) === false) {
        restore()
        return
      }
    }

    normalizedKeys.forEach(key => this.deleteNode(key))
    const targetArray = parentNode ? (parentNode.childs || (parentNode.childs = [])) : this.props.groupTree
    targetArray.splice(0, targetArray.length, ...nextTargetOrder)
    sourceParents.forEach((sourceChilds, sourceParentNode) => {
      if (sourceParentNode === parentNode) return
      sourceChilds.splice(0, sourceChilds.length, ...this.getManualOrderedChilds(sourceChilds).filter(node => !movingNodes.includes(node)))
    })
    if (parentNode) this.addExpandNode(parentNode._id)
    const firstKey = this.findNodeKey(movingNodes[0])
    if (firstKey) this.select(firstKey)
  }

  handleCreate = () => {
    const node = { _id: '', name: '' }
    let inputKey = ''
    if (this.state.selectedKey) {
      if (this.state.selectedKey.split('-').length > 7) return
      const parentNode = this.getNode(this.state.selectedKey)
      if (parentNode.childs) {
        parentNode.childs.push(node)
      } else {
        parentNode.childs = [node]
      }
      inputKey = this.state.selectedKey + '-' + (parentNode.childs.length - 1)
      this.addExpandNode(parentNode._id)
    } else {
      this.props.groupTree.push(node)
      inputKey = '' + (this.props.groupTree.length - 1)
    }
    this.setState({ inputKey })
  }

  canDeleteKey = (key) => {
    const node = this.getNode(key)
    if (!node) return false
    if (node.childs) return false
    if (this.props.group2Accounts[node._id] && this.props.group2Accounts[node._id].length > 0) return false
    return true
  }

  handleDelete = () => {
    const { inputKey, selectedKey, selectedKeys } = this.state
    if (inputKey) return
    const keys = selectedKeys.length > 0 ? selectedKeys : (selectedKey ? [selectedKey] : [])
    if (keys.length === 0) return
    const deleteKeys = keys
      .filter(key => this.canDeleteKey(key))
      .sort((a, b) => {
        const aParts = a.split('-').map(item => parseInt(item, 10))
        const bParts = b.split('-').map(item => parseInt(item, 10))
        if (aParts.length !== bParts.length) return bParts.length - aParts.length
        for (let i = 0; i < aParts.length; i++) {
          if (aParts[i] !== bParts[i]) return bParts[i] - aParts[i]
        }
        return 0
      })
    deleteKeys.forEach(key => {
      const node = this.getNode(key)
      if (!node) return
      if (this.props.onDelete(node) === false) return
      this.deleteNode(key)
    })
    this.setState({ selectedKey: '', selectedKeys: [] })
    this.props.onSelect(null)
  }

  handleEdit = () => {
    const { inputKey, selectedKey } = this.state
    if (inputKey) return
    if (!selectedKey) return
    this.setState({ inputKey: selectedKey })
  }

  handleExport = () => {
    const { inputKey, selectedKey } = this.state
    if (inputKey) return
    if (!selectedKey) return
    const node = this.getNode(selectedKey)
    this.props.onExport(node)
  }

  onUpdate = (key, value) => {
    const node = this.getNode(key)
    if (!value) {
      if (node.name) {
        this.setState({ inputKey: '' })
        return
      }
      this.deleteNode(key)
      this.setState({ inputKey: '' })
      return
    }
    const isCreate = node.name === ''
    const previousName = node.name
    node.name = value
    // 排序
    let newKey = ''
    const parentKey = key.substr(0, key.lastIndexOf('-'))
    let parentNode = null
    if (parentKey) {
      parentNode = this.getNode(parentKey)
      parentNode.childs = this.sortChilds(parentNode.childs)
      newKey = parentKey + '-' + parentNode.childs.indexOf(node)
    } else {
      const cloneRoot = [...this.props.groupTree]
      while (this.props.groupTree.length) {
        this.props.groupTree.pop()
      }
      this.sortChilds(cloneRoot).forEach(ele => this.props.groupTree.push(ele))
      newKey = '' + this.props.groupTree.indexOf(node)
    }
    // 执行更新
    let persisted = true
    if (isCreate) {
      if (parentNode) {
        persisted = this.props.onCreate(node, parentNode)
      } else {
        persisted = this.props.onCreate(node, null)
      }
    } else {
      persisted = this.props.onUpdate(node)
    }
    if (isCreate && persisted !== false && this.state.sortMode === 'manual') {
      this.appendManualSort(node, parentNode)
    }
    if (persisted === false) {
      node.name = previousName
      if (isCreate) {
        this.deleteNode(newKey)
      } else if (parentNode) {
        parentNode.childs = this.sortChilds(parentNode.childs)
      } else {
        this.sortChilds(this.props.groupTree)
      }
      this.setState({ inputKey: '' })
      return
    }
    this.setState({ inputKey: '' })
    this.select(newKey)
  }

  expand = (id, key) => {
    const index = this.state.expandIds.indexOf(id)
    if (index === -1) {
      this.setState(({ expandIds }) => ({ expandIds: [...expandIds, id] }))
    } else {
      const expandIds = this.state.expandIds.filter(item => item !== id)
      if (this.state.selectedKey !== key && this.state.selectedKey.indexOf(key) === 0) {
        this.setState({ expandIds })
        this.select(key, false)
      } else {
        this.setState({ expandIds })
      }
    }
  }

  select = (key, autoExpand = true, multiple = false) => {
    if (!key) {
      this.setState({ selectedKey: '', selectedKeys: [] })
      this.props.onSelect(null)
      return
    }
    const node = this.getNode(key)
    if (!node) {
      this.setState({ selectedKey: '', selectedKeys: [] })
      this.props.onSelect(null)
      return
    }
    if (autoExpand && node.childs) {
      this.addExpandNode(node._id)
    }
    if (multiple) {
      const selectedKeys = [...this.state.selectedKeys]
      const index = selectedKeys.indexOf(key)
      if (index === -1) {
        selectedKeys.push(key)
      } else {
        selectedKeys.splice(index, 1)
      }
      this.setState({ selectedKey: key, selectedKeys: selectedKeys.length > 0 ? selectedKeys : [key] })
    } else {
      this.setState({ selectedKey: key, selectedKeys: [key] })
    }
    this.props.onSelect(node)
  }

  normalizeMoveKeys = (sourceKeys, targetKey) => {
    return sourceKeys
      .filter(key => key && this.getNode(key))
      .filter((key, index, array) => array.indexOf(key) === index)
      .filter(key => !targetKey || (targetKey !== key && targetKey.indexOf(key + '-') !== 0))
      .filter(key => !sourceKeys.some(otherKey => otherKey !== key && key.indexOf(otherKey + '-') === 0))
      .sort((a, b) => {
        const aParts = a.split('-').map(item => parseInt(item, 10))
        const bParts = b.split('-').map(item => parseInt(item, 10))
        if (aParts.length !== bParts.length) return bParts.length - aParts.length
        for (let i = 0; i < aParts.length; i++) {
          if (aParts[i] !== bParts[i]) return bParts[i] - aParts[i]
        }
        return 0
      })
  }

  findNodeKey = (node, treeArray = this.props.groupTree, parentKey = '') => {
    for (let i = 0; i < treeArray.length; i++) {
      const key = parentKey ? parentKey + '-' + i : '' + i
      if (treeArray[i] === node) return key
      if (treeArray[i].childs) {
        const childKey = this.findNodeKey(node, treeArray[i].childs, key)
        if (childKey) return childKey
      }
    }
    return ''
  }

  moveMultiple = (sourceKeys, targetKey) => {
    const normalizedKeys = this.normalizeMoveKeys(sourceKeys, targetKey)
    if (normalizedKeys.length === 0) return
    const movingNodes = normalizedKeys.map(key => this.getNode(key)).filter(Boolean)
    const targetNode = targetKey ? this.getNode(targetKey) : null
    if (targetKey && !targetNode) return

    const originalParents = normalizedKeys.map(key => {
      const parentKey = key.substr(0, key.lastIndexOf('-'))
      return parentKey ? this.getNode(parentKey) : null
    })
    const persistedNodes = []
    for (let i = 0; i < movingNodes.length; i++) {
      if (this.props.onMove(movingNodes[i], targetNode) === false) {
        persistedNodes.forEach((node, index) => this.props.onMove(node, originalParents[index]))
        return
      }
      persistedNodes.push(movingNodes[i])
    }

    normalizedKeys.forEach(key => this.deleteNode(key))
    if (targetNode) {
      if (!targetNode.childs) targetNode.childs = []
      movingNodes.forEach(node => {
        targetNode.childs.push(node)
      })
      targetNode.childs = this.sortChilds(targetNode.childs)
      this.addExpandNode(targetNode._id)
      if (this.state.sortMode === 'manual') movingNodes.forEach(node => this.appendManualSort(node, targetNode))
      this.select(this.findNodeKey(targetNode))
      return
    }

    movingNodes.forEach(node => {
      this.props.groupTree.push(node)
    })
    const cloneRoot = [...this.props.groupTree]
    while (this.props.groupTree.length) {
      this.props.groupTree.pop()
    }
    this.sortChilds(cloneRoot).forEach(ele => this.props.groupTree.push(ele))
    if (this.state.sortMode === 'manual') movingNodes.forEach(node => this.appendManualSort(node, null))
    const firstKey = this.findNodeKey(movingNodes[0])
    if (firstKey) this.select(firstKey)
  }

  // 组移动
  move = (sourceKey, targetKey) => {
    if (Array.isArray(sourceKey)) {
      this.moveMultiple(sourceKey, targetKey)
      return
    }
    const parentSourceKey = sourceKey.substr(0, sourceKey.lastIndexOf('-'))
    const sourceIndex = sourceKey.substr(sourceKey.lastIndexOf('-') + 1)
    const sourceNode = this.getNode(sourceKey)
    let parentSourceNode = null
    let parentSourceNodeChilds = null
    if (parentSourceKey) {
      parentSourceNode = this.getNode(parentSourceKey)
      parentSourceNodeChilds = parentSourceNode.childs
    } else {
      parentSourceNodeChilds = this.props.groupTree
    }
    let targetNode = null
    let parentTargetNodes = null
    if (targetKey) {
      targetNode = this.getNode(targetKey)
      if (this.props.onMove(sourceNode, targetNode) === false) return
      if (targetNode.childs) {
        if (!targetNode.childs.includes(sourceNode)) {
          targetNode.childs.push(sourceNode)
        }
        targetNode.childs = this.sortChilds(targetNode.childs)
      } else {
        targetNode.childs = [sourceNode]
      }
      this.addExpandNode(targetNode._id)
      if (this.state.sortMode === 'manual') this.appendManualSort(sourceNode, targetNode)
      if (targetKey.includes('-')) {
        parentTargetNodes = []
        const targetKeyArray = targetKey.split('-')
        targetKeyArray.pop()
        const targetKeyArrayLength = targetKeyArray.length
        for (let i = 0; i < targetKeyArrayLength; i++) {
          const tKey = targetKeyArray.join('-')
          parentTargetNodes.unshift(this.getNode(tKey))
          targetKeyArray.pop()
        }
        parentTargetNodes.push(targetNode)
      }
    } else {
      if (this.props.onMove(sourceNode, null) === false) return
      if (!this.props.groupTree.includes(sourceNode)) {
        this.props.groupTree.push(sourceNode)
      }
      const cloneRoot = [...this.props.groupTree]
      while (this.props.groupTree.length) {
        this.props.groupTree.pop()
      }
      this.sortChilds(cloneRoot).forEach(ele => this.props.groupTree.push(ele))
      if (this.state.sortMode === 'manual') this.appendManualSort(sourceNode, null)
    }
    parentSourceNodeChilds.splice(sourceIndex, 1)
    if (parentSourceNode && parentSourceNodeChilds.length === 0) {
      delete parentSourceNode.childs
    }

    let newSelectKey = ''
    if (targetKey) {
      if (targetKey.includes('-')) {
        // 遍历查找
        let pointerChilds = this.props.groupTree
        parentTargetNodes.forEach(node => {
          newSelectKey += (newSelectKey ? '-' : '') + pointerChilds.indexOf(node)
          pointerChilds = node.childs
        })
      } else {
        newSelectKey = '' + this.props.groupTree.indexOf(targetNode)
      }
    } else {
      newSelectKey = '' + this.props.groupTree.indexOf(sourceNode)
    }
    this.select(newSelectKey)
  }

  // 帐号追加
  append = (account, targetKey) => {
    const targetGroup = this.getNode(targetKey)
    if (!targetGroup) return
    const accounts = Array.isArray(account) ? account : [account]
    const originalGroupIds = accounts.map(item => item.groupId)
    const movedAccounts = []
    for (let i = 0; i < accounts.length; i++) {
      if (this.props.onAppend(accounts[i], targetGroup._id) === false) {
        movedAccounts.forEach((item, index) => this.props.onAppend(item, originalGroupIds[index]))
        return
      }
      movedAccounts.push(accounts[i])
    }
    this.select(targetKey)
  }

  handleNodeClick = (e, key) => {
    e.stopPropagation()
    this.select(key, true, e.ctrlKey || e.metaKey)
  }

  renderTree = (treeArray, deep, parentKey) => {
    const preKey = parentKey ? (parentKey + '-') : ''
    const ordered = this.getOrderedChilds(treeArray)
    const nodes = ordered.map((x) => {
      const key = preKey + treeArray.indexOf(x)
      return (
        <TreeNode
          key={x._id}
          groupId={x._id}
          id={key}
          selectedKeys={this.state.selectedKeys}
          move={this.move}
          append={this.append}
          onClick={(e) => this.handleNodeClick(e, key)}
          onBlur={(e) => this.onUpdate(key, e.target.value)}
          onExpand={(e) => { e.stopPropagation(); this.expand(x._id, key) }}
          deep={deep}
          isParent={!!x.childs}
          isSelected={this.state.selectedKeys.includes(key)}
          isInput={this.state.inputKey === key}
          title={x.name}
          badge={this.props.group2Accounts[x._id] ? this.props.group2Accounts[x._id].length : 0}
        >
          {(x.childs && this.state.expandIds.includes(x._id)) && this.renderTree(x.childs, deep + 1, key)}
        </TreeNode>
      )
    })
    if (this.state.sortMode !== 'manual' || ordered.length === 0) return nodes
    const segments = []
    ordered.forEach((x, index) => {
      segments.push(<TreeDropZone key={'zone-' + x._id} deep={deep} parentKey={parentKey} beforeKey={preKey + treeArray.indexOf(x)} onDrop={this.moveBeside} />)
      segments.push(nodes[index])
    })
    segments.push(<TreeDropZone key={'zone-end' + (parentKey ? '-' + parentKey : '')} deep={deep} parentKey={parentKey} beforeKey='' onDrop={this.moveBeside} />)
    return segments
  }

  render () {
    const { selectedKey, selectedKeys, inputKey, sortMode, sortOrder } = this.state
    const isEdit = inputKey ? false : !!selectedKey && selectedKeys.length === 1
    const isDelete = !inputKey && selectedKeys.length > 0 && selectedKeys.some(key => this.canDeleteKey(key))
    const manualSort = sortMode === 'manual'
    const customSort = sortMode !== 'name' || sortOrder !== 'asc'
    const sortLabel = getGroupSortLabel(sortMode, sortOrder)
    return (
      <div className='tree-normal'>
        <div className='tree-header'>
          <div className='tree-header-left'>
            <span>分组</span>
            {this.props.webdavSyncStatus && this.props.webdavSyncStatus.text && (
              <span
                className={'tree-sync-badge status-' + this.props.webdavSyncStatus.status}
                title={'WebDAV ' + this.props.webdavSyncStatus.text}
              >
                <span className='tree-sync-dot' />
                <span>{this.props.webdavSyncStatus.status === 'success' ? '已同步' : (this.props.webdavSyncStatus.status === 'error' ? '同步失败' : '')}</span>
              </span>
            )}
          </div>
          <span className='tree-header-right'>
            <Dropdown trigger={['click']} placement='bottomRight' menu={this.buildSortMenu()}>
              <Button
                type='text'
                size='small'
                className={'tree-header-sort' + (customSort ? ' tree-header-sort-active' : '')}
                title={'排序方式：' + sortLabel}
                aria-label={'排序方式：' + sortLabel}
                icon={sortOrder === 'desc' ? <SortDescendingOutlined /> : <SortAscendingOutlined />}
              />
            </Dropdown>
          </span>
        </div>
        <div className='tree-body'>
          <TreeRoot onClick={(e) => { e.stopPropagation(); this.select('') }} move={this.move}>
            {this.renderTree(this.props.groupTree, 0, '')}
          </TreeRoot>
        </div>
        <div className='tree-footer'>
          <Tooltip title='新增分组'>
            <div>
              <Button type='text' aria-label='新增分组' disabled={Boolean(inputKey)} icon={<FolderAddOutlined />} onClick={this.handleCreate} />
            </div>
          </Tooltip>
          <Tooltip title='修改分组'>
            <div>
              <Button type='text' aria-label='修改分组' disabled={!isEdit} icon={<EditOutlined />} onClick={this.handleEdit} />
            </div>
          </Tooltip>
          <Dropdown trigger={['click']} menu={{ items: [{ key: 'plaintext', label: '高级：导出明文 TXT', disabled: !isEdit, onClick: this.handleExport }] }}><Button type='text' aria-label='分组高级操作' icon={<MoreOutlined />} /></Dropdown>
          <Tooltip title='AI 管理'>
            <div>
              <Button type='text' aria-label='AI 管理' icon={<RobotOutlined />} onClick={this.props.onAiImport} />
            </div>
          </Tooltip>
          <Tooltip title='删除分组'>
            <div>
              <Button type='text' aria-label='删除分组' disabled={!isDelete} icon={<DeleteOutlined />} onClick={this.handleDelete} />
            </div>
          </Tooltip>
        </div>
      </div>)
  }
}
