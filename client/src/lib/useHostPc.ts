import { useEffect, useState } from 'react';
import { api } from './api';

let cachedIsHostPc: boolean | null = null;
let pendingCheck: Promise<boolean> | null = null;

function guessIsLocalHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]'
  );
}

function fetchHostPcStatus(): Promise<boolean> {
  if (cachedIsHostPc !== null) {
    return Promise.resolve(cachedIsHostPc);
  }
  if (!pendingCheck) {
    pendingCheck = api
      .getNetworkInfo()
      .then((info) => {
        const result = Boolean(info.isHostPc);
        cachedIsHostPc = result;
        return result;
      })
      .catch(() => {
        const fallback = guessIsLocalHost();
        cachedIsHostPc = fallback;
        return fallback;
      });
  }
  return pendingCheck;
}

export function useIsHostPc(): { isHostPc: boolean; resolved: boolean } {
  const [state, setState] = useState<{ isHostPc: boolean; resolved: boolean }>(
    () => ({
      isHostPc: cachedIsHostPc ?? guessIsLocalHost(),
      resolved: cachedIsHostPc !== null,
    })
  );

  useEffect(() => {
    let active = true;
    fetchHostPcStatus().then((result) => {
      if (active) {
        setState({ isHostPc: result, resolved: true });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return state;
}
