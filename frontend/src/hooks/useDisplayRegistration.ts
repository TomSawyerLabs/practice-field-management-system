import { useEffect, useRef } from 'react';
import type { CastReceiverRegister } from '../../../src/types';
import { IS_DISPLAY, IS_WIRED } from '../utils/display';
import { sendCastReceiverRegister, useWsConnected } from './useBackend';

/** On a TV, register with the server whenever the socket (re)connects: the
 *  server tracks displays per connection, so a reconnected socket must
 *  re-register. The settings are what the admin page's display list shows. */
export function useDisplayRegistration(display: Omit<CastReceiverRegister, 'type' | 'name' | 'wired'>) {
  const wsUp = useWsConnected();
  const displayRef = useRef(display);
  displayRef.current = display;
  useEffect(() => {
    if (!IS_DISPLAY || !wsUp) return;
    // Small delay so the register lands after the state replay settles
    const timer = setTimeout(() => {
      // The server names the wired one itself
      const name = localStorage.getItem('scoreboard-device-name') || document.title || 'Cast Display';
      sendCastReceiverRegister({ name, ...displayRef.current, ...(IS_WIRED && { wired: true }) });
    }, 1000);
    return () => clearTimeout(timer);
  }, [wsUp]);
}
