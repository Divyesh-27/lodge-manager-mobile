import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { Camera, Check, ChevronLeft, ChevronRight, Clock, ImagePlus, MessageCircle, Pencil, Plus, ReceiptText, Store, X } from 'lucide-react';
import { DateField } from '@/components/DateTimeField';
import { NumberField, TextField } from '@/components/fields';
import { ScreenHeader } from '@/components/Placeholder';
import { Button, Empty, Notice, Sheet } from '@/components/ui';
import { deleteLocalPhoto, filesToJpegs, keepPhoto, loadPhoto, retryPhotoUploads, takeBillPhoto, usePurchasePhoto, waitingUploads } from '@/data/purchasePhotos';
import { addVendor, deletePurchase, deleteVendor, payPurchase, savePurchase } from '@/data/purchaseWrites';
import { useData } from '@/data/store';
import { useBackHandler } from '@/lib/backStack';
import { formatRupees, monthTitle } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { pdfToWhatsApp, purchaseJob } from '@/print/deliver';
import {
  billsOfVendor,
  checkPurchase,
  dueSummary,
  MAX_BILL_PHOTOS,
  monthOf,
  nextPhotoName,
  payChoiceOf,
  purchasesInMonth,
  purchaseTotal,
  shiftMonth,
  shopNames,
  type InventoryPurchase,
  type PayChoice,
  type PurchaseMode,
} from '@/utils/purchaseUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

/** Inventory (22 Dec 2026): the same as Mauli Bhoj's, without gas. Purchase bills with photos, and vendors. */

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const PAY: { v: PayChoice; label: string }[] = [
  { v: 'Cash', label: 'Cash' },
  { v: 'Online', label: 'Online' },
  { v: 'Later', label: 'Pay later' },
];

interface Draft {
  id: string | null;
  bill_date: string;
  amount: number;
  shop: string;
  pay: PayChoice;
  note: string;
  photos: { name?: string; b64?: string }[];
}

function TwoStep({ question, onYes }: { question: string; onYes: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <Button variant="outline" className="min-h-[52px] w-full !text-destructive" onClick={() => setAsking(true)}>
        Delete
      </Button>
    );
  return (
    <div className="animate-in fade-in rounded-xl border border-destructive/40 bg-card p-3">
      <p className="mb-2 text-base font-semibold text-destructive">{question}</p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => setAsking(false)}>
          No
        </Button>
        <Button
          variant="danger"
          onClick={() => {
            setAsking(false);
            onYes();
          }}
        >
          Yes
        </Button>
      </div>
    </div>
  );
}

function Thumb({ name, count = 1, fill }: { name?: string; count?: number; fill?: boolean }) {
  const src = usePurchasePhoto(name);
  return (
    <span className={`relative flex shrink-0 items-center justify-center overflow-hidden bg-secondary ${fill ? 'h-full w-full' : 'h-16 w-16 rounded-xl'}`}>
      {src && src !== 'missing' ? <img src={src} alt="" className="h-full w-full object-cover" /> : <ReceiptText size={26} className="text-muted-foreground" aria-hidden />}
      {count > 1 && !fill && <span className="absolute bottom-1 right-1 rounded-full bg-black/60 px-1.5 text-[0.7rem] font-bold text-white">{count}</span>}
    </span>
  );
}

function BigPhoto({ name }: { name: string }) {
  const src = usePurchasePhoto(name);
  if (src === 'missing') return <p className="rounded-xl border bg-card p-4 text-base text-muted-foreground">This photo is on the lodge PC.</p>;
  if (!src) return <div className="aspect-[3/4] animate-pulse rounded-2xl bg-secondary" />;
  return <img src={src} alt="Bill photo" className="w-full rounded-2xl" />;
}

const Pill = ({ p }: { p: InventoryPurchase }) => (
  <span
    className={`mt-0.5 inline-block rounded-full px-2 py-0.5 text-xs font-bold ${
      p.due ? 'bg-status-maintenance/15 text-status-maintenance' : p.payment_mode === 'Online' ? 'bg-status-reserved/15 text-status-reserved' : 'bg-status-available/15 text-status-available'
    }`}
  >
    {p.due ? 'Pay later' : p.payment_mode}
  </span>
);

export function PurchaseScreen({ onClose }: { onClose: () => void }) {
  useBackHandler(true, onClose);
  const today = useToday();
  const { purchases, vendors, purchaseSynced, cacheLoaded } = useData();
  const [month, setMonth] = useState(monthOf(today));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [showVendors, setShowVendors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void retryPhotoUploads();
  }, []);
  useEffect(() => {
    if (!said) return undefined;
    const t = setTimeout(() => setSaid(null), 3500);
    return () => clearTimeout(t);
  }, [said]);

  const thisMonth = monthOf(today);
  const shown = useMemo(() => purchasesInMonth(purchases, month), [purchases, month]);
  const shops = useMemo(() => shopNames(vendors, purchases).slice(0, 24), [vendors, purchases]);
  const due = useMemo(() => dueSummary(purchases), [purchases]);
  const view = purchases.find((p) => p.id === viewId) ?? null;
  const patch = (p: Partial<Draft>) => setDraft((d) => d && { ...d, ...p });
  const addPhotos = (list: string[]) => setDraft((d) => d && { ...d, photos: [...d.photos, ...list.map((b64) => ({ b64 }))].slice(0, MAX_BILL_PHOTOS) });

  /** Runs one action; shows what went wrong instead of failing quietly. */
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const openView = (id: string | null) => {
    setError(null);
    setViewId(id);
  };
  const camera = () =>
    run(async () => {
      if (!Capacitor.isNativePlatform()) return fileRef.current?.click();
      const b64 = await takeBillPhoto();
      if (b64) addPhotos([b64]);
    });

  const save = () =>
    run(async () => {
      if (!draft) return;
      const wrong = checkPurchase({ amount: draft.amount, bill_date: draft.bill_date, photoCount: draft.photos.length }, today);
      if (wrong) throw new Error(wrong);
      const id = draft.id ?? crypto.randomUUID();
      const before = purchases.find((p) => p.id === id)?.bill_photos ?? [];
      const kept = draft.photos.flatMap((p) => (p.name ? [p.name] : []));
      const names: string[] = [];
      for (const ph of draft.photos) {
        const name = ph.name ?? nextPhotoName(id, [...names, ...kept, ...before]);
        if (!ph.name) await keepPhoto(name, ph.b64!);
        names.push(name);
      }
      const row = await savePurchase(id, { ...draft, photos: names });
      for (const old of before) if (!names.includes(old)) await deleteLocalPhoto(old);
      setMonth(monthOf(row.bill_date));
      setDraft(null);
      setSaid(waitingUploads() && !navigator.onLine ? 'Saved. Photos will be sent when the internet is back.' : 'Saved');
      void retryPhotoUploads();
    });

  const edit = (p: InventoryPurchase) => {
    openView(null);
    setDraft({ id: p.id, bill_date: p.bill_date, amount: p.amount, shop: p.shop, pay: payChoiceOf(p), note: p.note, photos: p.bill_photos.map((name) => ({ name })) });
  };
  const pay = (p: InventoryPurchase, mode: PurchaseMode) =>
    run(async () => {
      await payPurchase(p, mode);
      setSaid('Saved');
    });
  const whatsapp = (p: InventoryPurchase) =>
    run(async () => {
      const photos = (await Promise.all(p.bill_photos.map(loadPhoto))).filter((x): x is string => !!x);
      await pdfToWhatsApp(purchaseJob(p, photos), `Hotel Mauli - Purchase ${p.shop} ${formatDayLabel(p.bill_date)}`);
    });
  const remove = (p: InventoryPurchase) =>
    run(async () => {
      await deletePurchase(p);
      for (const ph of p.bill_photos) await deleteLocalPhoto(ph);
      setViewId(null);
      setSaid('Deleted');
    });

  const errorLine = error && (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
      {error}
    </div>
  );
  const stat = (label: string, value: string, primary = false) => (
    <div className={`min-w-0 rounded-xl px-3.5 py-3 ${primary ? 'bg-accent text-accent-foreground' : 'border bg-card'}`}>
      <span className={`block text-xs font-bold uppercase tracking-wide ${primary ? 'opacity-85' : 'text-muted-foreground'}`}>{label}</span>
      <span className="block truncate text-2xl font-bold">{value}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background" style={{ animation: 'slide-in-right 220ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      <ScreenHeader title="Inventory" onBack={onClose}>
        <p className="-mt-1 px-4 pb-2 pl-[3.25rem] text-sm text-muted-foreground">Purchase bills with photos</p>
      </ScreenHeader>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 pb-28">
        {!purchaseSynced && cacheLoaded && <Notice tone="warn">Inventory is not synced yet, so nothing can be saved from the phone. Connect to the internet.</Notice>}
        <div className="grid grid-cols-2 gap-2">
          {stat('This month', formatRupees(purchaseTotal(purchases, thisMonth)), true)}
          {stat('Last month', formatRupees(purchaseTotal(purchases, shiftMonth(thisMonth, -1))))}
        </div>
        {due.count > 0 && (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-destructive px-4 py-3 text-destructive-foreground">
            <span className="min-w-0">
              <span className="block text-xs font-bold uppercase tracking-wide">To pay vendors (Pay later)</span>
              <span className="block text-sm">
                {due.count} {due.count === 1 ? 'bill' : 'bills'}
              </span>
            </span>
            <span className="whitespace-nowrap text-2xl font-bold">{formatRupees(due.total)}</span>
          </div>
        )}
        <button type="button" onClick={() => setShowVendors(true)} className="press-scale flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left active:bg-secondary">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Store size={22} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold">Vendors</span>
            <span className="block text-sm text-muted-foreground">{vendors.length} · Add vendor</span>
          </span>
          <ChevronRight size={22} className="text-muted-foreground" aria-hidden />
        </button>
        <div className="flex items-center gap-1 rounded-xl border bg-card p-1.5">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))} className="flex h-12 w-12 items-center justify-center rounded-lg active:bg-secondary">
            <ChevronLeft size={26} />
          </button>
          <span className="min-w-0 flex-1 truncate text-center text-base font-bold">
            {monthTitle(`${month}-01`)} · {formatRupees(purchaseTotal(purchases, month))}
          </span>
          <button
            type="button"
            aria-label="Next month"
            disabled={month >= thisMonth}
            onClick={() => setMonth(shiftMonth(month, 1))}
            className="flex h-12 w-12 items-center justify-center rounded-lg active:bg-secondary disabled:opacity-30"
          >
            <ChevronRight size={26} />
          </button>
        </div>
        {shown.length === 0 && <Empty>No purchases this month</Empty>}
        <ul key={month} className="space-y-2">
          {shown.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => openView(p.id)} className="press-scale flex w-full items-center gap-3 rounded-xl border bg-card p-2.5 text-left active:bg-secondary">
                <Thumb name={p.bill_photos[0]} count={p.bill_photos.length} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-semibold">{p.shop || 'Purchase'}</span>
                  <span className="block truncate text-sm text-muted-foreground">{[formatDayLabel(p.bill_date), p.note].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="text-right">
                  <span className="block text-lg font-bold">{p.amount ? formatRupees(p.amount) : '-'}</span>
                  <Pill p={p} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      {said && (
        <div role="status" className="toast-spring fixed inset-x-3 bottom-28 z-[60] rounded-2xl border bg-card px-4 py-3 text-center text-sm font-medium shadow-lg">
          {said}
        </div>
      )}
      <button
        type="button"
        disabled={!purchaseSynced}
        onClick={() => {
          setError(null);
          setDraft({ id: null, bill_date: today, amount: 0, shop: '', pay: 'Cash', note: '', photos: [] });
        }}
        className="press-scale fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] right-4 z-30 flex h-16 items-center gap-2 rounded-full bg-accent pl-5 pr-6 text-lg font-bold text-accent-foreground shadow-xl disabled:opacity-40"
      >
        <Plus size={26} aria-hidden /> Add purchase
      </button>

      <Sheet open={!!view} onClose={() => openView(null)} title={view?.shop || 'Purchase'}>
        {view && (
          <div className="space-y-3">
            <p className="text-base">
              {formatDayLabel(view.bill_date)} · <b>{view.amount ? formatRupees(view.amount) : '-'}</b> · {view.due ? <b className="text-status-maintenance">Pay later</b> : view.payment_mode}
              {view.paid_on ? ` · Paid ${formatDayLabel(view.paid_on)}` : ''}
            </p>
            {view.due && (
              <div className="space-y-2 rounded-2xl border border-status-maintenance/40 bg-status-maintenance/10 p-3">
                <p className="text-sm font-semibold">
                  <Clock size={15} className="-mt-0.5 mr-1 inline" aria-hidden />
                  Not paid to the vendor yet. When you pay:
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <Button className="min-h-[52px] !bg-status-available !text-white" disabled={busy} onClick={() => void pay(view, 'Cash')}>
                    Paid in cash
                  </Button>
                  <Button className="min-h-[52px]" disabled={busy} onClick={() => void pay(view, 'Online')}>
                    Paid online
                  </Button>
                </div>
              </div>
            )}
            <Button className="min-h-[52px] w-full !bg-[#128C4A] !text-white" disabled={busy} onClick={() => void whatsapp(view)}>
              <MessageCircle size={20} aria-hidden /> WhatsApp
            </Button>
            {errorLine}
            {view.note && <p className="text-base text-muted-foreground">{view.note}</p>}
            {view.bill_photos.map((n) => (
              <BigPhoto key={n} name={n} />
            ))}
            <Button variant="outline" className="min-h-[52px] w-full" onClick={() => edit(view)}>
              <Pencil size={18} aria-hidden /> Edit
            </Button>
            <TwoStep question="Delete this purchase and its photos?" onYes={() => void remove(view)} />
          </div>
        )}
      </Sheet>

      <Vendors
        open={showVendors}
        onClose={() => setShowVendors(false)}
        onOpenBill={(p) => {
          setShowVendors(false);
          openView(p.id);
        }}
      />

      <Sheet open={!!draft} onClose={() => !busy && setDraft(null)} title={draft?.id ? 'Edit purchase' : 'Add purchase'}>
        {draft && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {draft.photos.map((ph, i) => (
                <div key={ph.name ?? `new-${i}`} className="relative aspect-square overflow-hidden rounded-2xl bg-secondary">
                  {ph.b64 ? <img src={`data:image/jpeg;base64,${ph.b64}`} alt={`Bill photo ${i + 1}`} className="h-full w-full object-cover" /> : <Thumb name={ph.name} fill />}
                  <button
                    type="button"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => patch({ photos: draft.photos.filter((_, j) => j !== i) })}
                    className="absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white"
                  >
                    <X size={18} />
                  </button>
                </div>
              ))}
              {draft.photos.length < MAX_BILL_PHOTOS && (
                <PhotoTile icon={<Camera size={28} aria-hidden />} label="Take photo" disabled={busy} onClick={() => void camera()} />
              )}
              {draft.photos.length < MAX_BILL_PHOTOS - 1 && (
                <PhotoTile icon={<ImagePlus size={28} aria-hidden />} label="From gallery" disabled={busy} onClick={() => fileRef.current?.click()} />
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                const input = e.target;
                void run(async () => {
                  addPhotos(await filesToJpegs(input.files, MAX_BILL_PHOTOS - draft.photos.length));
                  input.value = '';
                });
              }}
            />
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Amount" prefix="₹" value={draft.amount} onChange={(v) => patch({ amount: v })} />
              <DateField label="Date" value={draft.bill_date} max={today} onChange={(v) => v && patch({ bill_date: v })} />
            </div>
            <TextField label="Vendor / shop" value={draft.shop} maxLength={60} autoCapitalize="words" onChange={(v) => patch({ shop: v })} />
            {shops.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {shops.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => patch({ shop: s })}
                    className={`inline-flex min-h-[44px] items-center gap-1 rounded-full px-3.5 text-base font-semibold ${
                      draft.shop.trim().toLowerCase() === s.toLowerCase() ? 'bg-accent text-accent-foreground' : 'bg-secondary text-foreground'
                    }`}
                  >
                    <Store size={15} aria-hidden /> {s}
                  </button>
                ))}
              </div>
            )}
            <div role="radiogroup" aria-label="Paid by" className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1">
              {PAY.map((o) => (
                <button
                  key={o.v}
                  type="button"
                  role="radio"
                  aria-checked={draft.pay === o.v}
                  onClick={() => patch({ pay: o.v })}
                  className={`min-h-[52px] whitespace-nowrap rounded-lg text-base font-semibold ${draft.pay === o.v ? 'bg-accent text-accent-foreground' : ''}`}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <TextField label="Note" placeholder="Optional" value={draft.note} maxLength={120} onChange={(v) => patch({ note: v })} />
            {errorLine}
            <Button className="min-h-[60px] w-full text-lg" disabled={busy} onClick={() => void save()}>
              {busy ? 'Saving...' : 'Save'}
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function PhotoTile({ icon, label, disabled, onClick }: { icon: ReactNode; label: string; disabled: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="press-scale flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-accent/40 text-sm font-bold text-accent"
    >
      {icon}
      {label}
    </button>
  );
}

/** Vendors (shops the lodge buys from): add one, see what is still to pay them. */
function Vendors({ open, onClose, onOpenBill }: { open: boolean; onClose: () => void; onOpenBill: (p: InventoryPurchase) => void }) {
  const { vendors, purchases, purchaseSynced } = useData();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    setError(null);
    try {
      await addVendor(name, phone);
      setName('');
      setPhone('');
    } catch (e) {
      setError(errText(e));
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Vendors">
      <div className="space-y-2 rounded-2xl bg-secondary/60 p-3">
        <TextField label="Vendor / shop name" value={name} maxLength={60} autoCapitalize="words" onChange={setName} />
        <TextField label="Phone" hint="optional" type="tel" inputMode="tel" value={phone} maxLength={15} onChange={(v) => setPhone(v.replace(/[^\d+ ]/g, ''))} />
        <Button className="min-h-[52px] w-full" disabled={!name.trim() || !purchaseSynced} onClick={() => void add()}>
          <Plus size={20} aria-hidden /> Add vendor
        </Button>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </div>
      {vendors.length === 0 && <Empty>No vendors yet. Add one above.</Empty>}
      <ul className="space-y-2">
        {vendors.map((v) => {
          const bills = billsOfVendor(purchases, v.name);
          const due = dueSummary(bills);
          return (
            <li key={v.id} className="overflow-hidden rounded-xl border bg-card">
              <button type="button" onClick={() => setOpenId(openId === v.id ? null : v.id)} className="flex w-full items-center gap-3 p-3 text-left active:bg-secondary">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
                  <Store size={20} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-semibold">{v.name}</span>
                  <span className="block text-sm text-muted-foreground">
                    {bills.length} {bills.length === 1 ? 'bill' : 'bills'}
                    {v.phone ? ` · ${v.phone}` : ''}
                  </span>
                </span>
                {due.count > 0 ? (
                  <span className="text-right text-status-maintenance">
                    <span className="block text-xs font-bold uppercase">Pay later</span>
                    <span className="block text-lg font-bold">{formatRupees(due.total)}</span>
                  </span>
                ) : (
                  <Check size={20} className="text-status-available" aria-label="Nothing to pay" />
                )}
              </button>
              {openId === v.id && (
                <div className="animate-in fade-in space-y-2 px-3 pb-3">
                  {bills
                    .filter((p) => p.due)
                    .map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onOpenBill(p)}
                        className="flex min-h-touch w-full items-center justify-between rounded-xl border border-status-maintenance/40 bg-status-maintenance/10 p-2.5 text-left text-base"
                      >
                        <span>{formatDayLabel(p.bill_date)}</span>
                        <span className="font-bold">{formatRupees(p.amount)}</span>
                      </button>
                    ))}
                  <TwoStep question="Delete this vendor? Its bills stay." onYes={() => void deleteVendor(v).catch((e) => setError(errText(e)))} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}
