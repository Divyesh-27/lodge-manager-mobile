import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import { Button, Notice, Sheet } from '@/components/ui';
import { Switch } from '@/components/fields';
import { alertPermission, askAlertPermission, getAlertSettings, sendTestAlert, setAlertSettings } from '@/notify/notify';
import type { AlertSettings } from '@/notify/plan';

const ITEMS: { key: keyof AlertSettings; label: string; hint: string }[] = [
  { key: 'arrival', label: 'Guest arriving', hint: 'An hour before a reservation checks in' },
  { key: 'checkout', label: 'Checkout due', hint: 'At the checkout time (Admin) on a guest\'s last day' },
  { key: 'clash', label: 'Checkout first', hint: 'Guest still in after the checkout time (Admin), past their checkout day, or the next guest is due; repeats at 9, 12, 3, 6 and 9 until checked out' },
  { key: 'summary', label: 'Morning summary', hint: "8 AM: today's arrivals and checkouts" },
  { key: 'newBooking', label: 'New booking from another device', hint: 'Shown when the app has been opened recently' },
  { key: 'request', label: 'Booking request filled', hint: 'A guest sent their details and room needs by the Reserve link' },
  { key: 'guestForm', label: 'Guest form filled', hint: 'A guest sent their details by the form link' },
];

/** Menu > Notifications: what this phone shows in its notification panel. */
export function NotificationsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [settings, setSettings] = useState<AlertSettings>(getAlertSettings);
  const [permission, setPermission] = useState<string>('granted');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) void alertPermission().then(setPermission);
  }, [open]);

  const toggle = (key: keyof AlertSettings, on: boolean) => {
    const next = { ...settings, [key]: on };
    setSettings(next);
    void setAlertSettings(next);
  };

  return (
    <Sheet open={open} onClose={onClose} title="Notifications">
      <div className="space-y-4">
        {permission === 'unsupported' && <Notice>Notifications work in the installed Android app.</Notice>}
        {(permission === 'denied' || permission === 'prompt' || permission === 'prompt-with-rationale') && (
          <Notice tone="warn">
            Notifications are off for this app.{' '}
            {permission === 'denied' ? 'Turn them on in Android Settings > Apps > Lodge Manager > Notifications.' : 'Tap below to allow them.'}
          </Notice>
        )}
        {permission !== 'granted' && permission !== 'unsupported' && (
          <Button className="w-full" disabled={busy} onClick={() => void askAlertPermission().then(setPermission)}>
            <BellRing size={18} aria-hidden /> Allow notifications
          </Button>
        )}
        <div className="space-y-3">
          {ITEMS.map((i) => (
            <Switch key={i.key} label={i.label} hint={i.hint} checked={settings[i.key]} onChange={(on) => toggle(i.key, on)} />
          ))}
        </div>
        <Button
          variant="secondary"
          className="w-full"
          disabled={busy || permission !== 'granted'}
          onClick={() => {
            setBusy(true);
            void sendTestAlert().finally(() => setBusy(false));
          }}
        >
          Send a test notification
        </Button>
        <p className="text-xs text-muted-foreground">
          Arrival, checkout and morning alerts are set ahead and show even when the app is closed. On Vivo phones, also allow Lodge Manager to run in the background (Settings &gt; Battery) so they arrive on time.
        </p>
      </div>
    </Sheet>
  );
}
