import React from 'react'
import AccountItem from './AccountItem'
import AccountRoot from './AccountRoot'
import AccountForm from './AccountForm'
import { Button, Modal, Tooltip } from 'antd'
import { DeleteOutlined, PlusOutlined, SettingOutlined } from '@ant-design/icons'

export default class AccountArea extends React.Component {
  isMacOs = window.utools.isMacOs()

  state = {
    selectedIndex: 0,
    selectedIndexes: [0],
    showDeleteConfirm: false
  }

  keydownAction = (e) => {
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      if (!this.props.data || this.props.data.length < 2) return
      e.preventDefault()
      if (e.code === 'ArrowUp') {
        if (this.state.selectedIndex === 0) {
          this.setState({ selectedIndex: this.props.data.length - 1, selectedIndexes: [this.props.data.length - 1] })
        } else {
          this.setState({ selectedIndex: this.state.selectedIndex - 1, selectedIndexes: [this.state.selectedIndex - 1] })
        }
      } else {
        if (this.state.selectedIndex === this.props.data.length - 1) {
          this.setState({ selectedIndex: 0, selectedIndexes: [0] })
        } else {
          this.setState({ selectedIndex: this.state.selectedIndex + 1, selectedIndexes: [this.state.selectedIndex + 1] })
        }
      }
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
    let selectedIndex = window.localStorage.getItem('accountContent.selectedIndex')
    if (selectedIndex) {
      selectedIndex = parseInt(selectedIndex, 10)
      this.restoreSelectionTimer = setTimeout(() => {
        if (this.props.data && selectedIndex < this.props.data.length) {
          this.setState({ selectedIndex })
        }
      }, 10)
    }
    window.addEventListener('keydown', this.keydownAction)
  }

  componentWillUnmount () {
    if (this.restoreSelectionTimer) clearTimeout(this.restoreSelectionTimer)
    if (this.focusTitleTimer) clearTimeout(this.focusTitleTimer)
    window.localStorage.setItem('accountContent.selectedIndex', this.state.selectedIndex)
    window.removeEventListener('keydown', this.keydownAction)
  }

  UNSAFE_componentWillReceiveProps (nextProps) { // eslint-disable-line
    if (nextProps.data) {
      if (nextProps.data.length === 0) {
        this.setState({ selectedIndex: 0, selectedIndexes: [] })
        return
      }
      if (this.props.data === nextProps.data && (Date.now() - nextProps.data[nextProps.data.length - 1].createAt < 100)) {
        this.setState({ selectedIndex: nextProps.data.length - 1, selectedIndexes: [nextProps.data.length - 1] })
        return
      }
      this.setState({ selectedIndex: 0, selectedIndexes: [0] })
    }
  }

  handleSelect = (index, event) => {
    const multiple = event && (event.ctrlKey || event.metaKey)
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

  handleCreate = () => {
    this.props.onCreate()
    this.focusTitleTimer = setTimeout(() => {
      const titleInput = document.querySelector('#accountFormTitle')
      if (titleInput) titleInput.focus()
    }, 50)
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
    const data = this.props.data || []
    if (data.length === 0) return
    const selectedAccounts = this.state.selectedIndexes
      .slice()
      .sort((a, b) => b - a)
      .map(index => data[index])
      .filter(Boolean)
    this.setState({ showDeleteConfirm: false })
    selectedAccounts.forEach(account => this.props.onDelete(account))
    this.setState({ selectedIndex: 0, selectedIndexes: [0] })
  }

  handleMoveSort = (fromIndex, toIndex) => {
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
        username,
        password,
        copyPasswordAfter: window.localStorage.getItem('autofill.copyPasswordAfter') !== '0'
      })
    } catch (error) {
      console.warn('[密码管理][自动填充失败]', error)
    }
  }

  render () {
    const { keyIV, data, onUpdate, decryptAccountDic } = this.props
    const { selectedIndex, selectedIndexes, showDeleteConfirm } = this.state
    if (data === null) {
      return (
        <div className='account-area account-area-empty'>
          <div>未选择分组</div>
        </div>
      )
    }
    const accountList = data || []
    const selectedCount = selectedIndexes.filter(index => accountList[index]).length
    const currentAccount = accountList[selectedIndex] || null
    return (
      <div className='account-area'>
        <div className='account-list'>
          <div className='account-list-header'>
            <span>帐号</span>
            <span>{selectedIndexes.length > 1 ? ('已选 ' + selectedCount + ' / ' + accountList.length) : accountList.length}</span>
          </div>
          <div className='account-list-body'>
            {
              accountList.length > 0
                ? (
                  <AccountRoot onMove={this.handleMoveSort} index={accountList.length}>
                  {
                    accountList.map((a, i) => (
                      <div key={a._id} onClick={(e) => this.handleSelect(i, e)}>
                        <AccountItem onMove={this.handleMoveSort} onAutofill={this.handleAutofillAccount} index={i} accountList={accountList} selectedIndexes={selectedIndexes} isSelected={selectedIndexes.includes(i)} data={decryptAccountDic[a._id]} />
                      </div>))
                  }
                  </AccountRoot>)
                : <div className='account-list-empty'>当前分组暂无帐号</div>
            }
          </div>
          <div className='account-list-footer'>
            <Tooltip title={'新增帐号 ' + (this.isMacOs ? '⌘' : 'Ctrl') + '+N'}>
              <div>
                <Button tabIndex={-1} type='text' icon={<PlusOutlined />} onClick={this.handleCreate} />
              </div>
            </Tooltip>
            <Tooltip title='删除帐号'>
              <div>
                <Button tabIndex={-1} type='text' icon={<DeleteOutlined />} disabled={accountList.length === 0 || selectedCount === 0} onClick={this.handleShowDeleteConfirm} />
              </div>
            </Tooltip>
            <Tooltip title='设置'>
              <div>
                <Button tabIndex={-1} type='text' icon={<SettingOutlined />} onClick={this.props.onOpenSettings} />
              </div>
            </Tooltip>
            <Modal open={showDeleteConfirm} onCancel={this.handleCloseDeleteConfirm} onOk={this.handleDelete} okText='删除' cancelText='取消' title={'确认删除选中的 ' + selectedCount + ' 个帐号?'} destroyOnHidden />
          </div>
        </div>
        <div className='account-area-right'>
          <div className='account-form-header'>详情</div>
          {currentAccount ? <AccountForm keyIV={keyIV} decryptAccountDic={decryptAccountDic} onUpdate={onUpdate} data={currentAccount} /> : <div className='account-form-empty'>选择或新增一个帐号后编辑详情</div>}
        </div>
      </div>)
  }
}
