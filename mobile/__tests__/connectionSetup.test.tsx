import React from 'react';
import {act, create, ReactTestRenderer} from 'react-test-renderer';
import {useConnectionSetup} from '../src/useConnectionSetup';

test('camera foreground restore preserves an explicit reconnect flow', async () => {
  let state!: ReturnType<typeof useConnectionSetup>;
  let renderer!: ReactTestRenderer;
  function Harness() {state = useConnectionSetup(); return null;}
  await act(async () => {renderer = create(<Harness />);});
  await act(async () => {state.restoreSetup(true, false);});
  expect(state.setup).toBe(false);
  await act(async () => {state.setSetup(true);});
  await act(async () => {expect(state.restoreSetup(true, false)).toBe(false);});
  await act(async () => {expect(state.restoreSetup(true, true)).toBe(false);});
  expect(state.setup).toBe(true);
  await act(async () => {state.setSetup(false); state.restoreSetup(true, true);});
  expect(state.setup).toBe(false);
  await act(async () => {renderer.unmount();});
});
