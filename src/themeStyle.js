export const THEME_STYLES = ['classic', 'windows', 'extension']

export const normalizeThemeStyle = (themeStyle) => (
  THEME_STYLES.includes(themeStyle) ? themeStyle : 'classic'
)

export const readThemeStyle = () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'classic'
    return normalizeThemeStyle(window.localStorage.getItem('vault.themeStyle'))
  } catch (error) {
    return 'classic'
  }
}
