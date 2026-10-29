import './suppress-resize-observer'
import React from 'react'
import { render } from 'react-dom'
import VaultApp from './VaultApp'
import { THEME_STYLES } from './preferences'

export const mountVault = mode => {
  const root = document.getElementById('root')
  const mount = requestedTheme => {
    const themeStyle = THEME_STYLES.includes(requestedTheme) ? requestedTheme : 'extension'
    document.documentElement.dataset.themeStyle = themeStyle
    document.body.dataset.themeStyle = themeStyle
    render(<VaultApp mode={mode} initialThemeStyle={themeStyle} />, root)
  }

  chrome.storage.local.get('extensionPreferences')
    .then(({ extensionPreferences }) => mount(extensionPreferences?.themeStyle))
    .catch(() => mount('extension'))
}
