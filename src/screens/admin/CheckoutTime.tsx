import { useEffect, useState } from 'react';
import { Switch } from '@/components/fields';
import { Notice, Section } from '@/components/ui';
import { TimeField } from '@/components/DateTimeField';
import { getLocalDb } from '@/db';
import { useData } from '@/data/store';
import { setCheckoutPolicy } from '@/sync/cloud';
import { checkoutTimeLabel } from '@/utils/availabilityUtils';

/**
 * Admin → Checkout time (14 Dec 2026). After this time on a guest's last day,
 * a room whose guest is still in shows under "Checkout first" on the
 * Dashboard and the phones are notified. Shared with every device.
 */
export function CheckoutTime() {
  const policy = useData((s) => s.checkoutPolicy);
  const [enabled, setEnabled] = useState(policy.enabled);
  const [time, setTime] = useState(policy.time);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Another device changed it: show the new value.
  useEffect(() => {
    setEnabled(policy.enabled);
    setTime(policy.time);
  }, [policy.enabled, policy.time]);

  const save = async (nextEnabled: boolean, nextTime: string) => {
    const old = { enabled, time };
    setEnabled(nextEnabled);
    setTime(nextTime);
    setBusy(true);
    setMsg(null);
    try {
      await setCheckoutPolicy(nextEnabled, nextTime, (await getLocalDb()).deviceId);
      setMsg({ ok: true, text: nextEnabled ? `Saved. Checkout time is ${checkoutTimeLabel(nextTime)} on every device.` : 'Saved. The checkout time is off on every device.' });
    } catch (e) {
      setEnabled(old.enabled);
      setTime(old.time);
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Notice>
        After this time on a guest's last day, if they are still in, the room shows under <b>Checkout first</b> on the Dashboard (and stays counted as occupied) and this
        phone is notified. Guests past their checkout day are always listed.
      </Notice>
      <Section title="Checkout time">
        <div className="space-y-4 p-3">
          <Switch
            label="Use a checkout time"
            checked={enabled}
            onChange={(v) => void save(v, time)}
            hint={enabled ? `On: ${checkoutTimeLabel(time)}` : 'Off: only guests past their checkout day, or with the next guest arriving, are listed.'}
          />
          {enabled && <TimeField label="Checkout time" value={time} onChange={(v) => void save(true, v)} hint="Same for every room" />}
          {busy && <p className="text-sm text-muted-foreground">Saving…</p>}
          {msg && <p className={`text-sm ${msg.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{msg.text}</p>}
        </div>
      </Section>
    </div>
  );
}
