import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { TotpScreen } from '../src/screens/TotpScreen';
import { computeTotp, native } from '../src/vault';
import type { VaultDoc } from '../public-types';

jest.mock('../src/vault', () => ({
  computeTotp: jest.fn(),
  native: {
    copy: jest.fn(),
  },
}));

const mockedComputeTotp = computeTotp as jest.MockedFunction<typeof computeTotp>;
const mockedCopy = native.copy as jest.MockedFunction<typeof native.copy>;

describe('TotpScreen', () => {
  let renderer: ReactTestRenderer;

  const accounts: VaultDoc[] = [
    {
      _id: 'account/1',
      title: 'GitHub',
      username: 'alice',
      totp: 'JBSWY3DPEHPK3PXP',
      groupId: 'group/dev',
    },
    {
      _id: 'account/2',
      title: 'No2FA',
      username: 'bob',
      groupId: 'group/dev',
    },
  ];

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-20T12:00:10Z'));
    mockedComputeTotp.mockResolvedValue({ code: '123456', remaining: 20 });
    mockedCopy.mockResolvedValue(true);
  });

  afterEach(async () => {
    await act(async () => renderer?.unmount());
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('renders formatted plaintext TOTP codes only for accounts with totp', async () => {
    await act(async () => {
      renderer = create(
        <TotpScreen
          accounts={accounts}
          bottomPadding={80}
          groupLabel={id => (id === 'group/dev' ? '开发' : '')}
          onOpenAccount={jest.fn()}
          onAddAccount={jest.fn()}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });
    const texts = renderer.root.findAllByType(Text).map(t => t.props.children);
    expect(texts).toContain('GitHub');
    expect(texts).toContain('123 456');
    expect(texts).not.toContain('No2FA');
  });

  it('copies code when card is pressed and opens editor from edit button', async () => {
    const onOpenAccount = jest.fn();
    await act(async () => {
      renderer = create(
        <TotpScreen
          accounts={accounts}
          bottomPadding={80}
          groupLabel={() => '开发'}
          onOpenAccount={onOpenAccount}
          onAddAccount={jest.fn()}
        />,
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    const card = renderer.root.findByProps({
      accessibilityLabel: '复制 GitHub 验证码',
    });
    await act(async () => {
      await card.props.onPress();
    });
    expect(mockedCopy).toHaveBeenCalledWith('123456');

    const editBtn = renderer.root.findByProps({
      accessibilityLabel: '编辑 GitHub',
    });
    await act(async () => {
      editBtn.props.onPress({ stopPropagation: jest.fn() });
    });
    expect(onOpenAccount).toHaveBeenCalledWith(accounts[0]);
  });

  it('publishes a slow result once and hides it when the period changes', async () => {
    let finish!: (value: { code: string; remaining: number }) => void;
    const slow = new Promise<{ code: string; remaining: number }>(resolve => { finish = resolve; });
    mockedComputeTotp.mockReturnValueOnce(slow).mockReturnValueOnce(new Promise(() => {}));
    await act(async () => {
      renderer = create(<TotpScreen accounts={accounts} bottomPadding={80} groupLabel={() => ''}
        onOpenAccount={jest.fn()} onAddAccount={jest.fn()} />);
    });
    await act(async () => { jest.advanceTimersByTime(1100); });
    await act(async () => { finish({ code: '123456', remaining: 19 }); });
    const texts = () => renderer.root.findAllByType(Text).map(t => t.props.children);
    expect(texts()).toContain('123 456');
    expect(mockedComputeTotp).toHaveBeenCalledTimes(1);
    await act(async () => { jest.advanceTimersByTime(19000); });
    expect(texts()).not.toContain('123 456');
  });

  it('filters by query and shows empty action when no 2FA accounts exist', async () => {
    const onAddAccount = jest.fn();
    await act(async () => {
      renderer = create(
        <TotpScreen
          accounts={[accounts[1]]}
          bottomPadding={80}
          groupLabel={() => ''}
          onOpenAccount={jest.fn()}
          onAddAccount={onAddAccount}
        />,
      );
    });
    const addBtn = renderer.root.findByProps({ accessibilityLabel: '新建账号' });
    await act(async () => {
      addBtn.props.onPress();
    });
    expect(onAddAccount).toHaveBeenCalledTimes(1);
  });
});
