import {useEffect, useRef} from 'react';

/** One automatic attempt per foreground locked session; cancellation stays on password entry. */
export function useAutoBiometricUnlock({
  eligible,
  active,
  unlocked,
  working,
  unlock,
}: {
  eligible: boolean;
  active: boolean;
  unlocked: boolean;
  working: boolean;
  unlock: () => Promise<void>;
}) {
  const attempted = useRef(false);
  const inFlight = useRef(false);
  useEffect(() => {
    if (!active || unlocked) {
      attempted.current = false;
      return;
    }
    if (!eligible || working || attempted.current || inFlight.current) {
      return;
    }
    attempted.current = true;
    inFlight.current = true;
    unlock().catch(() => {}).finally(() => {
      inFlight.current = false;
    });
  }, [eligible, active, unlocked, working, unlock]);
}
