import React from 'react'
import AccountItem from './AccountItem'
import AccountRoot from './AccountRoot'
import AccountForm from './AccountForm'
import { Button, Dropdown, Modal, Tooltip } from 'antd'
import { DeleteOutlined, PlusOutlined, SettingOutlined, SortAscendingOutlined, SortDescendingOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { getSortLabel, normalizeSortMode, normalizeSortOrder, readSortPreference, saveSortPreference, sortAccounts, SORT_MODE_LABELS } from './accountSort'
import { ENTRY_TYPE_OPTIONS } from './accountEntryFields'

export default class AccountArea extends React.Component {
  isMacOs = window.utools.isMacOs()
  dragSelectionRef = { current: { selectedIndexes: [], accountList: [] } }

  state = {
    selectedIndex: 0,
    selectedIndexes: [0],
    showDeleteConfirm: false,
    sortMode: 'manual',
    sortOrder: 'asc'
  }

  keydownAction = (e) => {
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      const accountList = this.getAccountList()
      if (accountList.length < 2) return
      e.preventDefault()
      const offset = e.code === 'ArrowUp' ? -1 : 1
      const nextIndex = (this.state.selectedIndex + offset + accountList.length) % accountList.length
      if (!this.flushBeforeAccountSwitch(nextIndex)) return
      this.setState({ selectedIndex: nextIndex, selectedIndexes: [nextIndex] })
      return
    }
    if (e.code === 'KeyN' && (this.isMacOs ? e.metaKey : e.ctrlKey)) {
      e.preventDefault()
      e.stopPropagation()
      window.utools.subInputBlur()
      this.handleCreate()
    }
  }

  componentDidMount () {
    const sortPreference = readSortPreference()
    if (sortPreference.mode !== this.state.sortMode || sortPreference.order !== this.state.sortOrder) {
      this.setState(sortPreference)
    }
    // 从密码健康检查定位过来时优先选中目标帐号，否则恢复上次选中的位置
    const focusAccountId = this.props.focusAccountId
    if (focusAccountId) {
      this.restoreSelectionTimer = setTimeout(() => {
        this.selectAccountById(focusAccountId)
        if (this.props.onFocusConsumed) this.props.onFocusConsumed()
      }, 20)
    } else {
      let selectedIndex = window.localStorage.getItem('accountContent.selectedIndex')
      if (selectedIndex) {
        selectedIndex = parseInt(selectedIndex, 10)
        this.restoreSelectionTimer = setTimeout(() => {
          if (this.props.data && selectedIndex < this.props.data.length) {
            this.setState({ selectedIndex, selectedIndexes: [selectedIndex] })
          }
        }, 10)
      }
    }
    window.addEventListener('keydown', this.keydownAction)
  }

  componentWillUnmount () {
    if (this.restoreSelectionTimer) clearTimeout(this.restoreSelectionTimer)
    if (this.focusTitleTimer) clearTimeout(this.focusTitleTimer)
    if (this.scrollTimer) clearTimeout(this.scrollTimer)
    window.localStorage.setItem('accountContent.selectedIndex', this.state.selectedIndex)
    window.removeEventListener('keydown', this.keydownAction)
  }

  flushBeforeAccountSwitch = (nextIndex) => {
    if (nextIndex === this.state.selectedIndex) return true
    return !this.accountFormRef || this.accountFormRef.flushPendingChanges() !== false
  }

  UNSAFE_componentWillReceiveProps (nextProps) { // eslint-disable-line
    this.accountListCache = null
    if (nextProps.data) {
      if (nextProps.data.length === 0) {
        this.setState({ selectedIndex: 0, selectedIndexes: [] })
        return
      }
      if (nextProps.focusAccountId && nextProps.focusAccountId !== this.props.focusAccountId) {
        const nextList = this.getAccountList(nextProps)
        const nextIndex = nextList.findIndex(account => account._id === nextProps.focusAccountId)
        if (nextIndex !== -1) {
          this.setState({ selectedIndex: nextIndex, selectedIndexes: [nextIndex] })
          return
        }
      }
      const lastAccount = nextProps.data[nextProps.data.length - 1]
      if (this.props.data === nextProps.data && lastAccount && (Date.now() - lastAccount.createAt < 5000)) {
        const nextList = this.getAccountList(nextProps)
        const index = Math.max(0, nextList.indexOf(lastAccount))
        this.setState({ selectedIndex: index, selectedIndexes: [index] })
        return
      }
      // 帐号内容更新或排序变化时按 ID 保持当前选择，避免复制等操作后跳到首条。
      if (this.props.data === nextProps.data) {
        const nextList = this.getAccountList(nextProps)
        const selectedIds = this.renderedSelectedAccountIds || []
        const nextIndexes = selectedIds
          .map(id => nextList.findIndex(account => account._id === id))
          .filter(index => index !== -1)
        const nextIndex = this.renderedSelectedAccountId
          ? nextList.findIndex(account => account._id === this.renderedSelectedAccountId)
          : -1
        this.setState({
          selectedIndex: nextIndex === -1 ? 0 : nextIndex,
          selectedIndexes: nextIndexes.length > 0 ? nextIndexes : [nextIndex === -1 ? 0 : nextIndex]
        })
        return
      }
      this.setState({ selectedIndex: 0, selectedIndexes: [0] })
    }
  }

  scrollSelectedAccountIntoView = () => {
    if (this.scrollTimer) clearTimeout(this.scrollTimer)
    this.scrollTimer = setTimeout(() => {
      const selectedNode = this.listBodyRef && this.listBodyRef.querySelector('.account-item-selected')
      if (selectedNode && typeof selectedNode.scrollIntoView === 'function') {
        selectedNode.scrollIntoView({ block: 'nearest' })
      }
    }, 0)
  }

  focusNewAccountTitle = () => {
    if (this.focusTitleTimer) clearTimeout(this.focusTitleTimer)
    const focusNow = () => {
      const titleInput = document.querySelector('#accountFormTitle')
      if (titleInput) titleInput.focus()
    }
    if (typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(focusNow)
    } else {
      this.focusTitleTimer = setTimeout(focusNow, 20)
    }
  }

  // 从密码健康检查或新建入口定位到指定帐号
  componentDidUpdate (prevProps, prevState) {
    const focusAccountId = this.props.focusAccountId
    if (focusAccountId && focusAccountId !== prevProps.focusAccountId) {
      this.selectAccountById(focusAccountId)
      if (this.props.onFocusConsumed) this.props.onFocusConsumed()
      this.scrollSelectedAccountIntoView()
      if (this.pendingFocusTitle) {
        this.pendingFocusTitle = false
        this.focusNewAccountTitle()
      }
      return
    }
    if (prevState && (this.state.selectedIndex !== prevState.selectedIndex || this.props.data !== prevProps.data)) {
      this.scrollSelectedAccountIntoView()
    }
  }

  selectAccountById = (accountId) => {
    const list = this.getAccountList()
    const index = list.findIndex(account => account._id === accountId)
    if (index === -1) return false
    if (!this.flushBeforeAccountSwitch(index)) return false
    this.setState({ selectedIndex: index, selectedIndexes: [index] })
    return true
  }

  handleSelect = (index, event) => {
    const multiple = event && (event.ctrlKey || event.metaKey)
    if (!this.flushBeforeAccountSwitch(index)) return
    if (multiple) {
      const selectedIndexes = [...this.state.selectedIndexes]
      const selectedIndex = selectedIndexes.indexOf(index)
      if (selectedIndex === -1) {
        selectedIndexes.push(index)
      } else {
        selectedIndexes.splice(selectedIndex, 1)
      }
      this.setState({
        selectedIndex: index,
        selectedIndexes: selectedIndexes.length > 0 ? selectedIndexes : [index]
      })
      return
    }
    if (index === this.state.selectedIndex && this.state.selectedIndexes.length === 1) return
    this.setState({ selectedIndex: index, selectedIndexes: [index] })
  }

  handleCreate = (templateType = 'login') => {
    if (!this.flushBeforeAccountSwitch(-1)) return
    const normalizedType = typeof templateType === 'string' ? templateType : 'login'
    this.pendingFocusTitle = true
    this.props.onCreate(normalizedType)
    this.focusNewAccountTitle()
  }

  buildCreateTypeMenu = () => ({
    onClick: ({ key }) => this.handleCreate(key),
    items: ENTRY_TYPE_OPTIONS.map((option) => ({
      key: option.value,
      label: '新增' + option.label
    }))
  })

  getAccountList = (props = this.props, state = this.state) => {
    const accounts = (props && props.data) || []
    const decryptAccountDic = props && props.decryptAccountDic
    const cached = this.accountListCache
    if (cached && cached.accounts === accounts && cached.decryptAccountDic === decryptAccountDic && cached.mode === state.sortMode && cached.order === state.sortOrder) return cached.list
    const list = sortAccounts(accounts, state.sortMode, state.sortOrder, decryptAccountDic)
    this.accountListCache = { accounts, decryptAccountDic, mode: state.sortMode, order: state.sortOrder, list }
    return list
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
            { key: 'manual', label: SORT_MODE_LABELS.manual + '（拖动）' },
            { key: 'title', label: SORT_MODE_LABELS.title },
            { key: 'username', label: SORT_MODE_LABELS.username },
            { key: 'created', label: SORT_MODE_LABELS.created },
            { key: 'updated', label: SORT_MODE_LABELS.updated },
            { key: 'recent', label: SORT_MODE_LABELS.recent },
            { key: 'favorite', label: SORT_MODE_LABELS.favorite }
          ]
        },
        { type: 'divider' },
        {
          type: 'group',
          label: '排序方向',
          children: [
            { key: 'asc', label: '升序（A → Z / 旧 → 新）', disabled: manual },
            { key: 'desc', label: '降序（Z → A / 新 → 旧）', disabled: manual }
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
    const sortMode = normalizeSortMode(nextMode)
    const sortOrder = normalizeSortOrder(nextOrder)
    if (sortMode === this.state.sortMode && sortOrder === this.state.sortOrder) return
    const currentList = this.getAccountList()
    const selectedAccount = currentList[this.state.selectedIndex]
    const selectedIds = this.state.selectedIndexes.map(index => currentList[index]).filter(Boolean).map(account => account._id)
    const nextList = this.getAccountList(this.props, { sortMode, sortOrder })
    const nextIndexes = selectedIds.map(id => nextList.findIndex(account => account._id === id)).filter(index => index !== -1)
    const nextIndex = selectedAccount ? nextList.findIndex(account => account._id === selectedAccount._id) : -1
    this.setState({
      sortMode,
      sortOrder,
      selectedIndex: nextIndex === -1 ? 0 : nextIndex,
      selectedIndexes: nextIndexes.length > 0 ? nextIndexes : (nextList.length > 0 ? [0] : [])
    })
    saveSortPreference({ mode: sortMode, order: sortOrder })
  }

  handleCloseDeleteConfirm = () => {
    this.setState({ showDeleteConfirm: false })
  }

  handleShowDeleteConfirm = () => {
    const data = this.props.data || []
    if (data.length === 0) return
    this.setState({ showDeleteConfirm: true })
  }

  handleDelete = () => {
    const data = this.getAccountList()
    if (data.length === 0) return
    const selectedAccounts = this.state.selectedIndexes
      .slice()
      .sort((a, b) => b - a)
      .map(index => data[index])
      .filter(Boolean)
    if (this.accountFormRef && this.accountFormRef.flushPendingChanges() === false) return
    this.setState({ showDeleteConfirm: false })
    selectedAccounts.forEach(account => this.props.onDelete(account))
    this.setState({ selectedIndex: 0, selectedIndexes: [0] })
  }

  handleMoveSort = (fromIndex, toIndex) => {
    if (this.state.sortMode !== 'manual') return
    const { data, sortedGroup } = this.props
    if (!data || data.length === 0) return
    const fromIndexes = (Array.isArray(fromIndex) ? fromIndex : [fromIndex])
      .filter(index => index >= 0 && index < data.length)
      .filter((index, arrayIndex, array) => array.indexOf(index) === arrayIndex)
      .sort((a, b) => a - b)
    if (fromIndexes.length === 0) return
    const movingAccounts = fromIndexes.map(index => data[index])
    const selectedAccount = movingAccounts.includes(data[this.state.selectedIndex]) ? data[this.state.selectedIndex] : movingAccounts[0]
    const remainingAccounts = data.filter((account, index) => !fromIndexes.includes(index))
    const beforeTargetCount = fromIndexes.filter(index => index < toIndex).length
    const insertIndex = Math.max(0, Math.min(toIndex - beforeTargetCount, remainingAccounts.length))

    data.splice(0, data.length, ...remainingAccounts)
    data.splice(insertIndex, 0, ...movingAccounts)

    movingAccounts.forEach(account => {
      if (!sortedGroup.includes(account.groupId)) {
        sortedGroup.push(account.groupId)
      }
    })
    const nextIndexes = movingAccounts.map(account => data.indexOf(account)).filter(index => index !== -1)
    const nextIndex = data.indexOf(selectedAccount)
    this.setState({
      selectedIndex: nextIndex === -1 ? (nextIndexes[0] || 0) : nextIndex,
      selectedIndexes: nextIndexes.length > 0 ? nextIndexes : [0]
    })
  }

  getPlainAccountValue = (account, field) => {
    if (!account || !account[field]) return ''
    try {
      return window.services.decryptValue(this.props.keyIV, account[field])
    } catch (error) {
      throw new Error('账号数据无法解密，已停止自动填充')
    }
  }

  handleAutofillAccount = async (account) => {
    if (!account) return
    try {
      const username = this.getPlainAccountValue(account, 'username')
      const password = this.getPlainAccountValue(account, 'password')
      if (!username && !password) return
      await window.services.autofillCredential({
        accountId: account._id,
        username,
        password,
        copyPasswordAfter: window.localStorage.getItem('autofill.copyPasswordAfter') !== '0'
      })
      this.markAccountUsed(account)
    } catch (error) {
      console.warn('[密码管理][自动填充失败]', error)
    }
  }

  // 记录最近使用时间，供「按最近使用」排序；写入失败只影响排序，不影响当前操作
  markAccountUsed = (account) => {
    if (!account || !account._id) return
    try {
      const doc = window.utools.db.get(account._id)
      if (!doc) return
      doc.lastUsedAt = Date.now()
      const result = window.services.vaultDb.put(doc)
      if (!result || result.error) return
      account.lastUsedAt = doc.lastUsedAt
      account._rev = result.rev
      this.accountListCache = null
    } catch (error) {
      console.warn('[密码管理][最近使用时间写入失败]', error)
    }
  }

  render () {
    const { keyIV, data, onUpdate, decryptAccountDic } = this.props
    const { selectedIndex, selectedIndexes, showDeleteConfirm, sortMode, sortOrder } = this.state
    if (data === null) {
      return (
        <div className='account-area account-area-empty'>
          <div>未选择分组</div>
        </div>
      )
    }
    const manualSort = sortMode === 'manual'
    const accountList = this.getAccountList()
    const sortLabel = getSortLabel(sortMode, sortOrder)
    const selectedCount = selectedIndexes.filter(index => accountList[index]).length
    const currentAccount = accountList[selectedIndex] || null
    this.dragSelectionRef.current = { selectedIndexes, accountList }
    // 生命周期收到更新前保留本次实际渲染的帐号 ID；索引会随排序变化，ID 不会。
    this.renderedSelectedAccountId = currentAccount ? currentAccount._id : null
    this.renderedSelectedAccountIds = selectedIndexes
      .map(index => accountList[index])
      .filter(Boolean)
      .map(account => account._id)
    return (
      <div className='account-area'>
        <div className='account-list'>
          <div className='account-list-header'>
            <span>帐号</span>
            <span className='account-list-header-right'>
              <span className='account-list-count'>{selectedIndexes.length > 1 ? ('已选 ' + selectedCount + ' / ' + accountList.length) : accountList.length}</span>
              <Dropdown trigger={['click']} placement='bottomRight' menu={this.buildSortMenu()}>
                <Button
                  type='text'
                  size='small'
                  className={'account-list-sort' + (manualSort ? '' : ' account-list-sort-active')}
                  title={'排序方式：' + sortLabel}
                  aria-label={'排序方式：' + sortLabel}
                  icon={manualSort ? <UnorderedListOutlined /> : (sortOrder === 'desc' ? <SortDescendingOutlined /> : <SortAscendingOutlined />)}
                />
              </Dropdown>
            </span>
          </div>
          <div className='account-list-body' ref={node => { this.listBodyRef = node }}>
            {
              accountList.length > 0
                ? (
                  <AccountRoot onMove={this.handleMoveSort} index={accountList.length} sortable={manualSort}>
                  {
                    accountList.map((a, i) => (
                      <div
                        key={a._id}
                        className='account-list-entry'
                        role='button'
                        tabIndex={0}
                        aria-pressed={selectedIndexes.includes(i)}
                        onClick={(e) => this.handleSelect(i, e)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            this.handleSelect(i, e)
                          }
                        }}
                      >
                        <AccountItem onMove={this.handleMoveSort} onAutofill={this.handleAutofillAccount} index={i} selectionRef={this.dragSelectionRef} isSelected={selectedIndexes.includes(i)} sortable={manualSort} data={decryptAccountDic[a._id]} />
                      </div>))
                  }
                  </AccountRoot>)
                : <div className='account-list-empty'>当前分组暂无帐号</div>
            }
          </div>
          <div className='account-list-footer'>
            <Dropdown trigger={['contextMenu']} placement='topLeft' menu={this.buildCreateTypeMenu()}>
              <Tooltip title={'新增条目（右键可选类型）' + (this.isMacOs ? '⌘' : 'Ctrl') + '+N'}>
                <div>
                  <Button type='text' aria-label='新增帐号' icon={<PlusOutlined />} onClick={() => this.handleCreate('login')} />
                </div>
              </Tooltip>
            </Dropdown>
            <Tooltip title='删除帐号'>
              <div>
                <Button type='text' aria-label='删除帐号' icon={<DeleteOutlined />} disabled={accountList.length === 0 || selectedCount === 0} onClick={this.handleShowDeleteConfirm} />
              </div>
            </Tooltip>
            <Tooltip title='设置'>
              <div>
                <Button type='text' aria-label='设置' icon={<SettingOutlined />} onClick={this.props.onOpenSettings} />
              </div>
            </Tooltip>
            <Modal open={showDeleteConfirm} onCancel={this.handleCloseDeleteConfirm} onOk={this.handleDelete} okText='删除' cancelText='取消' title={'确认删除选中的 ' + selectedCount + ' 个帐号?'} destroyOnHidden />
          </div>
        </div>
        <div className='account-area-right'>
          <div className='account-form-header'>详情</div>
          {currentAccount ? <AccountForm ref={form => { this.accountFormRef = form }} keyIV={keyIV} decryptAccountDic={decryptAccountDic} onUpdate={onUpdate} data={currentAccount} /> : <div className='account-form-empty'>选择或新增一个帐号后编辑详情</div>}
        </div>
      </div>)
  }
}
