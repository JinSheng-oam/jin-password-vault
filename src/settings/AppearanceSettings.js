import React from 'react'
import { CheckOutlined, InfoCircleOutlined, SkinOutlined } from '@ant-design/icons'
import { THEME_STYLES, readThemeStyle } from '../themeStyle'

const THEME_OPTIONS = [
  {
    id: 'classic',
    name: '极简灰白',
    sub: 'Classic Monochrome',
    desc: '纯粹中性灰阶，低刺激，专注密码与凭据本身。',
    tags: ['中性高反差', '石墨碳黑', '经典克制'],
    accent: '#18181b',
    bg: '#f4f4f6',
    surface: '#ffffff',
    border: '#e4e4e7',
    activeBar: '#18181b',
    activeBg: '#ebeef2'
  },
  {
    id: 'windows',
    name: '纸本文册',
    sub: 'Paper & Vermilion',
    desc: '温润仿纸米黄质感，朱红标引，沉静典雅。',
    tags: ['护眼暖色', '朱红索引', '宋体排印'],
    accent: '#aa543e',
    bg: '#f3ede1',
    surface: '#faf7ef',
    border: '#cfc3af',
    activeBar: '#aa543e',
    activeBg: '#ebdcd2'
  },
  {
    id: 'extension',
    name: '题名检阅',
    sub: 'Modern Slate',
    desc: '明快现代科技深蓝，辨识度高，支持系统深色模式。',
    tags: ['科技深蓝', '清晰扫描', '支持系统暗色'],
    accent: '#2563eb',
    bg: '#edf3f9',
    surface: '#ffffff',
    border: '#cbd5e1',
    activeBar: '#2563eb',
    activeBg: '#e0edff'
  }
]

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
    const currentTheme = this.state.themeStyle || 'classic'
    return (
      <>
        {this.props.active && (
          <div className="setting-full-width">
            <div className="setting-panel setting-appearance-panel">
              <div className="setting-panel-header">
                <span className="setting-panel-icon setting-panel-icon-theme" aria-hidden="true">
                  <SkinOutlined />
                </span>
                <div className="setting-panel-title">主题风格与外观预设</div>
              </div>

              <div className="setting-field">
                <div className="setting-theme-grid">
                  {THEME_OPTIONS.map((theme) => {
                    const isSelected = currentTheme === theme.id
                    return (
                      <div
                        key={theme.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isSelected}
                        className={`setting-theme-card theme-card-${theme.id} ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => this.handleThemeStyleChange(theme.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            this.handleThemeStyleChange(theme.id)
                          }
                        }}
                      >
                        {/* 真实的微缩界面Specimen */}
                        <div
                          className="theme-card-specimen"
                          style={{ backgroundColor: theme.bg }}
                          aria-hidden="true"
                        >
                          <div
                            className="mini-window"
                            style={{ backgroundColor: theme.surface, borderColor: theme.border }}
                          >
                            <div className="mini-header" style={{ borderBottomColor: theme.border }}>
                              <span className="mini-dot" style={{ backgroundColor: theme.accent }} />
                              <span className="mini-bar mini-bar-title" />
                            </div>
                            <div className="mini-body">
                              <div className="mini-side" style={{ borderRightColor: theme.border }}>
                                <span className="mini-bar is-active" style={{ backgroundColor: theme.activeBg }} />
                                <span className="mini-bar" />
                                <span className="mini-bar" />
                              </div>
                              <div className="mini-list" style={{ borderRightColor: theme.border }}>
                                <div
                                  className="mini-row is-selected"
                                  style={{
                                    backgroundColor: theme.activeBg,
                                    borderLeftColor: theme.activeBar
                                  }}
                                >
                                  <span className="mini-icon" style={{ backgroundColor: theme.activeBar }} />
                                  <span className="mini-bar" />
                                </div>
                                <div className="mini-row">
                                  <span className="mini-icon" />
                                  <span className="mini-bar" />
                                </div>
                                <div className="mini-row">
                                  <span className="mini-icon" />
                                  <span className="mini-bar" />
                                </div>
                              </div>
                              <div className="mini-detail">
                                <span className="mini-bar mini-bar-long" />
                                <span className="mini-bar" />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* 卡片信息区 */}
                        <div className="theme-card-info">
                          <div className="theme-card-meta">
                            <div className="theme-card-title-row">
                              <span className="theme-card-name">{theme.name}</span>
                              <span className="theme-card-sub">{theme.sub}</span>
                            </div>
                            <span className={`theme-card-radio ${isSelected ? 'is-checked' : ''}`}>
                              {isSelected && <CheckOutlined />}
                            </span>
                          </div>
                          <p className="theme-card-desc">{theme.desc}</p>
                          <div className="theme-card-tags">
                            {theme.tags.map((tag, idx) => (
                              <span key={idx} className="theme-card-tag-pill">
                                {tag}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="setting-theme-footer-tip">
                <InfoCircleOutlined className="setting-theme-tip-icon" />
                <span>
                  所选主题将在密码库主页、门禁解锁卡片及独立密码生成器中同步生效。其中「题名检阅」支持随操作系统自动切换深色模式。
                </span>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
}
