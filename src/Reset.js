import React from 'react'
import { Button, Segmented } from 'antd'
import {
  ArrowLeftOutlined,
  CloudSyncOutlined,
  FileSearchOutlined,
  LockOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SkinOutlined
} from '@ant-design/icons'

import SecuritySettings from './settings/SecuritySettings'
import SyncSettings from './settings/SyncSettings'
import AiSettings from './settings/AiSettings'
import AppearanceSettings from './settings/AppearanceSettings'
import SystemSettings from './settings/SystemSettings'

export default class Reset extends React.Component {
  state = { activeTab: this.props.initialTab || 'security' }
  sections = {}
  componentDidMount() {
    window.addEventListener('keydown', this.handleGlobalKeyDown, true)
  }
  componentWillUnmount() {
    window.removeEventListener('keydown', this.handleGlobalKeyDown, true)
  }
  componentDidUpdate(prevProps) {
    if (
      this.props.initialTab &&
      this.props.initialTab !== prevProps.initialTab &&
      this.props.initialTab !== this.state.activeTab
    )
      this.setState({ activeTab: this.props.initialTab })
  }
  handleGlobalKeyDown = (event) => {
    if (event.key !== 'Escape' || Object.values(this.sections).some((section) => section?.isDialogOpen())) return
    event.preventDefault()
    this.handleBack()
  }
  handleBack = () => {
    if (this.props.onCancel) return this.props.onCancel()
    if (this.props.onOut) return this.props.onOut()
  }
  render() {
    const { activeTab } = this.state
    return (
      <div className="setting-body">
        {' '}
        <header className="setting-page-header">
          <Button className="setting-back" icon={<ArrowLeftOutlined />} onClick={this.handleBack}>
            返回主页
          </Button>
          <span className="setting-page-divider" aria-hidden="true" />
          <h2 className="setting-page-title">设置</h2>
          <div className="setting-header-nav">
            <Segmented
              value={activeTab}
              onChange={(tab) => this.setState({ activeTab: tab })}
              options={[
                {
                  value: 'security',
                  label: (
                    <span>
                      <SafetyCertificateOutlined />
                      安全与密码
                    </span>
                  )
                },
                {
                  value: 'sync',
                  label: (
                    <span>
                      <CloudSyncOutlined />
                      多端同步
                    </span>
                  )
                },
                {
                  value: 'ai',
                  label: (
                    <span>
                      <RobotOutlined />
                      AI 设置
                    </span>
                  )
                },
                {
                  value: 'appearance',
                  label: (
                    <span>
                      <SkinOutlined />
                      外观与主题
                    </span>
                  )
                },
                {
                  value: 'system',
                  label: (
                    <span>
                      <FileSearchOutlined />
                      系统与高级
                    </span>
                  )
                }
              ]}
              className="setting-segmented-tabs"
            />
          </div>
          <span className="setting-page-lock">
            <LockOutlined aria-hidden="true" />
            数据只保存在本机
          </span>
        </header>
        <div className="setting-container setting-container-wide setting-body-wide">
          <SecuritySettings
            {...this.props}
            active={activeTab === 'security'}
            ref={(section) => {
              this.sections.security = section
            }}
          />
          <SyncSettings
            {...this.props}
            active={activeTab === 'sync'}
            ref={(section) => {
              this.sections.sync = section
            }}
          />
          <AiSettings
            {...this.props}
            active={activeTab === 'ai'}
            ref={(section) => {
              this.sections.ai = section
            }}
          />
          <AppearanceSettings
            {...this.props}
            active={activeTab === 'appearance'}
            ref={(section) => {
              this.sections.appearance = section
            }}
          />
          <SystemSettings
            {...this.props}
            active={activeTab === 'system'}
            ref={(section) => {
              this.sections.system = section
            }}
          />
        </div>
      </div>
    )
  }
}
