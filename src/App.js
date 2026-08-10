import React from 'react'
import Passwords from './Passwords'
import Random from './Random'
import { ConfigProvider, theme as antdTheme } from 'antd'

export default class App extends React.Component {
  state = {
    code: '',
    theme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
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
  }

  componentWillUnmount () {
    if (this.themeMediaQuery) this.themeMediaQuery.removeEventListener('change', this.handleThemeChange)
  }

  handleThemeChange = (event) => {
    this.setState({ theme: event.matches ? 'dark' : 'light' })
  }

  render () {
    const { code, theme } = this.state
    const providerTheme = {
      token: {
        fontFamily: 'system-ui, "PingFang SC", "Helvetica Neue", "Microsoft Yahei", sans-serif'
      },
      algorithm: theme === 'dark' ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm
    }
    if (code === 'passwords') return <ConfigProvider theme={providerTheme}><Passwords /></ConfigProvider>
    if (code === 'random') return <ConfigProvider theme={providerTheme}><Random /></ConfigProvider>
    return false
  }
}
