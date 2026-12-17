import './suppress-resize-observer'
import React from 'react'
import { render } from 'react-dom'
import VaultApp from './VaultApp'
import { THEME_STYLES } from './preferences'

const THEME_CACHE_KEY = 'vault.themeStyle'

const normalizeThemeStyle = requested => (THEME_STYLES.includes(requested) ? requested : 'extension')

export const mountVault = mode => {
  const root = document.getElementById('root')
  let cachedTheme = 'extension'
  try {
    cachedTheme = normalizeThemeStyle(window.localStorage.getItem(THEME_CACHE_KEY))
  } catch (_) {}

  const applyThemeAttr = themeStyle => {
    document.documentElement.dataset.themeStyle = themeStyle
    document.body.dataset.themeStyle = themeStyle
  }

  applyThemeAttr(cachedTheme)
  render(<VaultApp mode={mode} initialThemeStyle={cachedTheme} />, root)

  chrome.storage.local.get('extensionPreferences')
    .then(({ extensionPreferences }) => {
      const nextTheme = normalizeThemeStyle(extensionPreferences?.themeStyle)
      if (nextTheme !== cachedTheme) {
        applyThemeAttr(nextTheme)
      }
      try {
        window.localStorage.setItem(THEME_CACHE_KEY, nextTheme)
      } catch (_) {}
    })
    .catch(() => {})
}
