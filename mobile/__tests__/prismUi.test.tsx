import React from 'react';
import { TextInput } from 'react-native';
import { act, create, ReactTestRenderer } from 'react-test-renderer';
import {
  PrismBanner,
  PrismButton,
  PrismChip,
  PrismDialog,
  PrismGroupedList,
  PrismListRow,
  PrismSearchField,
  PrismSegmentedControl,
  PrismShowcase,
  PrismSheet,
  PrismSwitch,
  PrismTextField,
  PrismThemeProvider,
  PrismAppTheme,
  resolvePrismStyle,
  contrastRatio,
  hexToLch,
  parseHex,
  seededColorScheme,
  usePrismTheme,
  type ColorStyle,
  type PrismColorScheme,
} from '../src/prism';

const STYLES: ColorStyle[] = ['vivid', 'tinted', 'soft', 'monochrome'];
const BRIGHTNESSES = ['light', 'dark'] as const;
const HEX = /^#[0-9A-F]{6}$/;

describe('Prism color engine', () => {
  const colorRoles: Array<keyof PrismColorScheme> = [
    'primary',
    'onPrimary',
    'primaryContainer',
    'onPrimaryContainer',
    'secondary',
    'onSecondary',
    'secondaryContainer',
    'onSecondaryContainer',
    'tertiary',
    'onTertiary',
    'tertiaryContainer',
    'onTertiaryContainer',
    'error',
    'onError',
    'errorContainer',
    'onErrorContainer',
    'success',
    'onSuccess',
    'successContainer',
    'onSuccessContainer',
    'warning',
    'onWarning',
    'warningContainer',
    'onWarningContainer',
    'surface',
    'surfaceBright',
    'surfaceContainerLowest',
    'surfaceContainerLow',
    'surfaceContainer',
    'surfaceContainerHigh',
    'surfaceContainerHighest',
    'onSurface',
    'onSurfaceVariant',
    'outline',
    'outlineVariant',
    'inverseSurface',
    'onInverseSurface',
    'inversePrimary',
    'scrim',
    'shadow',
  ];

  it.each(
    STYLES.flatMap(style =>
      BRIGHTNESSES.map(brightness => ({ style, brightness })),
    ),
  )('generates a complete valid scheme for $style/$brightness', ({ style, brightness }) => {
    const scheme = seededColorScheme({
      seedColor: '#2563EB',
      style,
      brightness,
    });
    for (const role of colorRoles) {
      expect(scheme[role]).toMatch(HEX);
    }
    expect(scheme.glassTint).toMatch(/^rgba\(/);
    expect(scheme.glassStroke).toMatch(/^rgba\(/);
    expect(scheme.brightness).toBe(brightness);
    expect(scheme.style).toBe(style);
  });

  it.each(STYLES)('keeps text and control contrast readable in %s', style => {
    for (const brightness of BRIGHTNESSES) {
      const scheme = seededColorScheme({
        seedColor: '#2563EB',
        style,
        brightness,
      });
      expect(contrastRatio(scheme.onSurface, scheme.surface)).toBeGreaterThanOrEqual(7);
      expect(
        contrastRatio(scheme.onSurfaceVariant, scheme.surface),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.onPrimary, scheme.primary)).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(scheme.onPrimaryContainer, scheme.primaryContainer),
      ).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.onError, scheme.error)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.onSuccess, scheme.success)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(scheme.onWarning, scheme.warning)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('makes dark surfaces darker than light surfaces', () => {
    const light = seededColorScheme({
      seedColor: '#0F9D7A',
      style: 'vivid',
      brightness: 'light',
    });
    const dark = seededColorScheme({
      seedColor: '#0F9D7A',
      style: 'vivid',
      brightness: 'dark',
    });
    expect(hexToLch(dark.surface).l).toBeLessThan(20);
    expect(hexToLch(light.surface).l).toBeGreaterThan(90);
    expect(hexToLch(dark.surfaceContainer).l).toBeGreaterThan(
      hexToLch(dark.surface).l,
    );
  });

  it('strips hue for the monochrome style', () => {
    const scheme = seededColorScheme({
      seedColor: '#DB2777',
      style: 'monochrome',
      brightness: 'light',
    });
    const rgb = parseHex(scheme.primary);
    expect(rgb.r).toBe(rgb.g);
    expect(rgb.g).toBe(rgb.b);
    const surface = parseHex(scheme.surfaceContainer);
    expect(surface.r).toBe(surface.g);
    expect(surface.g).toBe(surface.b);
  });

  it('tints surfaces in the tinted style and mutes accents in soft', () => {
    const soft = seededColorScheme({
      seedColor: '#D97706',
      style: 'soft',
      brightness: 'light',
    });
    const tinted = seededColorScheme({
      seedColor: '#D97706',
      style: 'tinted',
      brightness: 'light',
    });
    const vivid = seededColorScheme({
      seedColor: '#D97706',
      style: 'vivid',
      brightness: 'light',
    });
    expect(hexToLch(tinted.surface).c).toBeGreaterThan(
      hexToLch(soft.surface).c,
    );
    expect(hexToLch(vivid.primary).c).toBeGreaterThan(
      hexToLch(soft.primary).c,
    );
  });

  it('caches schemes by seed, brightness and style', () => {
    const a = seededColorScheme({
      seedColor: '#2563eb',
      style: 'tinted',
      brightness: 'dark',
    });
    const b = seededColorScheme({
      seedColor: '#2563EB',
      style: 'tinted',
      brightness: 'dark',
    });
    expect(a).toBe(b);
    const c = seededColorScheme({
      seedColor: '#2563EB',
      style: 'vivid',
      brightness: 'dark',
    });
    expect(a).not.toBe(c);
  });

  it('falls back to the default seed for invalid input', () => {
    const scheme = seededColorScheme({ seedColor: 'not-a-color' });
    expect(scheme.primary).toMatch(HEX);
    expect(scheme.seed).toBe('#193450');
  });
});

describe('Prism theme provider', () => {
  it('exposes seeded tokens and overrides', async () => {
    let captured: ReturnType<typeof usePrismTheme> | undefined;
    function Probe() {
      captured = usePrismTheme();
      return null;
    }
    let r: ReactTestRenderer | undefined;
    await act(async () => {
      r = create(
        <PrismThemeProvider
          seedColor="#7C3AED"
          style="vivid"
          brightness="dark"
          reduceMotion
        >
          <Probe />
        </PrismThemeProvider>,
      );
    });
    expect(captured?.dark).toBe(true);
    expect(captured?.style).toBe('vivid');
    expect(captured?.scheme.seed).toBe('#7C3AED');
    expect(captured?.motion.reduceMotion).toBe(true);
    expect(captured?.motion.normal).toBe(0);
    await act(async () => r?.unmount());
  });

  it('defaults to the soft light theme', async () => {
    let captured: ReturnType<typeof usePrismTheme> | undefined;
    function Probe() {
      captured = usePrismTheme();
      return null;
    }
    let r: ReactTestRenderer | undefined;
    await act(async () => {
      r = create(<Probe />);
    });
    expect(captured?.style).toBe('soft');
    expect(captured?.dark).toBe(false);
    expect(captured?.scheme.seed).toBe('#193450');
    await act(async () => r?.unmount());
  });

  it('bridges the app theme preferences to prism styles', async () => {
    expect(
      resolvePrismStyle({ visualTheme: 'liquid-glass', dynamicColor: false }),
    ).toBe('tinted');
    expect(
      resolvePrismStyle({
        visualTheme: 'material-expressive',
        dynamicColor: false,
      }),
    ).toBe('soft');
    expect(
      resolvePrismStyle({
        visualTheme: 'material-expressive',
        dynamicColor: true,
      }),
    ).toBe('vivid');

    let captured: ReturnType<typeof usePrismTheme> | undefined;
    function Probe() {
      captured = usePrismTheme();
      return null;
    }
    let r: ReactTestRenderer | undefined;
    await act(async () => {
      r = create(
        <PrismAppTheme>
          <Probe />
        </PrismAppTheme>,
      );
    });
    expect(captured?.style).toBe('vivid');
    expect(captured?.dark).toBe(false);
    expect(captured?.scheme.seed).toBe('#193450');
    await act(async () => r?.unmount());
  });
});

describe('Prism components', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(async () => {
    if (renderer) {
      await act(async () => renderer?.unmount());
      renderer = undefined;
    }
  });

  it('renders buttons and forwards presses only when enabled', async () => {
    const onPress = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismButton title="保存" onPress={onPress} variant="filled" />,
      );
    });
    const button = renderer!.root.findByProps({ accessibilityLabel: '保存' });
    await act(async () => button.props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer!.update(<PrismButton title="保存" disabled onPress={onPress} />);
    });
    const disabled = renderer!.root.findByProps({ accessibilityLabel: '保存' });
    expect(disabled.props.accessibilityState).toEqual({
      disabled: true,
      busy: false,
    });
    expect(disabled.props.disabled).toBe(true);
  });

  it('toggles the switch through state', async () => {
    function Harness() {
      const [on, setOn] = React.useState(false);
      return (
        <PrismSwitch accessibilityLabel="自动锁定" value={on} onChanged={setOn} />
      );
    }
    await act(async () => {
      renderer = create(<Harness />);
    });
    const switchNode = () => renderer!.root.findByProps({ accessibilityRole: 'switch' });
    expect(switchNode().props.accessibilityState.checked).toBe(false);
    await act(async () => switchNode().props.onPress());
    expect(switchNode().props.accessibilityState.checked).toBe(true);
    await act(async () => switchNode().props.onPress());
    expect(switchNode().props.accessibilityState.checked).toBe(false);
  });

  it('emits segment changes only for unselected enabled options', async () => {
    const onChange = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismSegmentedControl
          options={[
            { label: '鲜明', value: 'vivid' },
            { label: '柔和', value: 'soft' },
            { label: '禁用', value: 'off', disabled: true },
          ]}
          value="vivid"
          onChange={onChange}
        />,
      );
    });
    await act(async () =>
      renderer!.root.findByProps({ accessibilityLabel: '鲜明' }).props.onPress(),
    );
    expect(onChange).not.toHaveBeenCalled();
    await act(async () =>
      renderer!.root.findByProps({ accessibilityLabel: '柔和' }).props.onPress(),
    );
    expect(onChange).toHaveBeenCalledWith('soft');
    expect(
      renderer!.root.findByProps({ accessibilityLabel: '禁用' }).props.disabled,
    ).toBe(true);
  });

  it('renders rows, separators and press handlers in grouped lists', async () => {
    const onPress = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismGroupedList header="账户" footer="说明">
          <PrismListRow title="同步管理" onPress={onPress} chevron />
          <PrismListRow title="清除缓存" destructive />
          <PrismListRow title="关于" />
        </PrismGroupedList>,
      );
    });
    const texts = renderer!.root
      .findAllByType(require('react-native').Text)
      .map(node => node.props.children);
    expect(texts).toContain('账户');
    expect(texts).toContain('说明');
    await act(async () =>
      renderer!.root.findByProps({ accessibilityLabel: '同步管理' }).props.onPress(),
    );
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('supports text fields, focus state and search clearing', async () => {
    const onChangeText = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismTextField
          label="主密码"
          placeholder="请输入"
          value=""
          onChangeText={onChangeText}
          error="长度不足"
        />,
      );
    });
    const input = renderer!.root.findByType(TextInput);
    await act(async () => input.props.onChangeText('secret'));
    expect(onChangeText).toHaveBeenCalledWith('secret');
    await act(async () => input.props.onFocus({}));
    const texts = renderer!.root
      .findAllByType(require('react-native').Text)
      .map(node => node.props.children);
    expect(texts).toContain('主密码');
    expect(texts).toContain('长度不足');

    const onClear = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismSearchField value="邮箱" onChangeText={onChangeText} onClear={onClear} />,
      );
    });
    await act(async () =>
      renderer!.root
        .findByProps({ accessibilityLabel: '清空搜索' })
        .props.onPress(),
    );
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('renders chips and banners with actions', async () => {
    const onChip = jest.fn();
    const onAction = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismThemeProvider>
          <PrismChip label="收藏" selected onPress={onChip} />
          <PrismBanner
            tone="warning"
            title="注意"
            message="凭据即将过期"
            action={{ label: '查看', onPress: onAction }}
          />
        </PrismThemeProvider>,
      );
    });
    const chip = renderer!.root.findByProps({ accessibilityLabel: '收藏' });
    expect(chip.props.accessibilityState.selected).toBe(true);
    await act(async () => chip.props.onPress());
    expect(onChip).toHaveBeenCalledTimes(1);
    const banner = renderer!.root.findByProps({ accessibilityRole: 'alert' });
    expect(banner).toBeDefined();
    await act(async () =>
      renderer!.root.findByProps({ accessibilityLabel: '查看' }).props.onPress(),
    );
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('wires dialog and sheet actions', async () => {
    const onRequestClose = jest.fn();
    const onConfirm = jest.fn();
    await act(async () => {
      renderer = create(
        <PrismThemeProvider>
          <PrismDialog
            visible
            title="清除缓存？"
            message="需要重新同步"
            onRequestClose={onRequestClose}
            actions={[
              { label: '确认', onPress: onConfirm, testID: 'confirm' },
            ]}
          />
        </PrismThemeProvider>,
      );
    });
    expect(
      renderer!.root
        .findAllByType(require('react-native').Text)
        .map(node => node.props.children),
    ).toEqual(expect.arrayContaining(['清除缓存？', '需要重新同步']));
    await act(async () =>
      renderer!.root.findByProps({ accessibilityLabel: '确认' }).props.onPress(),
    );
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await act(async () => {
      renderer = create(
        <PrismThemeProvider>
          <PrismSheet visible title="同步管理" onRequestClose={onRequestClose}>
            <PrismListRow title="上次同步" />
          </PrismSheet>
        </PrismThemeProvider>,
      );
    });
    await act(async () =>
      renderer!.root
        .findByProps({ accessibilityLabel: '关闭面板按钮' })
        .props.onPress(),
    );
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('renders the full showcase screen', async () => {
    await act(async () => {
      renderer = create(<PrismShowcase />);
    });
    const texts = renderer!.root
      .findAllByType(require('react-native').Text)
      .map(node => node.props.children);
    expect(texts).toContain('Prism UI');
    expect(texts).toContain('保存');
    expect(texts).toContain('分组列表');
  });
});
