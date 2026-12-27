import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import { ConflictCard } from '../src/screens/ConflictCard';
import { vault } from '../src/vault';
import type { Conflict, VaultDoc } from '../public-types';

jest.mock('../src/vault', () => ({
  vault: {
    decrypt: jest.fn(),
    resolve: jest.fn(),
  },
  native: {},
}));

const mockedDecrypt = vault.decrypt as jest.MockedFunction<typeof vault.decrypt>;
const mockedResolve = vault.resolve as jest.MockedFunction<typeof vault.resolve>;

function collectTexts(renderer: ReactTestRenderer): string {
  return renderer.root
    .findAllByType(Text)
    .map(node =>
      Array.isArray(node.props.children)
        ? node.props.children.join('')
        : String(node.props.children ?? ''),
    )
    .join('\n');
}

describe('ConflictCard', () => {
  let renderer: ReactTestRenderer;

  beforeEach(() => {
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockedResolve.mockResolvedValue(undefined);
  });

  afterEach(async () => {
    await act(async () => renderer?.unmount());
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('shows entry title and differing fields immediately while masking secrets by default', async () => {
    const conflict: Conflict = {
      id: 'account/abc',
      entries: [
        {
          clock: { deviceA: 2 },
          doc: { _id: 'account/abc', updateAt: 1735300000000 } as VaultDoc,
        },
        {
          clock: { deviceB: 3 },
          doc: { _id: 'account/abc', updateAt: 1735303600000 } as VaultDoc,
        },
      ],
    };

    mockedDecrypt
      .mockResolvedValueOnce({
        _id: 'account/abc',
        title: '明御运维审计',
        username: 'wangrong',
        password: 'old-password',
        totp: 'JBSWY3DPEHPK3PXP',
        remark: '旧备注',
        updateAt: 1735300000000,
      })
      .mockResolvedValueOnce({
        _id: 'account/abc',
        title: '明御运维审计',
        username: 'wangrong',
        password: 'new-password-123',
        totp: 'JBSWY3DPEHPK3PXP',
        remark: '新备注',
        updateAt: 1735303600000,
      });

    await act(async () => {
      renderer = create(
        <ConflictCard conflict={conflict} report={async fn => fn()} />,
      );
    });

    const initialText = collectTexts(renderer);
    expect(initialText).toContain('明御运维审计');
    expect(initialText).toContain('修改冲突');
    expect(initialText).toContain('较新');
    expect(initialText).toContain('旧备注');
    expect(initialText).toContain('新备注');
    expect(initialText).toContain('TOTP 密钥相同');
    expect(initialText).not.toContain('new-password-123');
    expect(initialText).toContain('••••••••');

    const toggle = renderer.root.findByProps({
      accessibilityLabel: '显示敏感内容',
    });
    await act(async () => {
      toggle.props.onPress();
    });
    expect(collectTexts(renderer)).toContain('new-password-123');

    const keepBothBtn = renderer.root.findByProps({
      accessibilityLabel: '同时保留两个版本',
    });
    expect(keepBothBtn).toBeDefined();
    await act(async () => {
      keepBothBtn.props.onPress();
    });
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const alertArgs = (Alert.alert as jest.Mock).mock.calls[0];
    expect(alertArgs[1]).toContain('保留版本 2');
    expect(alertArgs[1]).toContain('版本 1');
    await act(async () => {
      await alertArgs[2][1].onPress();
    });
    expect(mockedResolve).toHaveBeenCalledWith(conflict, 1, 0);
  });

  it('handles metadata-only conflicts and delete conflicts clearly', async () => {
    const deleteConflict: Conflict = {
      id: 'account/del',
      entries: [
        {
          clock: { deviceA: 1 },
          doc: { _id: 'account/del', updateAt: 1735300000000 } as VaultDoc,
        },
        {
          clock: { deviceB: 2 },
          doc: null,
        },
      ],
    };

    mockedDecrypt.mockResolvedValueOnce({
      _id: 'account/del',
      title: '测试条目',
      username: 'user',
      updateAt: 1735300000000,
    });

    await act(async () => {
      renderer = create(
        <ConflictCard conflict={deleteConflict} report={async fn => fn()} />,
      );
    });

    const text = collectTexts(renderer);
    expect(text).toContain('测试条目');
    expect(text).toContain('删除冲突');
    expect(text).toContain('已删除');
    expect(text).toContain('删除 (V2)');
    expect(text).toContain('保留版本 1');
    expect(text).not.toContain('同时保留两个版本');
  });
});
