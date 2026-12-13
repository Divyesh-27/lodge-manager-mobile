import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardList, LogIn, Send, X } from 'lucide-react';
import type { MobileBooking } from '@/data/mappers';
import { useData } from '@/data/store';
import { applyGuestForm } from '@/data/writes';
import {
  formAnswers,
  formIsLive,
  formLink,
  formMessage,
  formStatusText,
  formsForBooking,
  newFormToken,
  type GuestFormRow,
} from '@/data/guestForm';
import * as cloud from '@/sync/cloud';
import { getLocalDb } from '@/db';
import { whatsAppNumber } from '@/print/whatsapp';
import { sendTextOnWhatsApp, shareText } from '@/print/deliver';
import { confirmMissingDetails } from '@/screens/booking/validate';
import { Button } from './ui';
import { useBackHandler } from '@/lib/backStack';

/**
 * Guest self-registration on a booking: send the form link on WhatsApp,
 * follow it live, then check the guest's answers and apply them (and check
 * the guest in). Needs the internet; the booking itself stays offline-first.
 */
export function GuestFormPanel({
  booking,
  canCheckIn,
  onCheckedIn,
}: {
  booking: MobileBooking;
  /** A reservation whose check-in day has come. */
  canCheckIn: boolean;
  onCheckedIn: () => void;
}) {
  const hotelName = useData((s) => s.invoiceSettings.hotel_name ?? '');
  const [forms, setForms] = useState<GuestFormRow[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const [usage, setUsage] = useState<cloud.GuestFormUsage | null>(null);

  const load = useCallback(async () => {
    try {
      setForms(await cloud.fetchGuestForms([booking.id]));
      setUsage(await cloud.guestFormUsage());
    } catch {
      /* offline: the panel still offers to send */
    }
  }, [booking.id]);

  useEffect(() => {
    void load();
    const stop = cloud.watchGuestForms((row) => {
      if (row.booking_id === booking.id) setForms((cur) => [row, ...cur.filter((f) => f.id !== row.id)]);
    });
    const t = setInterval(() => setTick((n) => n + 1), 5000);
    return () => {
      stop();
      clearInterval(t);
    };
  }, [booking.id, load]);

  const { filled, link: form } = formsForBooking(forms, booking.id);
  const upsert = (row: GuestFormRow) => setForms((cur) => [row, ...cur.filter((f) => f.id !== row.id)]);

  // Short-lived links to the guest's ID photos, while the cloud still has them
  // (the lodge PC keeps them and removes the cloud copy after checkout).
  const photoKey = filled && !filled.photos_archived_at ? filled.photo_paths.join('|') : '';
  useEffect(() => {
    if (!photoKey) return setPhotos([]);
    let gone = false;
    cloud.guestIdPhotoLinks(photoKey.split('|')).then((urls) => !gone && setPhotos(urls), () => !gone && setPhotos([]));
    return () => {
      gone = true;
    };
  }, [photoKey]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      const { deviceId } = await getLocalDb();
      // Only one working link per booking.
      if (form && formIsLive(form)) await cloud.setGuestFormStatus(form.id, 'revoked', deviceId);
      const token = newFormToken();
      const created = await cloud.createGuestForm({
        token,
        booking_id: booking.id,
        hotel_name: hotelName || 'Hotel Mauli Guest House',
        room_nos: booking.roomNos,
        check_in: booking.checkIn,
        days: booking.days || 1,
        prefill: { guest_name: booking.guestName ?? '', mobile: booking.mobile ?? '' },
        device: deviceId,
      });
      upsert(created);
      setUsage((u) => (u ? { ...u, used: u.used + 1 } : u));
      const text = formMessage(booking.guestName ?? '', hotelName, formLink(token));
      const phone = whatsAppNumber(booking.mobile);
      if (phone) await sendTextOnWhatsApp(phone, text);
      else await shareText(text);
    });

  const cancelLink = () =>
    form &&
    run(async () => {
      const { deviceId } = await getLocalDb();
      await cloud.setGuestFormStatus(form.id, 'revoked', deviceId);
      upsert({ ...form, status: 'revoked' });
    });

  const apply = (checkIn: boolean) =>
    filled?.data &&
    run(async () => {
      const data = filled.data!;
      if (checkIn) {
        const merged = { ...booking, address: data.address || booking.address, identityProofType: data.identity_proof_type || booking.identityProofType };
        if (!window.confirm(`Check in ${data.guest_name || booking.guestName} now?`)) return;
        if (!confirmMissingDetails(merged)) return;
      }
      await applyGuestForm(booking.id, filled.id, data, checkIn);
      const { deviceId } = await getLocalDb();
      await cloud.setGuestFormStatus(filled.id, 'applied', deviceId).catch(() => undefined);
      upsert({ ...filled, status: 'applied', applied_at: new Date().toISOString() });
      if (checkIn) onCheckedIn();
    });

  const answers = formAnswers(filled?.data ?? null);
  const live = !!form && formIsLive(form);
  const submitted = filled?.status === 'submitted';
  const [showAnswers, setShowAnswers] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const closeZoom = useCallback(() => setZoom(null), []);
  // Android back closes the photo first, not the booking.
  useBackHandler(zoom !== null, closeZoom);

  return (
    <div className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <ClipboardList size={18} className="text-accent" aria-hidden /> Guest form
        {(filled ?? form) && <span className="ml-auto text-xs font-normal text-muted-foreground">{(() => {
              const shown = live && form ? form : (filled ?? form)!;
              if (shown.source === 'desk') return 'ID photo taken at the desk';
              if (shown.source === 'request') return 'From the reserve link';
              return formStatusText(shown);
            })()}</span>}
      </div>

      {filled && (submitted || showAnswers) && (
        <div className="screen-in overflow-hidden rounded-lg border">
          {answers.map((a) => (
            <div key={a.key} className="flex gap-3 border-t px-3 py-2 text-sm first:border-t-0">
              <span className="w-28 shrink-0 text-muted-foreground">{a.label}</span>
              <span className="min-w-0 flex-1 break-words font-medium">{a.value}</span>
            </div>
          ))}
        </div>
      )}
      {filled && !submitted && (
        <button type="button" className="text-sm font-semibold text-accent" onClick={() => setShowAnswers((v) => !v)}>
          {showAnswers ? 'Hide the guest\'s answers' : 'Show the guest\'s answers'}
        </button>
      )}

      {filled && filled.photo_paths.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {filled.photos_archived_at ? (
            <p className="col-span-2 text-sm text-muted-foreground">ID photo saved on the lodge PC.</p>
          ) : (
            <>
              {photos.length === 0 && <p className="col-span-2 text-sm text-muted-foreground">Loading ID photo…</p>}
              {photos.map((u, i) => (
                <button key={u} type="button" onClick={() => setZoom(u)} className="block overflow-hidden rounded-lg border">
                  <img src={u} alt={i === 0 ? 'ID front' : 'ID back'} className="aspect-[4/3] w-full object-cover" />
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {submitted && (
        <div className="space-y-2">
          {booking.isReservation && (
            <Button className="min-h-[52px] w-full" disabled={busy || !canCheckIn} onClick={() => void apply(true)}>
              <LogIn size={18} aria-hidden /> Apply details & check in
            </Button>
          )}
          <Button variant={booking.isReservation ? 'secondary' : 'primary'} className="w-full" disabled={busy} onClick={() => void apply(false)}>
            Apply details only
          </Button>
        </div>
      )}

      {!submitted && (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <Button variant="secondary" disabled={busy || (!!usage && usage.limit > 0 && usage.used >= usage.limit)} onClick={() => void send()}>
            <Send size={16} aria-hidden /> {busy ? 'Sending…' : filled ? 'Send the form again' : form ? 'Send a new link' : 'Send form to guest'}
          </Button>
          {live && (
            <Button variant="outline" disabled={busy} onClick={() => void cancelLink()} aria-label="Cancel the link">
              <X size={16} aria-hidden />
            </Button>
          )}
        </div>
      )}
      {usage && usage.limit > 0 && !submitted && (
        <p className={`text-xs ${usage.used >= usage.limit ? 'text-destructive' : 'text-muted-foreground'}`}>
          {usage.used >= usage.limit
            ? `All ${usage.limit} guest forms for this month are used. They open again on the 1st.`
            : `${usage.used} of ${usage.limit} guest forms used this month.`}
        </p>
      )}
      {!form && !submitted && (
        <p className="text-xs text-muted-foreground">The guest fills in their details and ID photo on their own phone. Works for 5 minutes after opening, 30 once they start typing.</p>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {zoom &&
        createPortal(
        <button
          type="button"
          aria-label="Close the photo"
          onClick={() => setZoom(null)}
          className="screen-in fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-3"
        >
          <img src={zoom} alt="Guest ID" className="max-h-full max-w-full rounded-lg object-contain" />
        </button>,
          document.body,
        )}
    </div>
  );
}
