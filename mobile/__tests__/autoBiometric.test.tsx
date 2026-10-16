import React from 'react';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import {useAutoBiometricUnlock} from '../src/useAutoBiometricUnlock';

type Options = Parameters<typeof useAutoBiometricUnlock>[0];
function Harness(props: Options) {
  useAutoBiometricUnlock(props);
  return null;
}
let renderer: ReactTestRenderer;
let options: Options;
async function render(change: Partial<Options> = {}) {
  options = {...options, ...change};
  await act(async () => {
    if (renderer) {
      renderer.update(<Harness {...options} />);
    } else {
      renderer = create(<Harness {...options} />);
    }
  });
}
beforeEach(() => {
  options = {eligible: false, active: true, unlocked: false, working: false, unlock: jest.fn(async () => {})};
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined as unknown as ReactTestRenderer;
});

test('waits for restored local vault and enabled biometrics before automatically prompting', async () => {
  await render();
  expect(options.unlock).not.toHaveBeenCalled();
  await render({eligible: true});
  expect(options.unlock).toHaveBeenCalledTimes(1);
  await render();
  expect(options.unlock).toHaveBeenCalledTimes(1);
});

test('cancel or failure stays on password entry until next foreground session', async () => {
  const unlock = jest.fn(async () => {throw new Error('cancelled');});
  await render({eligible: true, unlock});
  await render({working: true});
  await render({working: false});
  await render({eligible: false});
  await render({eligible: true});
  expect(unlock).toHaveBeenCalledTimes(1);
  await render({active: false});
  await render({active: true});
  expect(unlock).toHaveBeenCalledTimes(2);
});

test('prompts again after a successful unlock followed by manual or idle locking', async () => {
  await render({eligible: true, unlocked: true});
  expect(options.unlock).not.toHaveBeenCalled();
  await render({unlocked: false});
  expect(options.unlock).toHaveBeenCalledTimes(1);
  await render({unlocked: true});
  await render({unlocked: false});
  expect(options.unlock).toHaveBeenCalledTimes(2);
});

test('never prompts in background, during connection setup or another unlock', async () => {
  await render({eligible: true, active: false});
  await render({active: true, working: true});
  await render({eligible: false, working: false});
  expect(options.unlock).not.toHaveBeenCalled();
  await render({eligible: true});
  expect(options.unlock).toHaveBeenCalledTimes(1);
});
