// src/prism/index.ts
// Prism UI：仿 prism_ui 设计语言的 React Native 组件库（MIT，独立实现）。

export {
  seededColorScheme,
  parseHex,
  toHex,
  hexToLch,
  lchToHex,
  withAlpha,
  mix,
  relativeLuminance,
  contrastRatio,
  readableOn,
} from './color';
export type {
  ColorStyle,
  Brightness,
  Rgb,
  Lch,
  PrismColorScheme,
} from './color';

export {
  PrismThemeProvider,
  usePrismTheme,
  createPrismTheme,
  prismRadii,
  prismSpacing,
  prismTypography,
  DEFAULT_SEED_COLOR,
  DEFAULT_COLOR_STYLE,
} from './theme';
export type {
  PrismThemeValue,
  PrismThemeProviderProps,
  CreatePrismThemeOptions,
  PrismMotion,
  PrismTypographyVariant,
} from './theme';

export {
  PrismSurface,
  PrismCard,
  surfaceLevelColor,
} from './Surface';
export type {
  PrismSurfaceProps,
  PrismCardProps,
  SurfaceLevel,
} from './Surface';

export { PrismText } from './PrismText';
export type { PrismTextProps } from './PrismText';

export {
  PrismButton,
  PrismIconButton,
  buttonColors,
} from './Button';
export type {
  PrismButtonProps,
  PrismButtonVariant,
  PrismButtonSize,
  PrismIconButtonProps,
} from './Button';

export {
  PrismSwitch,
  SWITCH_TRACK_WIDTH,
  SWITCH_TRACK_HEIGHT,
} from './Switch';
export type { PrismSwitchProps } from './Switch';

export { PrismSegmentedControl } from './SegmentedControl';
export type {
  PrismSegmentOption,
  PrismSegmentedControlProps,
} from './SegmentedControl';

export {
  PrismListRow,
  PrismGroupedList,
} from './ListRow';
export type {
  PrismListRowProps,
  PrismGroupedListProps,
} from './ListRow';

export {
  PrismTextField,
  PrismSearchField,
} from './TextField';
export type {
  PrismTextFieldProps,
  PrismSearchFieldProps,
} from './TextField';

export { PrismChip } from './Chip';
export type { PrismChipProps } from './Chip';

export { PrismBanner, bannerColors } from './Banner';
export type {
  PrismBannerProps,
  PrismBannerTone,
  PrismBannerAction,
} from './Banner';

export { PrismDialog } from './Dialog';
export type {
  PrismDialogProps,
  PrismDialogAction,
} from './Dialog';

export { PrismSheet } from './Sheet';
export type { PrismSheetProps } from './Sheet';

export {
  PrismSkeleton,
  PrismSpinner,
  PrismDivider,
} from './Feedback';
export type {
  PrismSkeletonProps,
  PrismSpinnerProps,
} from './Feedback';

export { PrismShowcase } from './PrismShowcase';

export { PrismAppTheme, resolvePrismStyle } from './bridge';

export { usePressScale } from './motion';
