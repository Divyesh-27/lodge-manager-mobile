import { useEffect, useRef } from 'react';
import { useData } from '@/data/store';
import * as cloud from './cloud';
import { HOLD_RENEW_MS } from './holds';

/**
 * Holds the rooms the open booking form has selected: takes a hold on each,
 * renews every 2 minutes while the form is open, and releases on save or
 * cancel. Offline the calls simply fail; the save-time overlap check and the
 * sender's re-check are what actually prevent a double-booking.
 */
export function useRoomHolds(roomNos: string[], active: boolean): void {
  const deviceId = useData((s) => s.deviceId);
  const held = useRef<Set<string>>(new Set());
  const key = roomNos.join(',');

  useEffect(() => {
    if (!active || !deviceId || !cloud.cloudAvailable) return;
    const wanted = new Set(key ? key.split(',') : []);

    for (const roomNo of wanted) if (!held.current.has(roomNo)) void cloud.putHold(roomNo, deviceId);
    for (const roomNo of held.current) if (!wanted.has(roomNo)) void cloud.releaseHold(roomNo, deviceId);
    held.current = wanted;

    const renew = setInterval(() => {
      for (const roomNo of held.current) void cloud.putHold(roomNo, deviceId);
    }, HOLD_RENEW_MS);
    return () => clearInterval(renew);
  }, [key, active, deviceId]);

  // Release whatever is still held when the form closes or the app unmounts.
  useEffect(() => {
    if (!active) return;
    return () => {
      if (!deviceId || !cloud.cloudAvailable) return;
      for (const roomNo of held.current) void cloud.releaseHold(roomNo, deviceId);
      held.current = new Set();
    };
  }, [active, deviceId]);
}
