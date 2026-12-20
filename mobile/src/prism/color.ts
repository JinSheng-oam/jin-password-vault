// src/prism/color.ts
// 种子色主题引擎：从单一强调色推导完整明暗色板。
// 思路参考 prism_ui 的「一个种子色 × 四种风格」模型，使用 CIELCh 独立实现，
// 不包含任何 GPL 代码。

export type ColorStyle = 'vivid' | 'tinted' | 'soft' | 'monochrome';
export type Brightness = 'light' | 'dark';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 感知色相/彩度/明度：L 对应 CIELAB L*（0..100，即 tone），C 为 LCh 彩度。 */
export interface Lch {
  l: number;
  c: number;
  h: number;
}

export interface PrismColorScheme {
  brightness: Brightness;
  style: ColorStyle;
  seed: string;

  primary: string;
  onPrimary: string;
  primaryContainer: string;
  onPrimaryContainer: string;

  secondary: string;
  onSecondary: string;
  secondaryContainer: string;
  onSecondaryContainer: string;

  tertiary: string;
  onTertiary: string;
  tertiaryContainer: string;
  onTertiaryContainer: string;

  error: string;
  onError: string;
  errorContainer: string;
  onErrorContainer: string;

  success: string;
  onSuccess: string;
  successContainer: string;
  onSuccessContainer: string;

  warning: string;
  onWarning: string;
  warningContainer: string;
  onWarningContainer: string;

  surface: string;
  surfaceBright: string;
  surfaceContainerLowest: string;
  surfaceContainerLow: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  surfaceContainerHighest: string;

  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  outlineVariant: string;

  inverseSurface: string;
  onInverseSurface: string;
  inversePrimary: string;

  scrim: string;
  shadow: string;

  glassTint: string;
  glassStroke: string;
}

// ---------------------------------------------------------------------------
// sRGB <-> CIELAB (D65)
// ---------------------------------------------------------------------------

const WHITE_POINT = { x: 95.047, y: 100, z: 108.883 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}

function linearToSrgb(channel: number): number {
  return channel <= 0.0031308
    ? channel * 12.92
    : 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
}

function labF(t: number): number {
  return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

function labFInv(t: number): number {
  return t > 6 / 29 ? t * t * t : 3 * (6 / 29) * (6 / 29) * (t - 4 / 29);
}

export function parseHex(hex: string): Rgb {
  let value = hex.trim().replace(/^#/, '');
  if (value.length === 3) {
    value = value
      .split('')
      .map(ch => ch + ch)
      .join('');
  }
  if (value.length === 8) {
    value = value.slice(0, 6);
  }
  if (!/^[0-9a-fA-F]{6}$/.test(value)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

export function toHex({ r, g, b }: Rgb): string {
  const part = (channel: number) =>
    Math.round(clamp(channel, 0, 255))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function hexToLch(hex: string): Lch {
  const { r, g, b } = parseHex(hex);
  const rl = srgbToLinear(r / 255);
  const gl = srgbToLinear(g / 255);
  const bl = srgbToLinear(b / 255);
  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) * 100;
  const y = (0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl) * 100;
  const z = (0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) * 100;
  const fx = labF(x / WHITE_POINT.x);
  const fy = labF(y / WHITE_POINT.y);
  const fz = labF(z / WHITE_POINT.z);
  const l = 116 * fy - 16;
  const a = 500 * (fx - fy);
  const bb = 200 * (fy - fz);
  const c = Math.sqrt(a * a + bb * bb);
  let h = (Math.atan2(bb, a) * 180) / Math.PI;
  if (h < 0) {
    h += 360;
  }
  return { l, c, h };
}

function labToLinearRgb(l: number, a: number, b: number): {
  r: number;
  g: number;
  bl: number;
} {
  const fy = (l + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = WHITE_POINT.x * labFInv(fx);
  const y = WHITE_POINT.y * labFInv(fy);
  const z = WHITE_POINT.z * labFInv(fz);
  return {
    r: 3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    g: -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    bl: 0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  };
}

function inGamut(v: number): boolean {
  const eps = 1e-4;
  const lin = v / 100;
  return lin >= -eps && lin <= 1 + eps;
}

/**
 * LCh -> sRGB。超出色域时保留明度与色相，二分压缩彩度直到落入 sRGB 色域。
 */
export function lchToHex(lch: Lch): string {
  const { l, h } = { l: clamp(lch.l, 0, 100), h: lch.h };
  const targetC = Math.max(0, lch.c);

  const at = (chroma: number) => {
    const rad = (h * Math.PI) / 180;
    return labToLinearRgb(l, chroma * Math.cos(rad), chroma * Math.sin(rad));
  };
  const fits = (chroma: number) => {
    const { r, g, bl } = at(chroma);
    return inGamut(r) && inGamut(g) && inGamut(bl);
  };

  let chroma = targetC;
  if (!fits(chroma)) {
    let low = 0;
    let high = targetC;
    for (let i = 0; i < 18; i += 1) {
      const mid = (low + high) / 2;
      if (fits(mid)) {
        low = mid;
      } else {
        high = mid;
      }
    }
    chroma = low;
  }

  const { r, g, bl } = at(chroma);
  return toHex({
    r: linearToSrgb(clamp(r / 100, 0, 1)) * 255,
    g: linearToSrgb(clamp(g / 100, 0, 1)) * 255,
    b: linearToSrgb(clamp(bl / 100, 0, 1)) * 255,
  });
}

// ---------------------------------------------------------------------------
// 颜色辅助
// ---------------------------------------------------------------------------

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHex(hex);
  const rl = srgbToLinear(r / 255);
  const gl = srgbToLinear(g / 255);
  const bl = srgbToLinear(b / 255);
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = parseHex(hex);
  const a = clamp(alpha, 0, 1);
  return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${Number(
    a.toFixed(3),
  )})`;
}

export function mix(hexA: string, hexB: string, amount: number): string {
  const t = clamp(amount, 0, 1);
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  return toHex({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/** 在候选前景色中挑选与背景对比度最高者；若仍不足 AA 则退回纯黑/纯白。 */
export function readableOn(background: string, darkInk: string): string {
  const light = '#FFFFFF';
  const inkContrast = contrastRatio(background, darkInk);
  const lightContrast = contrastRatio(background, light);
  if (Math.max(inkContrast, lightContrast) >= 4.5) {
    return inkContrast >= lightContrast ? darkInk : light;
  }
  return contrastRatio(background, '#000000') >= lightContrast
    ? '#000000'
    : light;
}

// ---------------------------------------------------------------------------
// 种子色 -> 色板
// ---------------------------------------------------------------------------

const TONES = {
  light: {
    surface: 98,
    surfaceBright: 99,
    surfaceContainerLowest: 100,
    surfaceContainerLow: 96,
    surfaceContainer: 94,
    surfaceContainerHigh: 92,
    surfaceContainerHighest: 90,
    onSurface: 10,
    onSurfaceVariant: 34,
    outline: 55,
    outlineVariant: 82,
    inverseSurface: 20,
    onInverseSurface: 96,
  },
  dark: {
    surface: 6,
    surfaceBright: 42,
    surfaceContainerLowest: 4,
    surfaceContainerLow: 10,
    surfaceContainer: 14,
    surfaceContainerHigh: 20,
    surfaceContainerHighest: 26,
    onSurface: 97,
    onSurfaceVariant: 80,
    outline: 64,
    outlineVariant: 30,
    inverseSurface: 90,
    onInverseSurface: 20,
  },
} as const;

const ERROR_HUE = 27;
const SUCCESS_HUE = 148;
const WARNING_HUE = 78;
const TERTIARY_OFFSET = 62;

function wrapHue(h: number): number {
  return ((h % 360) + 360) % 360;
}

function accentToneFor(seed: Lch, dark: boolean, style: ColorStyle): number {
  if (style === 'monochrome') {
    return dark ? 90 : 12;
  }
  if (style === 'soft') {
    return dark ? 80 : 40;
  }
  return dark
    ? clamp(seed.l + 3, 50, 75)
    : clamp(seed.l, 35, 60);
}

function accentChromaFor(seed: Lch, style: ColorStyle): number {
  switch (style) {
    case 'monochrome':
      return 0;
    case 'soft':
      return Math.min(seed.c * 0.6, 56);
    default:
      return Math.min(seed.c, 100);
  }
}

function buildScheme(
  seedColor: string,
  brightness: Brightness,
  style: ColorStyle,
): PrismColorScheme {
  const dark = brightness === 'dark';
  const seed = hexToLch(seedColor);
  const mono = style === 'monochrome';
  const tones = dark ? TONES.dark : TONES.light;

  const accentC = accentChromaFor(seed, style);
  const accentTone = accentToneFor(seed, dark, style);
  const hue = seed.h;

  // 中性色带：tinted 让纸面整体带上种子色相；其余风格保持近中性。
  const tintChroma = !mono && style === 'tinted' ? Math.min(seed.c / 6, 10) : 0;
  const neutralC = mono ? 0 : tintChroma;
  const paperC = mono ? 0 : Math.min(Math.max(tintChroma, dark ? 2.5 : 1.2), 10);
  const containerC = mono
    ? 0
    : Math.min(Math.max(tintChroma, 3.2), 10);

  const neutral = (tone: number, chroma = neutralC) =>
    lchToHex({ l: tone, c: chroma, h: hue });
  const paper = (tone: number) => neutral(tone, paperC);
  const block = (tone: number) => neutral(tone, containerC);

  // 主色
  let primary: string;
  let onPrimary: string;
  if (mono) {
    primary = neutral(accentTone, 0);
    onPrimary = neutral(dark ? 8 : 100, 0);
  } else {
    primary = lchToHex({ l: accentTone, c: accentC, h: hue });
    onPrimary = readableOn(primary, lchToHex({ l: 12, c: 0, h: hue }));
  }
  const containerHue = hue;
  const primaryContainerC = mono
    ? 0
    : Math.min(Math.max(accentC, 22), 48);
  const primaryContainer = lchToHex({
    l: dark ? 30 : 90,
    c: primaryContainerC,
    h: containerHue,
  });
  const onPrimaryContainer = lchToHex({
    l: dark ? 90 : 30,
    c: mono ? 0 : Math.min(primaryContainerC, 24),
    h: containerHue,
  });

  // 次色 / 第三色
  const secondaryC = mono ? 0 : Math.min(accentC * 0.45, 28);
  const secondary = lchToHex({ l: dark ? 80 : 40, c: secondaryC, h: hue });
  const onSecondary = readableOn(secondary, lchToHex({ l: 12, c: 0, h: hue }));
  const secondaryContainer = lchToHex({
    l: dark ? 30 : 90,
    c: mono ? 0 : Math.min(accentC * 0.32, 20),
    h: hue,
  });
  const onSecondaryContainer = lchToHex({
    l: dark ? 90 : 30,
    c: mono ? 0 : Math.min(accentC * 0.3, 18),
    h: hue,
  });

  const tertiaryHue = wrapHue(hue + TERTIARY_OFFSET);
  const tertiaryC = mono ? 0 : Math.min(accentC * 0.75, 48);
  const tertiary = lchToHex({
    l: dark ? 80 : 40,
    c: tertiaryC,
    h: tertiaryHue,
  });
  const onTertiary = readableOn(tertiary, lchToHex({ l: 12, c: 0, h: hue }));
  const tertiaryContainer = lchToHex({
    l: dark ? 30 : 90,
    c: mono ? 0 : Math.min(accentC * 0.5, 34),
    h: tertiaryHue,
  });
  const onTertiaryContainer = lchToHex({
    l: dark ? 90 : 30,
    c: mono ? 0 : Math.min(accentC * 0.4, 26),
    h: tertiaryHue,
  });

  // 状态色（固定色相，不随种子色偏移，保证语义稳定）
  const status = (statusHue: number, chroma: number, toneDark: number, toneLight: number) => {
    const solid = lchToHex({
      l: dark ? toneDark : toneLight,
      c: chroma,
      h: statusHue,
    });
    return {
      solid,
      on: readableOn(solid, lchToHex({ l: 12, c: 0, h: statusHue })),
      container: lchToHex({
        l: dark ? 28 : 92,
        c: Math.min(chroma, 18),
        h: statusHue,
      }),
      onContainer: lchToHex({
        l: dark ? 90 : 28,
        c: Math.min(chroma * 0.6, 20),
        h: statusHue,
      }),
    };
  };
  const error = status(ERROR_HUE, 86, 80, 40);
  const success = status(SUCCESS_HUE, 46, 80, 38);
  const warning = status(WARNING_HUE, 72, 82, 42);

  // 表面层级：亮色页面略低于卡片，暗色页面最低、卡片抬升
  const surface = paper(tones.surface);
  const outlineVariantHex = neutral(tones.outlineVariant, mono ? 0 : 3);

  const glassTint = dark
    ? withAlpha(mix(surface, '#FFFFFF', 0.08), 0.72)
    : withAlpha(mix(surface, '#FFFFFF', 0.55), 0.72);
  const glassStroke = dark
    ? 'rgba(255, 255, 255, 0.14)'
    : 'rgba(255, 255, 255, 0.72)';

  return {
    brightness,
    style,
    seed: toHex(parseHex(seedColor)),

    primary,
    onPrimary,
    primaryContainer,
    onPrimaryContainer,

    secondary,
    onSecondary,
    secondaryContainer,
    onSecondaryContainer,

    tertiary,
    onTertiary,
    tertiaryContainer,
    onTertiaryContainer,

    error: error.solid,
    onError: error.on,
    errorContainer: error.container,
    onErrorContainer: error.onContainer,

    success: success.solid,
    onSuccess: success.on,
    successContainer: success.container,
    onSuccessContainer: success.onContainer,

    warning: warning.solid,
    onWarning: warning.on,
    warningContainer: warning.container,
    onWarningContainer: warning.onContainer,

    surface,
    surfaceBright: paper(tones.surfaceBright),
    surfaceContainerLowest: paper(tones.surfaceContainerLowest),
    surfaceContainerLow: paper(tones.surfaceContainerLow),
    surfaceContainer: block(tones.surfaceContainer),
    surfaceContainerHigh: block(tones.surfaceContainerHigh),
    surfaceContainerHighest: block(tones.surfaceContainerHighest),

    onSurface: neutral(tones.onSurface, mono ? 0 : 1),
    onSurfaceVariant: neutral(tones.onSurfaceVariant, mono ? 0 : 2.5),
    outline: neutral(tones.outline, mono ? 0 : 3),
    outlineVariant: outlineVariantHex,

    inverseSurface: neutral(tones.inverseSurface),
    onInverseSurface: neutral(tones.onInverseSurface, mono ? 0 : 1),
    inversePrimary: lchToHex({
      l: dark ? 40 : 80,
      c: accentC,
      h: hue,
    }),

    scrim: dark ? '#000000' : '#0B1220',
    shadow: '#000000',

    glassTint,
    glassStroke,
  };
}

const cache = new Map<string, PrismColorScheme>();

export function seededColorScheme(options: {
  seedColor: string;
  brightness?: Brightness;
  style?: ColorStyle;
}): PrismColorScheme {
  const seedColor = options.seedColor || '#193450';
  const brightness = options.brightness ?? 'light';
  const style = options.style ?? 'soft';
  // 归一化 seed，避免大小写/缩写导致缓存未命中
  let normalizedSeed: string;
  try {
    normalizedSeed = toHex(parseHex(seedColor));
  } catch {
    normalizedSeed = '#193450';
  }
  const key = `${normalizedSeed}|${brightness}|${style}`;
  const cached = cache.get(key);
  if (cached) {
    return cached;
  }
  const scheme = buildScheme(normalizedSeed, brightness, style);
  cache.set(key, scheme);
  return scheme;
}
