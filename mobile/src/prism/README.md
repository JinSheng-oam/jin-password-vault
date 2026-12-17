# Prism UI（React Native 仿制组件库）

参考 `prism_ui` 的设计语言（单一强调色 × 四种风格、明暗双模式、iOS 风格圆角与分组列表、胶囊控件、纸张/卡片表面层级），使用 React Native + TypeScript **独立实现**；不包含其 GPL-3.0 代码，可随本工程 MIT 许可发布。

## 快速开始

```tsx
import { PrismThemeProvider, PrismButton, PrismText } from './src/prism';

export function App() {
  return (
    <PrismThemeProvider seedColor="#2563EB" style="vivid" brightness="light">
      <PrismButton title="保存" onPress={() => {}} />
      <PrismText variant="body">正文</PrismText>
    </PrismThemeProvider>
  );
}
```

`PrismThemeProvider` 不传 `brightness` 时跟随系统明暗；`reduceMotion` 会关闭所有动画。

## 配色引擎（`color.ts`）

- `seededColorScheme({ seedColor, brightness, style })`：由单一强调色通过 CIELCh 色阶推导全套语义色（主色/容器、次色、第三色、状态色、表面层级、描边、玻璃色），超出 sRGB 色域时保明度、保色相压缩彩度。
- 四种风格：
  - `vivid`：种子色作为高饱和强调色。
  - `tinted`：强调色同 vivid，同时让表面/卡片带上种子色相。
  - `soft`：降低彩度、更克制的默认风格。
  - `monochrome`：去除所有色相，仅保留明暗层次。
- 颜色对比：主色/状态色上的前景自动选择高对比色，正文与次要文本满足 WCAG AA/AAA。
- 提供 `withAlpha`、`mix`、`contrastRatio`、`hexToLch`、`lchToHex` 等工具。

## 组件

| 模块 | 导出 | 说明 |
| --- | --- | --- |
| `theme.tsx` | `PrismThemeProvider` / `usePrismTheme` / `createPrismTheme` | 主题上下文；`usePrismTheme()` 取 `scheme / radii / spacing / typography / motion` |
| `Surface.tsx` | `PrismSurface` / `PrismCard` | `page / card / block / inset` 表面层级 |
| `PrismText.tsx` | `PrismText` | `display / largeTitle / title / headline / body / callout / subhead / footnote / caption / overline` |
| `Button.tsx` | `PrismButton` / `PrismIconButton` | `filled / tinted / plain / destructive / glass`，`small / medium / large`，支持 loading、disabled、fullWidth，带按压回弹 |
| `Switch.tsx` | `PrismSwitch` | iOS 风格开关，轨道颜色与拇指位置弹簧过渡 |
| `SegmentedControl.tsx` | `PrismSegmentedControl` | 胶囊分段控件，选中拇指滑动动画 |
| `ListRow.tsx` | `PrismGroupedList` / `PrismListRow` | 分组卡片列表、内缩分隔线、chevron/leading/trailing、destructive |
| `TextField.tsx` | `PrismTextField` / `PrismSearchField` | 聚焦/错误描边、label、helper、错误文案；搜索框带清空按钮 |
| `Chip.tsx` | `PrismChip` | 筛选胶囊标签 |
| `Banner.tsx` | `PrismBanner` | `info / success / warning / error` 提示条，可带操作 |
| `Dialog.tsx` | `PrismDialog` | 居中模态对话框，可自定义 actions |
| `Sheet.tsx` | `PrismSheet` | 底部面板，大圆角 + 拖拽条 + 可选 footer |
| `Feedback.tsx` | `PrismSkeleton` / `PrismSpinner` / `PrismDivider` | 骨架屏（呼吸动画）、加载指示、分隔线 |

## 预览

`PrismShowcase` 是完整的组件展示页，自带风格/明暗/种子色切换：

```tsx
import { PrismShowcase } from './src/prism';

// 在任意页面或临时入口渲染
export default PrismShowcase;
```

## 已接入现有页面

`App.tsx` 在现有 `ThemeProvider` 内包裹了 `PrismAppTheme`（`bridge.tsx`）：

- 明暗跟随当前解析后的主题；
- `liquid-glass` → `tinted`，`material-expressive` 动态配色 → `vivid`，其余 → `soft`；
- 种子色取当前主题的 `primary`；`reduceMotion` 同步外观偏好。

以下现有模块已改用 Prism 组件：

- `src/ui/controls.tsx`：`Button` → `PrismButton`、`Field` → `PrismTextField`、`SectionHeading` → `PrismText` + 主题色；所有使用这些控件的页面（解锁/配对、设置、账号/分组编辑、同步管理、恢复备份、自建服务器、密码生成器等）自动切换为 Prism 外观。
- `Switch`：`Main.tsx`、`AccountEditor.tsx`、`ChangeServerModal.tsx`、`SelfhostModal.tsx`、`PasswordGeneratorControls.tsx` 已从 React Native `Switch` 迁移为 `PrismSwitch`（保留 `onValueChange` 兼容别名）。
- `VaultHome.tsx`：筛选 Chips 改用 `PrismChip`，保持 `筛选…` 无障碍标签与点击反馈。

## 验证

```powershell
cd mobile
npm run typecheck
npm run lint
npm test -- --runInBand
```

`__tests__/prismUi.test.tsx` 覆盖：4 风格 × 明暗色板完整性与对比度、暗色表面层级、黑白风格无色相、tinted 表面着色 / soft 彩度收敛、缓存与非法种子回退、Provider 令牌、各组件交互与展示页渲染。
