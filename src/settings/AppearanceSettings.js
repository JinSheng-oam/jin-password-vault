import React from 'react'
import { Select } from 'antd'
import { SkinOutlined } from '@ant-design/icons'
import { THEME_STYLES, readThemeStyle } from '../themeStyle'

export default class AppearanceSettings extends React.Component {
  state = { themeStyle: readThemeStyle() }

  isDialogOpen = () => Boolean(false)
  handleThemeStyleChange = (themeStyle) => {
    if (!THEME_STYLES.includes(themeStyle)) return
    this.setState({ themeStyle })
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem('vault.themeStyle', themeStyle)
    }
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
    }
    if (this.props.onThemeChange) {
      this.props.onThemeChange(themeStyle)
    }
    window.dispatchEvent(new CustomEvent('vault-theme-style-change', { detail: { themeStyle } }))
  }
  render() {
    return (
      <>
        {this.props.active && (
          <div className="setting-columns">
            <div className="setting-panel setting-appearance-panel">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-theme" aria-hidden="true">
                  <SkinOutlined />
                </span>
                <div className="setting-panel-title">外观</div>
              </div>
              <div className="setting-field">
                <div className="setting-field-label">选择风格预设</div>
                <Select
                  style={{ width: '100%' }}
                  value={this.state.themeStyle || 'classic'}
                  onChange={this.handleThemeStyleChange}
                  options={[
                    { value: 'classic', label: '极简灰白' },
                    { value: 'windows', label: '纸本文册' },
                    { value: 'extension', label: '题名检阅' }
                  ]}
                />
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
}
