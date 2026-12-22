import { useMemo, useState } from 'react';
import { ChevronLeft, History, X, Zap } from 'lucide-react';
import { DateTimeField } from '@/components/DateTimeField';
import { peopleOf, personsText } from '@/data/people';
import { saveDeskIdPhotos } from '@/data/deskIdPhotos';
import { IdPhotoPicker } from '@/components/IdPhotoPicker';
const invoiceSettingsName = () => useData.getState().invoiceSettings.hotel_name ?? '';
import { ChipSelect, NumberField, Stepper, Switch, TextField } from '@/components/fields';
import { Button, Notice } from '@/components/ui';
import { useData } from '@/data/store';
import type { MobileBooking, MobileHistoryRecord } from '@/data/mappers';
import { PaymentQrPanel } from '@/components/PaymentQrPanel';
import { createBooking, snapshotForNewBooking, toLocalInput, updateBooking, type NewBookingInput } from '@/data/writes';
import type { AdvancePayment } from '@/types';
import { toLocalDateTimeString } from '@/utils/dateUtils';
import { useBackHandler } from '@/lib/backStack';
import { formatRupees } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { useRoomHolds } from '@/sync/useHolds';
import type { ExtraCharge } from '@/types';
import { normalizeToDayStr } from '@/utils/availabilityUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { PreviousGuestSheet } from './PreviousGuestSheet';
import type { PreviousGuest } from './previousGuests';
import { RoomPicker } from './RoomPicker';
import { lastCustomRate, maxAdvance, modeOptions } from './rates';
import { getBookingRoomTotal, getRoomRateForMode } from '@/utils/rateModeUtils';
import {
  acToNonAcDiscount,
  allProblems,
  DISCOUNT_REASONS,
  duplicateMobileWarning,
  emptyForm,
  ID_PROOF_TYPES,
  OCCUPATIONS,
  PAY_MODES,
  stepProblems,
  confirmMissingDetails,
  type BookingFormValues,
  type FormStep,
  type Problem,
} from './validate';

export interface BookingPrefill {
  roomNos: string[];
  /** Local YYYY-MM-DD of the stay's first night. */
  date: string;
  isReservation: boolean;
}

const STEPS: { id: FormStep; label: string }[] = [
  { id: 'stay', label: 'Stay' },
  { id: 'guest', label: 'Guest' },
  { id: 'money', label: 'Payment' },
];

/** Today keeps the current time; a later date opens at noon. */
function initialCheckIn(date: string, today: string): string {
  if (date === today) return toLocalInput(new Date());
  return `${date}T12:00`;
}

/** The form's values for an existing booking, so every field can be edited. */
function valuesOf(b: MobileBooking | MobileHistoryRecord): BookingFormValues {
  const extra = b.extras?.[0];
  return {
    isReservation: !('finalAmount' in b) && !!b.isReservation,
    guestName: b.guestName ?? '',
    mobile: b.mobile ?? '',
    address: b.address ?? '',
    persons: b.persons ?? '',
    ...peopleOf(b),
    otherPersons: b.otherPersons ?? '',
    age: b.age ?? '',
    occupation: b.occupation ?? '',
    identityProofType: b.identityProofType ?? '',
    carNo: b.carNo ?? '',
    carModel: b.carModel ?? '',
    coming: b.coming ?? '',
    going: b.going ?? '',
    checkIn: toLocalDateTimeString(b.checkIn) || b.checkIn,
    days: b.days || 1,
    advance: 0,
    advancePayMode: 'Cash',
    advanceNote: '',
    payMode: b.payMode || 'Cash',
    discount: b.discount || 0,
    discountReason: b.discountReason || 'Normal Discount',
    discountNote: b.discountNote ?? '',
    showDiscountOnInvoice: b.showDiscountOnInvoice ?? true,
    extraNote: extra?.desc ?? '',
    extraAmt: extra?.amt ?? 0,
    customerGstin: b.customerGstin ?? '',
  };
}

export function BookingForm({
  prefill,
  editing,
  onClose,
  onSaved,
}: {
  prefill: BookingPrefill;
  /** Set to edit this booking (any state) instead of making a new one. */
  editing?: MobileBooking | MobileHistoryRecord;
  onClose: () => void;
  onSaved: (message: string, booking: MobileBooking) => void;
}) {
  const today = useToday();
  const { bookings: allBookings, invoiceSettings, rooms, rateModes, activeRateModeId, roomModeRates, bookingRateSnapshots, rateRules } = useData();
  /** Everyone else's bookings: the edited booking never clashes with itself. */
  const bookings = useMemo(() => (editing ? allBookings.filter((b) => b.id !== editing.id) : allBookings), [allBookings, editing]);
  const completed = !!editing && 'finalAmount' in editing;
  const editSnap = editing ? bookingRateSnapshots[editing.id] : undefined;
  const modes = modeOptions(rateModes);
  const [rateModeId, setRateModeId] = useState(() =>
    editSnap && modes.some((m) => m.id === editSnap.modeId) ? editSnap.modeId : modes.some((m) => m.id === activeRateModeId) ? activeRateModeId : modes[0].id,
  );
  /** roomNo -> rate typed at the desk, on top of the season rate. An edit starts from the rates the booking locked in. */
  const [rateOverrides, setRateOverrides] = useState<Record<string, number>>(() => ({ ...(editSnap?.rates ?? {}) }));
  /** Edit only: the booking's advances, each amount editable (0 removes it). */
  const [advances, setAdvances] = useState<AdvancePayment[]>(() => (editing?.advancePayments ?? []).map((p) => ({ ...p })));
  const [checkoutAt, setCheckoutAt] = useState(() => (completed ? toLocalDateTimeString((editing as MobileHistoryRecord).checkoutDate) : ''));
  const seasonRateOf = (roomNo: string) => getRoomRateForMode(rooms.find((r) => r.roomNo === roomNo), rateModeId, roomModeRates);
  const rateOf = (roomNo: string) => rateOverrides[roomNo] ?? seasonRateOf(roomNo);

  const [step, setStep] = useState<FormStep>('stay');
  const [values, setValues] = useState<BookingFormValues>(() => (editing ? valuesOf(editing) : emptyForm(initialCheckIn(prefill.date, today), prefill.isReservation)));
  const [roomNos, setRoomNos] = useState<string[]>(editing ? editing.roomNos : prefill.roomNos);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [guestSearchOpen, setGuestSearchOpen] = useState(false);
  const [filledFrom, setFilledFrom] = useState<string | null>(null);

  // A hold on each selected room while the form is open, renewed every 2 min.
  useRoomHolds(roomNos, !completed);

  const set = <K extends keyof BookingFormValues>(key: K, v: BookingFormValues[K]) => setValues((p) => ({ ...p, [key]: v }));
  const [idPhotos, setIdPhotos] = useState<(Blob | null)[]>([null, null]);
  const keepIdPhotos = (b: { id: string; roomNos: string[]; checkIn: string; days: number; identityProofType?: string }) =>
    saveDeskIdPhotos(idPhotos, b, invoiceSettingsName()).catch((e) => console.warn('[id-photo] not saved', e));
  const setPeople = (adults: number, children: number) => setValues((p) => ({ ...p, adults, children, persons: personsText({ adults, children }) }));
  const perNight = roomNos.reduce((s, r) => s + rateOf(r), 0);
  // The prices the booking will lock in, weekend and rate-period nights included.
  const preview = useMemo(
    () => (completed ? null : snapshotForNewBooking(roomNos, rateModeId, rateOverrides, { checkIn: values.checkIn, days: values.days })),
    [completed, roomNos, rateModeId, rateOverrides, values.checkIn, values.days, rooms, rateModes, roomModeRates, rateRules, activeRateModeId],
  );
  const specialNights = preview?.nights ? Object.keys(preview.nights).length : 0;
  const stayRoomTotal = preview && specialNights
    ? getBookingRoomTotal('preview', roomNos, values.checkIn, values.days, { rooms, bookingRateSnapshots: { preview } })
    : perNight * values.days;
  const stayMax = maxAdvance(stayRoomTotal / Math.max(1, values.days), values.days, values.discount);
  const advancesTotal = advances.reduce((sum, p) => sum + (p.amount || 0), 0);
  // A checked-out bill may hold a refund (a negative advance), so no cap there.
  const checkedValues = editing ? { ...values, advance: completed ? 0 : advancesTotal } : values;
  const problems = useMemo(
    () => (completed && step === 'stay' ? stepProblems(step, checkedValues, roomNos, [], stayMax) : stepProblems(step, checkedValues, roomNos, bookings, stayMax)),
    [step, values, roomNos, bookings, stayMax, advancesTotal, completed],
  );
  const errorOf = (field: Problem['field']) => (showErrors ? problems.find((p) => p.field === field)?.message : undefined);

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const goBack = () => {
    if (stepIndex === 0) onClose();
    else {
      setShowErrors(false);
      setStep(STEPS[stepIndex - 1].id);
    }
  };
  useBackHandler(!guestSearchOpen, goBack);

  /** Only the guest's own details; room, dates and money are left as they are. */
  const fillFromGuest = (g: PreviousGuest) => {
    setValues((p) => ({
      ...p,
      guestName: g.guestName,
      mobile: g.mobile,
      address: g.address,
      identityProofType: (ID_PROOF_TYPES as readonly string[]).includes(g.identityProofType) ? g.identityProofType : p.identityProofType,
      carNo: g.carNo.toUpperCase(),
      carModel: g.carModel,
    }));
    setFilledFrom(g.guestName);
    setGuestSearchOpen(false);
  };

  const goNext = () => {
    if (problems.length > 0) return setShowErrors(true);
    setShowErrors(false);
    setStep(STEPS[stepIndex + 1].id);
  };

  const applyAcDiscount = () => {
    if (roomNos.length === 0) {
      setSaveError('Select a room first to apply the AC to Non-AC discount.');
      return;
    }
    const res = acToNonAcDiscount(roomNos, rateOf, invoiceSettings.ac_to_non_ac_discount_rates);
    if (!res.ok) {
      setValues((p) => ({ ...p, discount: 0, discountReason: 'Normal Discount', discountNote: '' }));
      setSaveError(`No AC-to-Non-AC discount is configured for ${formatRupees(res.missingRent)}/day. Enter a discount by hand, or add that rate on the desktop.`);
      return;
    }
    setSaveError(null);
    setValues((p) => ({ ...p, discount: res.discount, discountReason: 'AC to Non AC Conversion', discountNote: 'AC room converted to Non-AC' }));
  };

  const saveEdit = async () => {
    if (!editing) return;
    const all = allProblems(checkedValues, roomNos, completed ? [] : bookings, stayMax);
    if (all.length > 0) {
      setShowErrors(true);
      setStep(all[0].step);
      setSaveError(all[0].message);
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      // The form edits the first charge; any others (added on the PC) are kept, not dropped.
      const extras: ExtraCharge[] = [
        ...(values.extraAmt > 0 ? [{ desc: values.extraNote.trim() || 'Extra charge', amt: values.extraAmt }] : []),
        ...(editing.extras ?? []).slice(1),
      ];
      const overrides = Object.fromEntries(roomNos.filter((r) => r in rateOverrides).map((r) => [r, rateOverrides[r]]));
      await updateBooking(editing.id, {
        ...values,
        roomNos,
        rateModeId,
        rateOverrides: overrides,
        advancePayments: advances,
        extras,
        checkoutAt: completed ? checkoutAt : undefined,
      });
      await keepIdPhotos({ id: editing.id, roomNos, checkIn: values.checkIn, days: values.days, identityProofType: values.identityProofType });
      onSaved(`Saved changes to ${values.guestName.trim()}'s booking.`, editing as MobileBooking);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (editing) return saveEdit();
    const all = allProblems(values, roomNos, bookings, stayMax);
    if (all.length > 0) {
      setShowErrors(true);
      setStep(all[0].step);
      setSaveError(all[0].message);
      return;
    }
    const warning = duplicateMobileWarning(values.mobile, bookings);
    if (warning && !window.confirm(warning)) return;
    // Checking in now: remind about a missing address or ID, but let it go.
    if (!values.isReservation && !confirmMissingDetails(values)) return;

    setSaving(true);
    setSaveError(null);
    try {
      const extras: ExtraCharge[] = values.extraAmt > 0 ? [{ desc: values.extraNote.trim() || 'Extra charge', amt: values.extraAmt }] : [];
      const overrides = Object.fromEntries(roomNos.filter((r) => r in rateOverrides).map((r) => [r, rateOverrides[r]]));
      const input: NewBookingInput = { ...values, roomNos, extras, rateModeId, rateOverrides: overrides };
      const saved = await createBooking(input);
      await keepIdPhotos(saved);
      onSaved(
        `${saved.isReservation ? 'Reservation' : 'Check-in'} saved for ${saved.guestName}, room ${saved.roomNos.join(', ')}. Bill M-${saved.billNo}.`,
        saved,
      );
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const nights = values.days;
  const roomTotal = stayRoomTotal;

  return (
    <div className="pt-safe pb-safe fixed inset-0 z-30 flex flex-col bg-background">
      <header className="border-b">
        <div className="flex min-h-touch items-center justify-between px-2">
          <button type="button" onClick={goBack} aria-label={stepIndex === 0 ? 'Close' : 'Back'} className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
            {stepIndex === 0 ? <X size={22} /> : <ChevronLeft size={24} />}
          </button>
          <h1 className="text-base font-bold">
            {editing ? 'Edit booking' : values.isReservation ? 'New reservation' : 'New check-in'} · {STEPS[stepIndex].label}
          </h1>
          <span className="w-12 text-center text-sm text-muted-foreground">
            {stepIndex + 1}/{STEPS.length}
          </span>
        </div>
        <div className="flex gap-1 px-4 pb-2" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s.id} className={`h-1 flex-1 rounded-full ${i <= stepIndex ? 'bg-accent' : 'bg-secondary'}`} />
          ))}
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {step === 'stay' && (
          <>
            {!editing && (
              <Switch
                label="Reservation"
                hint={values.isReservation ? 'Only name, mobile, dates and room are needed now. The rest can be added at check-in.' : 'The guest is checking in now.'}
                checked={values.isReservation}
                onChange={(v) => set('isReservation', v)}
              />
            )}
            <DateTimeField label="Check-in" value={values.checkIn} onChange={(v) => set('checkIn', v)} error={errorOf('checkIn')} />
            {completed && <DateTimeField label="Check-out" value={checkoutAt} onChange={setCheckoutAt} />}
            <Stepper label="Nights" value={values.days} onChange={(v) => set('days', v)} />
            <div className="text-sm text-muted-foreground">
              {formatDayLabel(normalizeToDayStr(values.checkIn))} · {nights} night{nights === 1 ? '' : 's'}
            </div>
            <div>
              <div className="mb-2 text-sm font-semibold">Rooms</div>
              <RoomPicker
                checkIn={values.checkIn}
                days={values.days}
                selected={roomNos}
                onToggle={(roomNo) => setRoomNos((p) => (p.includes(roomNo) ? p.filter((r) => r !== roomNo) : [...p, roomNo]))}
                excludeId={editing?.id}
              />
              {errorOf('roomNos') && <div className="mt-2 text-sm text-destructive">{errorOf('roomNos')}</div>}
            </div>
            {roomNos.length > 0 && (
              <div className="space-y-3 rounded-xl border bg-card p-3">
                <ChipSelect
                  label="Rate"
                  value={modes.find((m) => m.id === rateModeId)?.name ?? ''}
                  options={modes.map((m) => m.name)}
                  onChange={(name) => {
                    const m = modes.find((x) => x.name === name);
                    if (m) {
                      setRateModeId(m.id);
                      setRateOverrides({});
                    }
                  }}
                />
                {roomNos.map((roomNo) => {
                  const season = seasonRateOf(roomNo);
                  const last = lastCustomRate(roomNo, bookingRateSnapshots);
                  const typed = rateOverrides[roomNo];
                  return (
                    <div key={roomNo} className="space-y-2">
                      <NumberField
                        label={`Room ${roomNo} · per night`}
                        prefix="₹"
                        value={rateOf(roomNo)}
                        onChange={(v) => setRateOverrides((p) => ({ ...p, [roomNo]: v }))}
                        hint={typed !== undefined && typed !== season ? `Custom · season rate ${formatRupees(season)}` : undefined}
                      />
                      <div className="flex flex-wrap gap-2">
                        {last !== null && last !== rateOf(roomNo) && (
                          <button
                            type="button"
                            onClick={() => setRateOverrides((p) => ({ ...p, [roomNo]: last }))}
                            className="press-scale min-h-touch rounded-full border border-accent/40 bg-accent/5 px-4 text-sm font-semibold text-accent"
                          >
                            Last custom {formatRupees(last)}
                          </button>
                        )}
                        {typed !== undefined && typed !== season && (
                          <button
                            type="button"
                            onClick={() =>
                              setRateOverrides((p) => {
                                const next = { ...p };
                                delete next[roomNo];
                                return next;
                              })
                            }
                            className="press-scale min-h-touch rounded-full border px-4 text-sm text-muted-foreground"
                          >
                            Back to {formatRupees(season)}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {step === 'guest' && (
          <>
            <button
              type="button"
              onClick={() => setGuestSearchOpen(true)}
              className="flex min-h-touch w-full items-center gap-3 rounded-xl border border-accent/40 bg-accent/5 px-4 py-2 text-left active:bg-accent/10"
            >
              <History size={20} className="shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold text-accent">Previous guest</span>
                <span className="block truncate text-sm text-muted-foreground">{filledFrom ? `Filled from ${filledFrom}'s last stay` : 'Search by name or mobile to fill the details'}</span>
              </span>
            </button>
            <TextField label="Guest name" value={values.guestName} onChange={(v) => set('guestName', v)} error={errorOf('guestName')} autoCapitalize="words" />
            <TextField label="Mobile" value={values.mobile} onChange={(v) => set('mobile', v)} type="tel" inputMode="tel" error={errorOf('mobile')} />
            <TextField label="Address" value={values.address} onChange={(v) => set('address', v)} multiline error={errorOf('address')} />
            <div className="grid grid-cols-2 gap-3">
              <Stepper label="Adults" value={values.adults} min={1} onChange={(v) => setPeople(v, values.children)} />
              <Stepper label="Children" value={values.children} min={0} onChange={(v) => setPeople(values.adults, v)} />
            </div>
            <TextField label="Age" hint="optional" value={values.age} onChange={(v) => set('age', v.replace(/\D/g, ''))} inputMode="numeric" />
            <TextField label="Other persons" hint="optional" value={values.otherPersons} onChange={(v) => set('otherPersons', v)} />
            <ChipSelect label="Occupation" value={values.occupation} options={OCCUPATIONS} onChange={(v) => set('occupation', v)} allowEmpty />
            <ChipSelect label="ID proof type" value={values.identityProofType} options={ID_PROOF_TYPES} onChange={(v) => set('identityProofType', v)} allowEmpty />
            <IdPhotoPicker value={idPhotos} onChange={setIdPhotos} />
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Coming from" hint="optional" value={values.coming} onChange={(v) => set('coming', v)} />
              <TextField label="Going to" hint="optional" value={values.going} onChange={(v) => set('going', v)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField label="Car no." hint="optional" value={values.carNo} onChange={(v) => set('carNo', v.toUpperCase())} />
              <TextField label="Car model" hint="optional" value={values.carModel} onChange={(v) => set('carModel', v)} />
            </div>
          </>
        )}

        {step === 'money' && (
          <>
            <div className="rounded-xl border bg-card p-4">
              <div className="flex justify-between text-sm">
                <span className="text-muted-foreground">
                  {specialNights > 0
                    ? `${roomNos.join(', ')} · ${nights} night${nights === 1 ? '' : 's'}, ${specialNights} at weekend/period prices`
                    : `${roomNos.join(', ')} · ${formatRupees(perNight)} × ${nights}`}
                </span>
                <span className="font-bold">{formatRupees(roomTotal)}</span>
              </div>
              {values.discount > 0 && (
                <div className="mt-1 flex justify-between text-sm text-destructive">
                  <span>Discount</span>
                  <span>− {formatRupees(values.discount)}</span>
                </div>
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                {completed ? 'Saving recalculates this bill, GST included.' : 'GST and the final bill are worked out at checkout.'}
              </p>
            </div>

            {editing ? (
              <div className="space-y-3 rounded-xl border bg-card p-3">
                <div className="text-sm font-semibold">Advances paid</div>
                {advances.length === 0 && <p className="text-sm text-muted-foreground">No advance on this booking. Add one with Add Advance.</p>}
                {advances.map((p, i) => (
                  <div key={p.receiptId ?? i} className="grid grid-cols-2 gap-2">
                    <NumberField
                      label={p.amount < 0 ? 'Refund' : `Advance ${i + 1}`}
                      prefix="₹"
                      value={Math.abs(p.amount)}
                      onChange={(v) => setAdvances((list) => list.map((x, j) => (j === i ? { ...x, amount: x.amount < 0 ? -v : v } : x)))}
                      hint={`${toLocalDateTimeString(p.date).slice(0, 10).split('-').reverse().join('-')} · 0 removes it`}
                    />
                    <ChipSelect label="Mode" value={p.payMode} options={PAY_MODES} onChange={(v) => v && setAdvances((list) => list.map((x, j) => (j === i ? { ...x, payMode: v } : x)))} />
                  </div>
                ))}
                {!completed && advancesTotal > stayMax && <div className="text-sm text-destructive">Advances total {formatRupees(advancesTotal)}; the most for this stay is {formatRupees(stayMax)}.</div>}
              </div>
            ) : (
            <NumberField
              label="Advance paid"
              prefix="₹"
              value={values.advance}
              onChange={(v) => set('advance', v)}
              error={errorOf('advance') ?? (values.advance > stayMax ? `Max ${formatRupees(stayMax)} for this stay.` : undefined)}
              hint={`up to ${formatRupees(stayMax)}`}
            />
            )}
            {!editing && values.advance > 0 && (
              <>
                <ChipSelect label="Advance mode" value={values.advancePayMode} options={PAY_MODES} onChange={(v) => v && set('advancePayMode', v)} />
                <TextField label="Advance note" hint="transaction id, optional" value={values.advanceNote} onChange={(v) => set('advanceNote', v)} />
              </>
            )}
            {!completed && <PaymentQrPanel startOpen={values.advance > 0 && values.advancePayMode !== 'Cash'} />}

            <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
              <NumberField label="Discount" prefix="₹" value={values.discount} onChange={(v) => set('discount', v)} error={errorOf('discount')} />
              <Button variant="outline" onClick={applyAcDiscount} className="w-full text-sm">
                <Zap size={16} aria-hidden /> Convert AC to Non-AC
              </Button>
              {values.discount > 0 && (
                <>
                  <ChipSelect label="Discount reason" value={values.discountReason} options={DISCOUNT_REASONS} onChange={(v) => v && set('discountReason', v)} />
                  <TextField label="Discount note" hint="optional" value={values.discountNote} onChange={(v) => set('discountNote', v)} />
                  <Switch label="Show the discount on the bill" checked={values.showDiscountOnInvoice} onChange={(v) => set('showDiscountOnInvoice', v)} />
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <TextField label="Extra charge" hint="optional" value={values.extraNote} onChange={(v) => set('extraNote', v)} error={errorOf('extraNote')} />
              <NumberField label="Amount" prefix="₹" value={values.extraAmt} onChange={(v) => set('extraAmt', v)} />
            </div>
            <TextField label="Guest GSTIN" hint="optional" value={values.customerGstin} onChange={(v) => set('customerGstin', v.toUpperCase())} maxLength={15} />
          </>
        )}

        {saveError && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {saveError}
          </div>
        )}
        {showErrors && problems.length > 0 && !saveError && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
            {problems[0].message}
          </div>
        )}
      </div>

      {/* Primary action in the lower half, within thumb reach. */}
      <div className="border-t bg-card p-4">
        {step === 'money' ? (
          <Button className="min-h-[56px] w-full text-base" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : editing ? 'Save changes' : values.isReservation ? 'Save reservation' : 'Save check-in'}
          </Button>
        ) : (
          <Button className="min-h-[56px] w-full text-base" onClick={goNext}>
            Next: {STEPS[stepIndex + 1].label}
          </Button>
        )}
      </div>

      <PreviousGuestSheet open={guestSearchOpen} onPick={fillFromGuest} onClose={() => setGuestSearchOpen(false)} />
    </div>
  );
}
