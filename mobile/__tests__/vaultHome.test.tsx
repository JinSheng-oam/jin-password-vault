import { act, create, ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { VaultHome } from '../src/VaultHome';
import type { VaultDoc } from '../public-types';

describe('VaultHome Component', () => {
  let renderer: ReactTestRenderer;

  const mockAccounts: VaultDoc[] = [
    {
      _id: 'account/1',
      title: 'GitHub',
      username: 'alice',
      templateType: 'login',
      groupId: 'group/dev',
    },
    {
      _id: 'account/2',
      title: '招商银行信用卡',
      number: '6225888812345678',
      templateType: 'card',
      groupId: 'group/finance',
    },
    {
      _id: 'account/3',
      title: '助记词备忘',
      remark: 'secret seed phrase',
      templateType: 'note',
      groupId: 'group/dev',
    },
  ];

  const defaultProps = {
    accounts: mockAccounts,
    summaries: mockAccounts,
    groups: [{ _id: 'group/dev', name: '开发' }],
    query: '',
    selectedGroup: '',
    favoritesOnly: false,
    syncText: '已同步 12:00',
    syncWarning: false,
    syncing: false,
    busyFavorite: '',
    onQueryChange: jest.fn(),
    onGroupChange: jest.fn(),
    onFavoritesChange: jest.fn(),
    onOpenAccount: jest.fn(),
    onToggleFavorite: jest.fn(),
    onAddAccount: jest.fn(),
    onLock: jest.fn(),
    onSyncDetails: jest.fn(),
    onRefresh: jest.fn(),
    groupLabel: (g: VaultDoc) => g.name || '',
    onCopyUsername: jest.fn(),
    onCopyPassword: jest.fn(),
    onCopyTotp: jest.fn(),
    onOpenHealthCheck: jest.fn(),
  };

  afterEach(async () => {
    await act(async () => renderer?.unmount());
  });

  it('renders all accounts and handles card formatting', async () => {
    await act(async () => {
      renderer = create(<VaultHome {...defaultProps} />);
    });
    const root = renderer.root;
    // Should render card formatted with spaces
    const texts = root.findAllByType(Text).map(t => t.props.children);
    const cardText = texts.find(t => typeof t === 'string' && t.includes('6225 8888 1234 5678'));
    expect(cardText).toBeDefined();

    // Should render note subtitle
    const noteText = texts.find(t => t === '安全便签');
    expect(noteText).toBeDefined();
  });

  it('triggers onOpenHealthCheck when shield button is pressed', async () => {
    await act(async () => {
      renderer = create(<VaultHome {...defaultProps} />);
    });
    const healthButton = renderer.root.findByProps({
      accessibilityLabel: '密码安全与健康检查',
    });
    expect(healthButton).toBeDefined();
    await act(async () => {
      healthButton.props.onPress();
    });
    expect(defaultProps.onOpenHealthCheck).toHaveBeenCalledTimes(1);
  });

  it('triggers onCopyPassword when primary copy password button is pressed', async () => {
    await act(async () => {
      renderer = create(<VaultHome {...defaultProps} />);
    });
    const copyPasswordButton = renderer.root.findByProps({
      accessibilityLabel: '复制账号 GitHub 密码',
    });
    expect(copyPasswordButton).toBeDefined();
    await act(async () => {
      copyPasswordButton.props.onPress();
    });
    expect(defaultProps.onCopyPassword).toHaveBeenCalledWith(mockAccounts[0]);
  });

  it('triggers onCopyUsername when copy username action in more menu is pressed', async () => {
    await act(async () => {
      renderer = create(<VaultHome {...defaultProps} />);
    });
    const moreButton = renderer.root.findByProps({
      accessibilityLabel: '账号 GitHub 更多操作',
    });
    expect(moreButton).toBeDefined();
    await act(async () => {
      moreButton.props.onPress();
    });
    const copyUserButtons = renderer.root.findAllByProps({
      accessibilityLabel: '复制账号 GitHub 用户名',
    });
    expect(copyUserButtons.length).toBeGreaterThan(0);
    await act(async () => {
      copyUserButtons[0].props.onPress();
    });
    expect(defaultProps.onCopyUsername).toHaveBeenCalledWith(mockAccounts[0]);
  });

  it('renders tag filter chips and triggers onTagChange when pressed', async () => {
    const taggedAccounts: VaultDoc[] = [
      { ...mockAccounts[0], tags: ['工作', '常用'] },
      mockAccounts[1],
    ];
    const onTagChange = jest.fn();
    await act(async () => {
      renderer = create(
        <VaultHome
          {...defaultProps}
          accounts={taggedAccounts}
          summaries={taggedAccounts}
          onTagChange={onTagChange}
        />,
      );
    });
    const tagChip = renderer.root
      .findAllByProps({ accessibilityLabel: '筛选#工作' })
      .find(node => node.props.accessibilityRole === 'button')!;
    expect(tagChip).toBeDefined();
    await act(async () => {
      tagChip.props.onPress();
    });
    expect(onTagChange).toHaveBeenCalledWith('工作');
  });
});
