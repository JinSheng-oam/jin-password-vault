import React from 'react'
import { render } from 'react-dom'
import { ConfigProvider, theme as antdTheme } from 'antd'
import 'antd/dist/reset.css'
import './vault.less'
import VaultApp from './VaultApp'

const dark = window.matchMedia('(prefers-color-scheme: dark)').matches

render(
  <ConfigProvider theme={{ algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm, token: { colorPrimary: dark ? '#6ea3d8' : '#1e3a5f' } }}>
    <VaultApp mode='sidepanel' />
  </ConfigProvider>,
  document.getElementById('root')
)
