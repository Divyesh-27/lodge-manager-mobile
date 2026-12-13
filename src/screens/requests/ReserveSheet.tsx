import { useState } from 'react';
import { Send } from 'lucide-react';
import { Button, Notice, Sheet } from '@/components/ui';
import { TextField } from '@/components/fields';
import { useData } from '@/data/store';
import { newFormToken } from '@/data/guestForm';
import { requestLink, requestMessage } from '@/data/bookingRequest';
import { getLocalDb } from '@/db';
import * as cloud from '@/sync/cloud';
import { whatsAppNumber } from '@/print/whatsapp';
import { sendTextOnWhatsApp, shareText } from '@/print/deliver';

/**
 * "+" > Reserve booking: the desk types the guest's mobile (and name if
 * known); the guest gets a WhatsApp link to fill their details and room
 * ID photo. Needs the internet.
 */
export function ReserveSheet({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent?: () => void }) {
  const hotelName = useData((s) => s.invoiceSettings.hotel_name ?? '');
  const [mobile, setMobile] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const digits = mobile.replace(/\D/g, '');
  const valid = digits.length >= 10;

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const { deviceId } = await getLocalDb();
      const token = newFormToken();
      await cloud.createBookingRequest({
        token,
        mobile: mobile.trim(),
        hotel_name: hotelName || 'Hotel Mauli Guest House',
        prefill: { guest_name: name.trim(), mobile: mobile.trim() },
        device: deviceId,
      });
      const text = requestMessage(name, hotelName, requestLink(token));
      const phone = whatsAppNumber(mobile);
      if (phone) await sendTextOnWhatsApp(phone, text);
      else await shareText(text);
      setMobile('');
      setName('');
      onSent?.();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={() => !busy && onClose()} title="Reserve booking">
      <div className="space-y-3">
        <Notice>The guest gets a WhatsApp link to fill their details (adults, children, ID photo). You then set the dates, room, total and advance in Booking requests, and send the payment request.</Notice>
        <TextField label="Guest's mobile" inputMode="tel" value={mobile} onChange={setMobile} error={mobile && !valid ? 'Enter a 10-digit mobile number.' : undefined} />
        <TextField label="Name" hint="optional" value={name} onChange={setName} />
        {error && <div className="text-sm text-destructive">{error}</div>}
        <Button className="min-h-[56px] w-full" disabled={busy || !valid} onClick={() => void send()}>
          <Send size={18} aria-hidden /> {busy ? 'Sending…' : 'Send request link on WhatsApp'}
        </Button>
      </div>
    </Sheet>
  );
}
