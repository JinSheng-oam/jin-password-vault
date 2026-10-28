import React, { useEffect, useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Empty,
  InputNumber,
  Modal,
  Progress,
  Segmented,
  Slider,
  Spin,
  Tag,
  message
} from 'antd'
import {
  CheckOutlined,
  CopyOutlined,
  HistoryOutlined,
  KeyOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined
} from '@ant-design/icons'
import { generatePassword } from '../../edge-extension/src/ui-api'
import { desk } from './desktop'
import { AccountMark } from './AccountMark'

export function VaultTools({ mode, account, onClose, onLocateAccount }) {
  // --- 生成密码状态 ---
  const [options, setOptions] = useState({
    length: 20,
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    excludeAmbiguous: false
  })
  const [password, setPassword] = useState('')
  const [copied, setCopied] = useState(false)

  // --- 健康检查状态 ---
  const [report, setReport] = useState(null)
  const [healthFilter, setHealthFilter] = useState('all')
  const [healthLoading, setHealthLoading] = useState(false)

  // --- 通用异常 ---
  const [error, setError] = useState('')

  // 重新生成密码
  const handleRegenerate = (customOptions) => {
    const opts = customOptions || options
    try {
      const next = generatePassword(opts)
      setPassword(next)
      setError('')
    } catch (failure) {
      setError(failure.message || '生成密码失败')
    }
  }

  // 复制生成的密码
  const handleCopy = async () => {
    if (!password) return
    try {
      await desk.copyText(password)
      setCopied(true)
      message.success('密码已复制到剪贴板，30 秒后自动清理')
      setTimeout(() => setCopied(false), 2000)
    } catch (failure) {
      message.error(failure.message || '复制失败')
    }
  }

  // 复制并关闭
  const handleCopyAndClose = async () => {
    await handleCopy()
    onClose()
  }

  // 重新执行健康检查
  const loadHealth = async () => {
    setHealthLoading(true)
    setError('')
    try {
      const res = await desk.call('tools.health')
      setReport(res)
    } catch (failure) {
      setError(failure.message || '密码健康检查失败')
    } finally {
      setHealthLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    if (mode === 'generate') {
      try {
        const next = generatePassword(options)
        if (active) setPassword(next)
      } catch (failure) {
        if (active) setError(failure.message)
      }
    } else if (mode === 'health') {
      setHealthLoading(true)
      desk
        .call('tools.health')
        .then((value) => {
          if (active) setReport(value)
        })
        .catch((failure) => {
          if (active) setError(failure.message)
        })
        .finally(() => {
          if (active) setHealthLoading(false)
        })
    } else if (mode === 'history') {
      desk
        .call('accounts.history', { id: account?.id })
        .then((value) => {
          if (active) setReport(value)
        })
        .catch((failure) => {
          if (active) setError(failure.message)
        })
    }
    return () => {
      active = false
    }
  }, [mode, account?.id])

  // --- 密码强度评估与熵值估算 ---
  const poolSize = useMemo(() => {
    let size = 0
    if (options.uppercase) size += 26
    if (options.lowercase) size += 26
    if (options.numbers) size += 10
    if (options.symbols) size += 17
    if (options.excludeAmbiguous) size = Math.max(1, size - 8)
    return size
  }, [options])

  const entropyBits = useMemo(() => {
    if (!poolSize || !options.length) return 0
    return Math.round(options.length * Math.log2(poolSize))
  }, [options.length, poolSize])

  const strengthInfo = useMemo(() => {
    if (entropyBits >= 90) return { label: '极强', status: 'very-strong', percent: 100 }
    if (entropyBits >= 65) return { label: '强', status: 'strong', percent: 75 }
    if (entropyBits >= 45) return { label: '一般', status: 'medium', percent: 50 }
    return { label: '较弱', status: 'weak', percent: 25 }
  }, [entropyBits])

  // --- 健康检查分组统计 ---
  const issues = report?.issues || []
  const totalAccounts = report?.total || 0
  const weakCount = issues.filter((i) => i.type === 'weak').length
  const reusedCount = issues.filter((i) => i.type === 'reused').length
  const emptyCount = issues.filter((i) => i.type === 'empty').length

  const filteredIssues = useMemo(() => {
    if (healthFilter === 'all') return issues
    return issues.filter((i) => i.type === healthFilter)
  }, [issues, healthFilter])

  // 模态弹窗标题
  const modalTitle =
    mode === 'generate' ? (
      <span className="modal-title-with-icon">
        <KeyOutlined /> 生成安全密码
      </span>
    ) : mode === 'health' ? (
      <span className="modal-title-with-icon">
        <SafetyCertificateOutlined /> 密码健康检查
      </span>
    ) : (
      <span className="modal-title-with-icon">
        <HistoryOutlined /> 密码历史记录
      </span>
    )

  // 模态弹窗宽度
  const modalWidth = mode === 'health' ? 640 : 520

  // 模态弹窗底部按钮
  const modalFooter =
    mode === 'generate' ? (
      <div className="modal-footer-actions">
        <Button onClick={onClose}>关闭</Button>
        <Button type="primary" icon={copied ? <CheckOutlined /> : <CopyOutlined />} onClick={handleCopyAndClose}>
          {copied ? '已复制' : '复制并关闭'}
        </Button>
      </div>
    ) : mode === 'health' ? (
      <div className="modal-footer-actions">
        <Button icon={<ReloadOutlined />} loading={healthLoading} onClick={loadHealth}>
          重新检查
        </Button>
        <Button type="primary" onClick={onClose}>
          完成
        </Button>
      </div>
    ) : (
      <div className="modal-footer-actions">
        <Button type="primary" onClick={onClose}>
          关闭
        </Button>
      </div>
    )

  return (
    <Modal
      open
      centered
      title={modalTitle}
      width={modalWidth}
      onCancel={onClose}
      footer={modalFooter}
      destroyOnClose
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 14 }} />}

      {/* --- 生成安全密码视图 --- */}
      {mode === 'generate' && (
        <div className="generator-shell">
          {/* 密码展示与快捷操作区 */}
          <div className="generator-output-box">
            <div className="generator-password-text">{password || '••••••••'}</div>
            <div className="generator-output-actions">
              <Button
                icon={<ReloadOutlined />}
                title="重新生成"
                aria-label="重新生成"
                onClick={() => handleRegenerate()}
              />
              <Button
                type="primary"
                icon={copied ? <CheckOutlined /> : <CopyOutlined />}
                onClick={handleCopy}
              >
                {copied ? '已复制' : '复制'}
              </Button>
            </div>
          </div>

          {/* 密码强度指示条 */}
          <div className={'generator-strength-bar strength-' + strengthInfo.status}>
            <span className="strength-label">
              安全强度：
              <b className="strength-name">{strengthInfo.label}</b>
              <span className="strength-entropy">（约 {entropyBits} bits 熵）</span>
            </span>
            <div className="strength-meter">
              <Progress
                percent={strengthInfo.percent}
                showInfo={false}
                size="small"
              />
            </div>
          </div>

          {/* 长度调节 */}
          <div className="generator-section">
            <div className="generator-section-header">
              <span className="field-title">密码长度</span>
              <span className="field-value-badge">{options.length} 位</span>
            </div>
            <div className="length-slider-row">
              <Slider
                min={8}
                max={64}
                value={options.length}
                onChange={(length) => {
                  const next = { ...options, length }
                  setOptions(next)
                  handleRegenerate(next)
                }}
                style={{ flex: 1 }}
              />
              <InputNumber
                aria-label="密码精确长度"
                min={8}
                max={128}
                value={options.length}
                onChange={(val) => {
                  const len = Math.max(8, Math.min(128, Number(val) || 20))
                  const next = { ...options, length: len }
                  setOptions(next)
                  handleRegenerate(next)
                }}
                style={{ width: 68 }}
              />
            </div>
            {/* 长度预设推荐胶囊 */}
            <div className="length-presets-row">
              {[12, 16, 20, 32].map((preset) => (
                <button
                  type="button"
                  key={preset}
                  className={'preset-pill' + (options.length === preset ? ' active' : '')}
                  onClick={() => {
                    const next = { ...options, length: preset }
                    setOptions(next)
                    handleRegenerate(next)
                  }}
                >
                  {preset} 位{preset === 20 ? ' (推荐)' : ''}
                </button>
              ))}
            </div>
          </div>

          {/* 字符类型配置 */}
          <div className="generator-section">
            <span className="field-title">包含字符类型</span>
            <div className="charset-grid">
              <Checkbox
                checked={options.uppercase}
                onChange={(e) => {
                  const next = { ...options, uppercase: e.target.checked }
                  setOptions(next)
                  handleRegenerate(next)
                }}
              >
                大写字母 (A-Z)
              </Checkbox>
              <Checkbox
                checked={options.lowercase}
                onChange={(e) => {
                  const next = { ...options, lowercase: e.target.checked }
                  setOptions(next)
                  handleRegenerate(next)
                }}
              >
                小写字母 (a-z)
              </Checkbox>
              <Checkbox
                checked={options.numbers}
                onChange={(e) => {
                  const next = { ...options, numbers: e.target.checked }
                  setOptions(next)
                  handleRegenerate(next)
                }}
              >
                数字 (0-9)
              </Checkbox>
              <Checkbox
                checked={options.symbols}
                onChange={(e) => {
                  const next = { ...options, symbols: e.target.checked }
                  setOptions(next)
                  handleRegenerate(next)
                }}
              >
                特殊符号 (!@#$…)
              </Checkbox>
            </div>
            <div style={{ marginTop: 10 }}>
              <Checkbox
                checked={options.excludeAmbiguous}
                onChange={(e) => {
                  const next = { ...options, excludeAmbiguous: e.target.checked }
                  setOptions(next)
                  handleRegenerate(next)
                }}
              >
                排除易混淆字符 (1, l, I, 0, O)
              </Checkbox>
            </div>
          </div>
        </div>
      )}

      {/* --- 本机密码健康检查视图 --- */}
      {mode === 'health' && (
        <div className="health-shell">
          {/* 隐私提示条 */}
          <div className="health-privacy-banner">
            <SafetyCertificateOutlined />
            <span>全部安全检查均在本机内存离线完成，密码绝不离开当前电脑。</span>
          </div>

          {healthLoading ? (
            <div className="health-loading-box">
              <Spin />
              <span>正在分析本机密码库安全健康状态…</span>
            </div>
          ) : (
            <>
              {/* 四格数据指标看板 */}
              <div className="health-metrics-grid">
                <div className="health-metric-card">
                  <span className="metric-num">{totalAccounts}</span>
                  <span className="metric-label">检查账号</span>
                </div>
                <div className={'health-metric-card' + (weakCount > 0 ? ' metric-warning' : '')}>
                  <span className="metric-num">{weakCount}</span>
                  <span className="metric-label">弱密码</span>
                </div>
                <div className={'health-metric-card' + (reusedCount > 0 ? ' metric-danger' : '')}>
                  <span className="metric-num">{reusedCount}</span>
                  <span className="metric-label">重复密码</span>
                </div>
                <div className={'health-metric-card' + (emptyCount > 0 ? ' metric-muted' : '')}>
                  <span className="metric-num">{emptyCount}</span>
                  <span className="metric-label">缺少密码</span>
                </div>
              </div>

              {/* 分类筛选器 */}
              {issues.length > 0 && (
                <div className="health-filter-row">
                  <Segmented
                    value={healthFilter}
                    onChange={setHealthFilter}
                    options={[
                      { value: 'all', label: `全部问题 (${issues.length})` },
                      { value: 'weak', label: `弱密码 (${weakCount})` },
                      { value: 'reused', label: `重复密码 (${reusedCount})` },
                      { value: 'empty', label: `缺少密码 (${emptyCount})` }
                    ]}
                    block
                  />
                </div>
              )}

              {/* 问题列表或极佳状态 */}
              <div className="health-issues-container">
                {issues.length === 0 ? (
                  <div className="health-empty-state">
                    <div className="empty-shield-icon">
                      <SafetyCertificateOutlined />
                    </div>
                    <h4>密码库状态极佳</h4>
                    <p>
                      已检查全部 {totalAccounts} 个账号，未发现弱密码、重复口令或未设密码的情况。
                    </p>
                  </div>
                ) : filteredIssues.length === 0 ? (
                  <Empty description="该分类下没有发现异常账号" style={{ padding: '28px 0' }} />
                ) : (
                  <div className="health-issues-list">
                    {filteredIssues.map((item, idx) => (
                      <div className="health-issue-item" key={`${item.id}-${item.type}-${idx}`}>
                        <div className="issue-item-left">
                          <AccountMark account={{ title: item.title }} />
                          <div className="issue-item-meta">
                            <div className="issue-item-title-row">
                              <span className="issue-item-title">{item.title}</span>
                              {item.type === 'weak' && <Tag color="warning">弱密码</Tag>}
                              {item.type === 'reused' && <Tag color="error">重复密码</Tag>}
                              {item.type === 'empty' && <Tag>缺少密码</Tag>}
                            </div>
                            <span className="issue-item-detail">{item.detail}</span>
                          </div>
                        </div>
                        {onLocateAccount && (
                          <Button
                            size="small"
                            type="link"
                            className="issue-locate-btn"
                            onClick={() => onLocateAccount(item.id)}
                          >
                            定位账号 &gt;
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* --- 密码历史记录视图 --- */}
      {mode === 'history' && (
        <div className="history-shell">
          {!report ? (
            <div style={{ textAlign: 'center', padding: '30px 0' }}>
              <Spin />
              <p style={{ marginTop: 10, color: 'var(--gate-muted)' }}>正在读取密码历史…</p>
            </div>
          ) : !report.items?.length ? (
            <Empty description="该账号暂无历史密码记录" style={{ padding: '24px 0' }} />
          ) : (
            <div className="history-list">
              {report.items.map((item) => (
                <HistoryRow
                  key={item.index}
                  item={item}
                  account={account}
                  revision={report.rev}
                  onError={setError}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

function HistoryRow({ item, account, revision, onError }) {
  const [value, setValue] = useState('')
  const [copied, setCopied] = useState(false)

  const handleToggle = async () => {
    if (value) {
      setValue('')
      return
    }
    try {
      const result = await desk.call('accounts.history', {
        id: account.id,
        index: item.index,
        expectedRev: revision
      })
      setValue(result.value)
    } catch (failure) {
      onError(failure.message || '读取历史密码失败')
    }
  }

  const handleCopyHistory = async () => {
    try {
      const result = await desk.call('accounts.history', {
        id: account.id,
        index: item.index,
        expectedRev: revision
      })
      await desk.copyText(result.value)
      setCopied(true)
      message.success('历史密码已复制到剪贴板')
      setTimeout(() => setCopied(false), 2000)
    } catch (failure) {
      onError(failure.message || '复制历史密码失败')
    }
  }

  return (
    <div className="history-row-item">
      <div className="history-info">
        <span className="history-date">{new Date(item.updateAt).toLocaleString('zh-CN')}</span>
        <span className="history-password-display">{value || '••••••••'}</span>
      </div>
      <div className="history-actions">
        <Button size="small" onClick={handleToggle}>
          {value ? '隐藏' : '查看'}
        </Button>
        <Button
          size="small"
          type="primary"
          icon={copied ? <CheckOutlined /> : <CopyOutlined />}
          onClick={handleCopyHistory}
        >
          {copied ? '已复制' : '复制'}
        </Button>
      </div>
    </div>
  )
}
