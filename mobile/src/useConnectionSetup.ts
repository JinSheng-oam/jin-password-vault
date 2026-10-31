import {useCallback, useRef, useState} from 'react';

/** Preserve an explicit reconnect flow while Android's camera is in the foreground. */
export function useConnectionSetup() {
  const [setup, setSetupState] = useState(false);
  const explicitSetup = useRef(false);
  const setSetup = useCallback((value: boolean) => {
    explicitSetup.current = value;
    setSetupState(value);
  }, []);
  const restoreSetup = useCallback((hasLocal: boolean, resumed: boolean) => {
    if (explicitSetup.current) return false;
    setSetupState(!hasLocal && !resumed);
    return true;
  }, []);
  return {setup, setSetup, restoreSetup};
}
