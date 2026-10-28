import React from 'react'
import Passwords from './Passwords'
import Random from './Random'
import { ConfigProvider, theme as antdTheme } from 'antd'
import { THEME_STYLES, readThemeStyle } from './themeStyle'

const THEME_STYLE_EVENT = 'vault-theme-style-change'

const getFontFamily = (themeStyle) => {
  if (themeStyle === 'windows') return '"Segoe UI", -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif'
  if (themeStyle === 'extension') return '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif'
  return 'system-ui, "Segoe UI", -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif'
}

const getThemeTokens = (themeStyle, dark) => {
  if (themeStyle === 'windows') {
    return {
      colorPrimary: '#9e3a34',
      colorBgBase: '#f3ede1',
      colorBgContainer: '#faf7ef',
      colorBgElevated: '#faf7ef',
      colorBorder: '#dfd6c4',
      colorBorderSecondary: '#dfd6c4',
      colorText: '#23201a',
      colorTextSecondary: '#62584b'
    }
  }
  if (themeStyle === 'extension') {
    return dark
      ? {
          colorPrimary: '#60a5fa',
          colorBgBase: '#0f172a',
          colorBgContainer: '#111827',
          colorBgElevated: '#111827',
          colorBorder: '#293449',
          colorBorderSecondary: '#293449',
          colorText: '#e5e7eb',
          colorTextSecondary: '#cbd5e1'
        }
      : {
          colorPrimary: '#2563eb',
          colorBgBase: '#edf3f9',
          colorBgContainer: '#ffffff',
          colorBgElevated: '#ffffff',
          colorBorder: '#cbd5e1',
          colorBorderSecondary: '#e2e8f0',
          colorText: '#0f172a',
          colorTextSecondary: '#475569'
        }
  }
  return {
    colorPrimary: '#18181b',
    colorBgBase: '#f4f4f6',
    colorBgContainer: '#ffffff',
    colorBgElevated: '#ffffff',
    colorBorder: '#e4e4e7',
    colorBorderSecondary: '#e4e4e7',
    colorText: '#18181b',
    colorTextSecondary: '#71717a'
  }
}

export default class App extends React.Component {
  state = {
    code: '',
    systemTheme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    themeStyle: readThemeStyle()
  }

  componentDidMount () {
    // 进入插件
    window.utools.onPluginEnter(({ code }) => {
      this.setState({ code })
    })
    // 退出插件
    window.utools.onPluginOut(() => {
      this.setState({ code: '' })
    })
    // 主题切换事件
    this.themeMediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    this.themeMediaQuery.addEventListener('change', this.handleThemeChange)
    window.addEventListener(THEME_STYLE_EVENT, this.handleThemeStyleChange)
  }

  componentWillUnmount () {
    if (this.themeMediaQuery) this.themeMediaQuery.removeEventListener('change', this.handleThemeChange)
    window.removeEventListener(THEME_STYLE_EVENT, this.handleThemeStyleChange)
  }

  handleThemeChange = (event) => {
    this.setState({ systemTheme: event.matches ? 'dark' : 'light' })
  }

  handleThemeStyleChange = (event) => {
    const requested = event && event.detail && event.detail.themeStyle
    const themeStyle = THEME_STYLES.includes(requested) ? requested : readThemeStyle()
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.themeStyle = themeStyle
      document.body.dataset.themeStyle = themeStyle
    }
    this.setState({ themeStyle })
  }

  render () {
    const { code, systemTheme, themeStyle } = this.state
    const theme = themeStyle === 'extension' && systemTheme === 'dark' ? 'dark' : 'light'
    const providerTheme = {
      token: {
        fontFamily: getFontFamily(themeStyle),
        ...getThemeTokens(themeStyle, theme === 'dark')
      },
      algorithm: theme === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm
    }
    if (code === 'passwords') return <ConfigProvider theme={providerTheme}><Passwords /></ConfigProvider>
    if (code === 'random') return <ConfigProvider theme={providerTheme}><Random /></ConfigProvider>
    return false
  }
}
