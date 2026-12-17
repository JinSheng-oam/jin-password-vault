import React from 'react';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import {Alert, AppState, DeviceEventEmitter, NativeModules, Platform, Vibration} from 'react-native';
import {Main} from '../src/Main';
import {native, vault} from '../src/vault';

jest.mock('react-native-safe-area-context', () => {
  const {View} = require('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

test('a scan delivered after listener recreation opens the pairing screen', async () => {
  let renderer!: ReactTestRenderer;
  await act(async () => {renderer = create(<Main />);});
  (native.takePendingPairingScan as jest.Mock).mockResolvedValueOnce('utpm-pair:fixture');
  await act(async () => {DeviceEventEmitter.emit('VaultPairingScanReady');});
  expect(renderer.root.findByProps({accessibilityLabel: '配对主密码'})).toBeTruthy();
  expect(renderer.root.findAllByProps({accessibilityLabel: '扫描电脑配对码'})).toHaveLength(0);
  await act(async () => {renderer.unmount();});
});
jest.mock('../src/vault', () => {
  const view = {unlocked: false, docs: [], conflicts: [], pending: 0, lastSuccess: 0, syncing: false, error: '', warning: '', revision: 0};
  return {
    native: {
      readLocal: jest.fn(async () => 'encrypted-local'),
      getConnection: jest.fn(async () => null),
      biometricStatus: jest.fn(async () => '{"available":false,"enabled":false}'),
      getScreenshotAllowed: jest.fn(async () => false),
      setScreenshotAllowed: jest.fn(async (allowed: boolean) => allowed),
      scanPairing: jest.fn(),
      takePendingPairingScan: jest.fn(async () => null),
      lock: jest.fn(async () => true),
    },
    vault: {
      view: () => view,
      subscribe: () => () => {},
      resumeConnection: jest.fn(async () => false),
      lock: jest.fn(async () => {}),
      nativeLocked: jest.fn(),
      schedule: jest.fn(),
    },
    core: {},
  };
});

test('a scan result opens password entry after the camera returns to an existing local vault', async () => {
  let appStateListener!: (state: string) => void;
  let resolveScan!: (value: string) => void;
  const scan = new Promise<string>(resolve => {resolveScan = resolve;});
  (native.scanPairing as jest.Mock).mockReturnValue(scan);
  const stateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener as (state: string) => void;
    return {remove: jest.fn()};
  });
  const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.find(item => item.text === '继续')?.onPress?.();
  });
  let renderer!: ReactTestRenderer;
  await act(async () => {renderer = create(<Main />);});
  await act(async () => {renderer.root.findByProps({accessibilityLabel: '重新连接 WebDAV'}).props.onPress();});
  await act(async () => {renderer.root.findByProps({accessibilityLabel: '扫描电脑配对码'}).props.onPress();});
  await act(async () => {appStateListener('background');});
  await act(async () => {appStateListener('active');});
  await act(async () => {resolveScan('utpm-pair:fixture'); await scan;});
  expect(renderer.root.findByProps({accessibilityLabel: '配对主密码'})).toBeTruthy();
  expect(renderer.root.findAllByProps({accessibilityLabel: '扫描电脑配对码'})).toHaveLength(0);
  await act(async () => {renderer.unmount();});
  stateSpy.mockRestore();
  alertSpy.mockRestore();
});

test('scan recovery does not depend on local connection restoration succeeding', async () => {
  const stateSpy = jest.spyOn(AppState, 'addEventListener').mockReturnValue({remove: jest.fn()});
  (native.takePendingPairingScan as jest.Mock).mockResolvedValueOnce('utpm-pair:fixture');
  (native.readLocal as jest.Mock).mockRejectedValueOnce(new Error('storage unavailable'));
  let renderer!: ReactTestRenderer;
  await act(async () => {renderer = create(<Main />);});
  expect(renderer.root.findByProps({accessibilityLabel: '配对主密码'})).toBeTruthy();
  await act(async () => {renderer.unmount();});
  stateSpy.mockRestore();
});

test('screenshot setting shows the saved value and updates on native success', async () => {
  const stateSpy = jest.spyOn(AppState, 'addEventListener').mockReturnValue({remove: jest.fn()});
  vault.view().unlocked = true;
  let renderer!: ReactTestRenderer;
  await act(async () => {renderer = create(<Main />);});
  await act(async () => {renderer.root.findByProps({accessibilityLabel: '设置'}).props.onPress();});
  const findScreenshotSwitch = () =>
    renderer.root
      .findAllByProps({ accessibilityLabel: '允许截屏' })
      .find(node => node.props.accessibilityRole === 'switch')!;
  expect(findScreenshotSwitch().props.accessibilityState.checked).toBe(false);
  await act(async () => {findScreenshotSwitch().props.onPress();});
  expect(native.setScreenshotAllowed).toHaveBeenCalledWith(true);
  expect(findScreenshotSwitch().props.accessibilityState.checked).toBe(true);
  await act(async () => {renderer.unmount();});
  vault.view().unlocked = false;
  stateSpy.mockRestore();
});

test('group and settings tabs navigate with system haptics, without using the vibration API', async () => {
  const stateSpy = jest.spyOn(AppState, 'addEventListener').mockReturnValue({remove: jest.fn()});
  const vibration = jest.spyOn(Vibration, 'vibrate');
  const previousModule = NativeModules.VaultNative;
  const previousPlatform = Platform.OS;
  Object.defineProperty(Platform, 'OS', {value: 'android', configurable: true});
  const performHaptic = jest.fn();
  NativeModules.VaultNative = {performHaptic};
  const view = vault.view();
  view.unlocked = true;
  view.docs = [{_id: 'group/fixture', name: '测试分组', parentId: ''}];
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => {renderer = create(<Main />);});
    await act(async () => {renderer.root.findByProps({accessibilityLabel: '分组'}).props.onPress();});
    expect(renderer.root.findByProps({accessibilityLabel: '查看分组 测试分组'})).toBeTruthy();
    await act(async () => {renderer.root.findByProps({accessibilityLabel: '设置'}).props.onPress();});
    expect(renderer.root.findByProps({accessibilityLabel: '允许截屏'})).toBeTruthy();
    expect(performHaptic).toHaveBeenCalledTimes(2);
    expect(vibration).not.toHaveBeenCalled();
  } finally {
    await act(async () => {renderer?.unmount();});
    view.unlocked = false;
    view.docs = [];
    NativeModules.VaultNative = previousModule;
    Object.defineProperty(Platform, 'OS', {value: previousPlatform, configurable: true});
    vibration.mockRestore();
    stateSpy.mockRestore();
  }
});
