import { useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { TimerState } from '../types';

export const socket: Socket = io({
  autoConnect: true,
  reconnection: true,
  reconnectionDelay: 1000,
});

export function useSocketStatus(): boolean {
  const [connected, setConnected] = useState<boolean>(socket.connected);

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    setConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  return connected;
}

/**
 * Smoothly counts down locally from server-authoritative remainingSeconds
 * using relative elapsed time from when the payload was received (immune to device clock skew).
 */
export function useLiveTimer(timerState: TimerState | null): number {
  const [displaySeconds, setDisplaySeconds] = useState<number>(
    timerState?.remainingSeconds ?? 9000
  );
  const syncRef = useRef<{ baseSeconds: number; receivedAtMs: number }>({
    baseSeconds: timerState?.remainingSeconds ?? 9000,
    receivedAtMs: Date.now(),
  });

  useEffect(() => {
    if (!timerState) return;
    syncRef.current = {
      baseSeconds: timerState.remainingSeconds,
      receivedAtMs: Date.now(),
    };
    setDisplaySeconds(timerState.remainingSeconds);

    if (!timerState.isRunning) return;

    const interval = setInterval(() => {
      const elapsed = Math.floor(
        (Date.now() - syncRef.current.receivedAtMs) / 1000
      );
      const next = syncRef.current.baseSeconds - elapsed;
      setDisplaySeconds(next);
    }, 250);

    return () => clearInterval(interval);
  }, [
    timerState?.remainingSeconds,
    timerState?.isRunning,
    timerState?.updatedAt,
  ]);

  return displaySeconds;
}

export function formatTimerClock(totalSeconds: number): string {
  const truncated = Math.trunc(totalSeconds);
  const isOvertime = truncated < 0;
  const absSeconds = Math.abs(truncated);
  const hours = Math.floor(absSeconds / 3600);
  const mins = Math.floor((absSeconds % 3600) / 60);
  const secs = absSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  const formatted =
    hours > 0
      ? `${pad(hours)}:${pad(mins)}:${pad(secs)}`
      : `${pad(mins)}:${pad(secs)}`;
  return isOvertime ? `+${formatted}` : formatted;
}
