import { entryType } from '../public/entry-policy'
import React from 'react'
import AccountForm from './AccountForm'
import { FolderOutlined } from '@ant-design/icons'
import { getAccountServiceIcon } from './AccountItem'
import { searchVault } from './vaultSearch'

export default class Search extends React.Component {
  state = { selectedAccountId: '' }

  componentDidMount () {
    window.addEventListener('keydown', this.keydownAction)
  }

  componentWillUnmount () {
    window.removeEventListener('keydown', this.keydownAction)
  }

  keydownAction = (event) => {
    if (event.code !== 'ArrowUp' && event.code !== 'ArrowDown') return
    if (event.target && ['INPUT', 'TEXTAREA'].includes(event.target.nodeName)) return
    const { accounts } = this.results
    if (accounts.length < 2) return
    event.preventDefault()
    const selectedIndex = Math.max(0, accounts.findIndex(item => item.account._id === this.state.selectedAccountId))
    const offset = event.code === 'ArrowUp' ? -1 : 1
    const nextIndex = (selectedIndex + offset + accounts.length) % accounts.length
    this.selectAccount(accounts[nextIndex].account._id)
  }

  selectAccount = accountId => {
    if (accountId === this.renderedSelectedAccountId) return
    if (this.accountFormRef?.flushPendingChanges() === false) return
    this.setState({ selectedAccountId: accountId })
  }

  render () {
    const { keyIV, onAccountUpdate, decryptAccountDic, groupTree, group2Accounts, searchKey, onOpenGroup } = this.props
    // Home can update its dictionaries in place. A parent render refreshes
    // the results, while changing the selection reuses them.
    if (
      this.resultSearchKey !== searchKey ||
      this.resultGroupTree !== groupTree ||
      this.resultDecryptDic !== decryptAccountDic
    ) {
      this.results = searchVault(searchKey, groupTree, decryptAccountDic)
      this.resultSearchKey = searchKey
      this.resultGroupTree = groupTree
      this.resultDecryptDic = decryptAccountDic
    }
    const { groups, accounts } = this.results
    const selectedAccount = accounts.find(item => item.account._id === this.state.selectedAccountId) || accounts[0]
    this.renderedSelectedAccountId = selectedAccount?.account._id
    return (
      <div className={'search-body' + (selectedAccount ? '' : ' search-body-groups-only')}>
        <div className='search-list'>
          {groups.length > 0 && (
            <section className='search-section' aria-label={'分组结果 ' + groups.length + ' 条'}>
              <div className='search-section-title'>分组 <span>{groups.length}</span></div>
              {groups.map(item => (
                <button type='button' className='search-result search-group-result' key={item.node._id} onClick={() => onOpenGroup(item)}>
                  <span className='search-result-icon search-result-icon-group' aria-hidden='true'>
                    <FolderOutlined />
                  </span>
                  <span className='search-result-content'><strong>{item.node.name}</strong><small>{item.path}</small></span>
                  <span className='search-result-count'>{(group2Accounts[item.node._id] || []).length} 个账号</span>
                </button>
              ))}
            </section>
          )}
          {accounts.length > 0 && (
            <section className='search-section' aria-label={'账号结果 ' + accounts.length + ' 条'}>
              <div className='search-section-title'>账号 <span>{accounts.length}</span></div>
              {accounts.map(item => (
                <button
                  type='button'
                  className={'search-result' + (selectedAccount && selectedAccount.account._id === item.account._id ? ' search-selected' : '')}
                  key={item.account._id}
                  onClick={() => this.selectAccount(item.account._id)}
                  aria-current={selectedAccount && selectedAccount.account._id === item.account._id ? 'true' : undefined}
                >
                  <span className='search-result-icon' aria-hidden='true'>
                    {getAccountServiceIcon(item.title, entryType(item.account))}
                  </span>
                  <span className='search-result-content'><strong>{item.title || '未命名账号'}</strong><small>{item.subtitle || item.username || item.link || '无详情'}</small></span>
                  <span className='search-result-path'>{item.groupPath}</span>
                </button>
              ))}
            </section>
          )}
          {groups.length === 0 && accounts.length === 0 && <div className='search-empty'>没有找到匹配的分组或账号</div>}
        </div>
        <div className='search-form'>
          {selectedAccount
            ? <AccountForm ref={form => { this.accountFormRef = form }} key={selectedAccount.account._id} keyIV={keyIV} onUpdate={onAccountUpdate} decryptAccountDic={decryptAccountDic} data={selectedAccount.account} />
            : <div className='search-form-empty'>选择账号可查看详情；选择分组可返回分组列表。</div>}
        </div>
      </div>
    )
  }
}
