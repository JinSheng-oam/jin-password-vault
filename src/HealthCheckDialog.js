import { isLoginEntry } from '../public/entry-policy'
import React from 'react'
import { Alert, Button, Empty, Modal, Segmented, Spin, Tag } from 'antd'
import { SafetyCertificateOutlined } from '@ant-design/icons'
import { evaluatePasswordStrength } from '../public/password-health'

const ISSUE_TYPES = {
  weak: { label: '弱密码', color: 'orange' },
  reused: { label: '重复密码', color: 'red' },
  empty: { label: '缺少密码', color: 'default' }
}

// 密码健康检查：全部计算在本机完成，不发送任何数据
export default class HealthCheckDialog extends React.Component {
  state = {
    loading: true,
    issues: [],
    accountCount: 0,
    filter: 'all',
    error: ''
  }

  componentDidUpdate (prevProps) {
    if (!prevProps.open && this.props.open) this.runCheck()
  }

  componentDidMount () {
    // 组件挂载时就是打开状态（例如从别处直接唤起）也要跑一次检查
    if (this.props.open) this.runCheck()
  }

  componentWillUnmount () {
    if (this.checkTimer) clearTimeout(this.checkTimer)
  }

  runCheck = () => {
    this.setState({ loading: true, error: '', filter: 'all' })
    // 先渲染加载状态，密码库较大时界面不会像卡住一样
    this.checkTimer = setTimeout(() => {
      this.checkTimer = null
      try {
        const result = this.collectIssues()
        this.setState({ loading: false, issues: result.issues, accountCount: result.accountCount })
      } catch (error) {
        this.setState({ loading: false, error: error.message || '密码健康检查失败' })
      }
    }, 30)
  }

  collectIssues = () => {
    const keyIV = this.props.keyIV
    const groupMap = new Map()
    window.utools.db.allDocs('group/').forEach(group => groupMap.set(group._id, group))
    const readPath = (groupId) => {
      const names = []
      const visited = new Set()
      let current = groupMap.get(groupId)
      while (current && !visited.has(current._id) && names.length < 16) {
        visited.add(current._id)
        names.unshift(current.name)
        current = current.parentId ? groupMap.get(current.parentId) : null
      }
      return names.join(' / ')
    }
    const decrypt = (value) => {
      if (!value) return ''
      try {
        return window.services.decryptValue(keyIV, value)
      } catch (error) {
        return ''
      }
    }

    const accounts = window.utools.db.allDocs('account/').filter(isLoginEntry)
    const passwordOwners = new Map()
    const missing = []
    accounts.forEach(account => {
      const base = {
        id: account._id,
        groupId: account.groupId,
        title: decrypt(account.title) || '未命名帐号',
        username: decrypt(account.username),
        groupPath: readPath(account.groupId)
      }
      const password = decrypt(account.password)
      if (!password) {
        missing.push(base)
        return
      }
      const owners = passwordOwners.get(password)
      if (owners) owners.push(base)
      else passwordOwners.set(password, [base])
    })

    const scoreCache = new Map()
    const readScore = (password) => {
      if (scoreCache.has(password)) return scoreCache.get(password)
      let score = 3
      try {
        score = evaluatePasswordStrength(password).score
      } catch (error) {
        score = 3
      }
      scoreCache.set(password, score)
      return score
    }

    const issues = []
    passwordOwners.forEach((owners, password) => {
      const score = readScore(password)
      owners.forEach(owner => {
        if (score <= 1) {
          issues.push({ ...owner, type: 'weak', detail: '密码强度过低，容易被猜到或爆破' })
        }
        if (owners.length > 1) {
          issues.push({ ...owner, type: 'reused', detail: '和另外 ' + (owners.length - 1) + ' 个帐号使用了相同密码' })
        }
      })
    })
    missing.forEach(owner => {
      issues.push({ ...owner, type: 'empty', detail: '该帐号没有保存密码' })
    })

    const typeOrder = { weak: 0, reused: 1, empty: 2 }
    issues.sort((left, right) => {
      if (typeOrder[left.type] !== typeOrder[right.type]) return typeOrder[left.type] - typeOrder[right.type]
      return left.title.localeCompare(right.title, 'zh-Hans-CN', { numeric: true, sensitivity: 'accent' })
    })
    return { issues, accountCount: accounts.length }
  }

  handleFilterChange = (filter) => {
    this.setState({ filter })
  }

  handleLocate = (issue) => {
    if (this.props.onLocate) this.props.onLocate(issue.groupId, issue.id)
    this.props.onClose()
  }

  render () {
    const { open, onClose } = this.props
    const { loading, issues, accountCount, filter, error } = this.state
    const filtered = filter === 'all' ? issues : issues.filter(item => item.type === filter)
    const countOf = (type) => issues.filter(item => item.type === type).length
    return (
      <Modal
        open={open}
        title='密码健康检查'
        width={680}
        onCancel={onClose}
        footer={[
          <Button key='recheck' onClick={this.runCheck} disabled={loading}>重新检查</Button>,
          <Button key='close' type='primary' onClick={onClose}>关闭</Button>
        ]}
      >
        <div className='health-check'>
          <Alert
            type='info'
            showIcon
            message='检查完全在本机完成，密码不会离开这台电脑。'
          />
          {error && <Alert type='error' showIcon message={error} className='health-check-alert' />}
          {loading
            ? (
              <div className='health-check-loading'>
                <Spin />
                <span>正在检查 {accountCount || '全部'} 个帐号…</span>
              </div>
              )
            : (
              <div className='health-check-body'>
                <div className='health-check-stats'>
                  <div><span>检查帐号</span><strong>{accountCount}</strong></div>
                  <div><span>弱密码</span><strong>{countOf('weak')}</strong></div>
                  <div><span>重复密码</span><strong>{countOf('reused')}</strong></div>
                  <div><span>缺少密码</span><strong>{countOf('empty')}</strong></div>
                </div>
                {issues.length > 0 && (
                  <Segmented
                    className='health-check-filter'
                    value={filter}
                    onChange={this.handleFilterChange}
                    options={[
                      { label: '全部 ' + issues.length, value: 'all' },
                      { label: '弱密码 ' + countOf('weak'), value: 'weak' },
                      { label: '重复密码 ' + countOf('reused'), value: 'reused' },
                      { label: '缺少密码 ' + countOf('empty'), value: 'empty' }
                    ]}
                  />
                )}
                {issues.length === 0
                  ? (
                    <Empty
                      image={<SafetyCertificateOutlined className='health-check-ok-icon' />}
                      description='没有发现弱密码、重复密码或缺失密码'
                    />
                    )
                  : (
                    <div className='health-check-list'>
                      {filtered.map(item => (
                        <div key={item.type + ':' + item.id} className='health-check-item'>
                          <div className='health-check-item-main'>
                            <div className='health-check-item-title'>
                              <Tag color={ISSUE_TYPES[item.type].color}>{ISSUE_TYPES[item.type].label}</Tag>
                              <strong>{item.title}</strong>
                            </div>
                            <div className='health-check-item-sub'>
                              {item.detail}
                              {item.username ? ' · ' + item.username : ''}
                              {item.groupPath ? ' · ' + item.groupPath : ''}
                            </div>
                          </div>
                          <Button size='small' onClick={() => this.handleLocate(item)}>定位</Button>
                        </div>
                      ))}
                    </div>
                    )}
              </div>
              )}
        </div>
      </Modal>
    )
  }
}
