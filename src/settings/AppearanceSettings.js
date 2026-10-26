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
    const { themeStyle } = this.state

    return (
      <>
        {this.props.active && (
          <div className="setting-columns">
            <div className="setting-panel setting-appearance-panel">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-theme" aria-hidden="true">
                  <SkinOutlined />
                </span>
                <div className="setting-panel-title">界面外观与主题风格</div>
              </div>
              <div className="setting-edge-description">
                设置应用界面的排印字体、色彩氛围与排版形态。设置将立即在本机生效。
              </div>
              <div className="setting-field">
                <div className="setting-field-label">选择风格预设</div>
                <Select
                  style={{ width: '100%' }}
                  value={this.state.themeStyle || 'classic'}
                  onChange={this.handleThemeStyleChange}
                  options={[
                    { value: 'classic', label: '极简灰白（uTools 原生默认风格）' },
                    { value: 'windows', label: '纸本文册（Windows 经典 · 古典账册）' },
                    { value: 'extension', label: '题名检阅（扩展风格 · 现代卡片双栏）' }
                  ]}
                />
              </div>
              <div className="setting-field" style={{ marginTop: 16 }}>
                <div className="setting-field-label">风格说明</div>
                <div className="setting-field-help">
                  {this.state.themeStyle === 'windows' &&
                    '古典中文宋体排印，温润宣纸暖底色与朱砂红印章色，细密账册质感。'}
                  {this.state.themeStyle === 'extension' &&
                    '现代系统无衬线排印，双栏卡片式题名检阅目录与圆润按键标签。'}
                  {(!this.state.themeStyle || this.state.themeStyle === 'classic') &&
                    '经典灰白背景，Ant Design 原生色彩与多级树形目录排版。'}
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
}
