import React from 'react'
import { render } from 'react-dom'
import { ConfigProvider, theme as antdTheme } from 'antd'
import 'antd/dist/reset.css'
import './vault.less'
import VaultApp from './VaultApp'

const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
const tokens = dark
  ? { colorPrimary: '#d87961', colorBgBase: '#221f1a', colorBgContainer: '#2c2821', colorBgElevated: '#302a23', colorText: '#f0e8da', colorTextSecondary: '#c3b8a6', colorBorder: '#665a4b', borderRadius: 3 }
  : { colorPrimary: '#aa543e', colorBgBase: '#f3ede1', colorBgContainer: '#faf7ef', colorBgElevated: '#faf7ef', colorText: '#292720', colorTextSecondary: '#625b50', colorBorder: '#d9d0be', borderRadius: 3 }

render(
  <ConfigProvider theme={{ algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: tokens }}>
    <VaultApp mode='sidepanel' />
  </ConfigProvider>,
  document.getElementById('root')
)
