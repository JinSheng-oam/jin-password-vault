const FONT_OPTIONS = [
  { value: 'theme', label: '跟随主题' },
  { value: 'yahei', label: '微软雅黑', family: '"Microsoft YaHei", "Segoe UI", sans-serif' },
  { value: 'segoe', label: 'Segoe UI', family: '"Segoe UI", "Microsoft YaHei", sans-serif' },
  { value: 'song', label: '宋体', family: 'SimSun, "Noto Serif CJK SC", serif' },
  { value: 'kai', label: '楷体', family: 'KaiTi, SimSun, serif' },
  { value: 'mono', label: '等宽字体', family: '"Cascadia Mono", Consolas, "Microsoft YaHei", monospace' }
]

const FONT_SIZES = [12, 14, 16, 18, 20]

function normalizeTypography(value = {}) {
  return {
    fontFamily: FONT_OPTIONS.find((font) => font.value === value.fontFamily)?.value || 'theme',
    fontSize: FONT_SIZES.includes(value.fontSize) ? value.fontSize : 14
  }
}

module.exports = { FONT_OPTIONS, FONT_SIZES, normalizeTypography }
