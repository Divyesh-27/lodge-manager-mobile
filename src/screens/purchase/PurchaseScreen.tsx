import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, ArrowDown, ArrowLeftRight, ArrowUp, BarChart2, FileText, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { DateField } from '@/components/DateTimeField';
import { ChipSelect, NumberField, TextField } from '@/components/fields';
import { ScreenHeader } from '@/components/Placeholder';
import { Button, Empty, Notice, Sheet } from '@/components/ui';
import { addStockMove, deletePurchaseBill, deletePurchaseItem, deleteStockMove, savePurchaseBill, savePurchaseItem } from '@/data/purchaseWrites';
import { useData } from '@/data/store';
import { useBackHandler } from '@/lib/backStack';
import { formatRupees, monthTitle } from '@/lib/format';
import { useToday } from '@/lib/useToday';
import { formatDayLabel } from '@/utils/roomDayStatus';
import {
  itemUseInMonth,
  purchaseDashboard,
  PURCHASE_PAYMENT_STATUSES,
  STOCK_REASONS,
  stockByItem,
  stockLevel,
  totalByMonth,
  totalByVendor,
  valueByCategory,
  type PurchaseBill,
  type PurchaseItem,
  type PurchasePaymentStatus,
} from '@/utils/purchaseUtils';

/** Inventory (named Purchase until 22 Dec 2026): Mauli Bhoj's Inventory for the lodge, shared with the PC. */
type Tab = 'dash' | 'items' | 'bills' | 'moves' | 'reports';
const TABS: { v: Tab; label: string; icon: typeof Activity }[] = [
  { v: 'dash', label: 'Overview', icon: Activity },
  { v: 'items', label: 'Items', icon: Package },
  { v: 'bills', label: 'Bills', icon: FileText },
  { v: 'moves', label: 'In / Out', icon: ArrowLeftRight },
  { v: 'reports', label: 'Reports', icon: BarChart2 },
];

const qty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''));
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
      {error}
    </div>
  ) : null;
}

function MiniDelete({ onYes, label }: { onYes: () => void; label: string }) {
  const [ask, setAsk] = useState(false);
  return ask ? (
    <span className="animate-in fade-in flex gap-1">
      <button type="button" onClick={() => setAsk(false)} className="h-10 rounded-lg bg-secondary px-3 font-semibold">
        No
      </button>
      <button type="button" onClick={() => { setAsk(false); onYes(); }} className="h-10 rounded-lg bg-destructive px-3 font-semibold text-destructive-foreground">
        Delete
      </button>
    </span>
  ) : (
    <button type="button" onClick={() => setAsk(true)} aria-label={label} className="flex h-10 w-10 items-center justify-center text-destructive">
      <Trash2 size={18} />
    </button>
  );
}

export function PurchaseScreen({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('dash');
  const { purchaseSynced, cacheLoaded } = useData();
  useBackHandler(true, onClose);

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-background" style={{ animation: 'slide-in-right 220ms cubic-bezier(0.22, 1, 0.36, 1) both' }}>
      <ScreenHeader title="Inventory" onBack={onClose}>
        <div className="grid grid-cols-5 gap-1 px-3 pb-2" role="tablist">
          {TABS.map(({ v, label, icon: Icon }) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={tab === v}
              onClick={() => setTab(v)}
              className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl text-[0.75rem] font-semibold ${tab === v ? 'bg-accent text-accent-foreground' : 'bg-secondary text-foreground'}`}
            >
              <Icon size={18} aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </ScreenHeader>
      <div key={tab} className="animate-in fade-in min-h-0 flex-1 space-y-3 overflow-y-auto p-4 pb-safe">
        {!purchaseSynced && cacheLoaded && <Notice tone="warn">Inventory is not synced yet, so nothing can be saved from the phone. Connect to the internet.</Notice>}
        {tab === 'dash' && <Overview go={setTab} />}
        {tab === 'items' && <Items />}
        {tab === 'bills' && <Bills />}
        {tab === 'moves' && <Moves />}
        {tab === 'reports' && <Reports />}
      </div>
    </div>
  );
}

// ---------- Overview ----------

function Overview({ go }: { go: (t: Tab) => void }) {
  const today = useToday();
  const { purchaseItems, purchaseBills, stockMoves } = useData();
  const d = useMemo(() => purchaseDashboard(purchaseItems, purchaseBills, stockMoves, today), [purchaseItems, purchaseBills, stockMoves, today]);
  const stat = (label: string, value: string, cls = 'text-foreground', onClick?: () => void) => (
    <button type="button" onClick={onClick} className="rounded-xl border bg-card px-3 py-3 text-left active:bg-secondary">
      <span className="block text-[0.7rem] font-bold uppercase tracking-wide text-muted-foreground">{label}</span>
      <span className={`block text-xl font-bold ${cls}`}>{value}</span>
    </button>
  );
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {stat('Items', String(d.totalItems), 'text-accent', () => go('items'))}
        {stat('Stock value', formatRupees(d.inventoryValue), 'text-foreground', () => go('reports'))}
        {stat('Bought this month', formatRupees(d.purchasesThisMonth), 'text-foreground', () => go('bills'))}
        {stat('Unpaid bills', formatRupees(d.unpaidTotal), d.unpaidTotal > 0 ? 'text-destructive' : 'text-foreground', () => go('bills'))}
        {stat('Low stock', String(d.low.length), 'text-status-maintenance', () => go('items'))}
        {stat('Out of stock', String(d.out.length), 'text-status-occupied', () => go('items'))}
      </div>
      {d.out.length + d.low.length > 0 ? (
        <div className="space-y-2 rounded-xl border border-destructive/30 bg-card p-3">
          <p className="flex items-center gap-2 font-bold text-destructive">
            <AlertTriangle size={18} aria-hidden /> Alerts
          </p>
          {d.out.map(({ item }) => (
            <p key={item.id} className="rounded-lg bg-status-occupied/10 px-3 py-2 text-sm">
              <b className="text-status-occupied">{item.item_name}</b> is out of stock{item.supplier ? ` · ${item.supplier}` : ''}
            </p>
          ))}
          {d.low.map(({ item, current }) => (
            <p key={item.id} className="rounded-lg bg-status-maintenance/10 px-3 py-2 text-sm">
              <b className="text-status-maintenance">{item.item_name}</b> is low: {qty(current)} {item.unit} (minimum {qty(item.min_quantity)}){item.supplier ? ` · ${item.supplier}` : ''}
            </p>
          ))}
        </div>
      ) : (
        <Empty>No stock alerts.</Empty>
      )}
    </>
  );
}

// ---------- Items ----------

type ItemForm = { id?: string; item_name: string; category: string; unit: string; stockNow: number; min_quantity: number; purchase_price: number; supplier: string; notes: string };

function Items() {
  const { purchaseItems, stockMoves, purchaseSynced } = useData();
  const stock = useMemo(() => stockByItem(purchaseItems, stockMoves), [purchaseItems, stockMoves]);
  const [form, setForm] = useState<ItemForm | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = purchaseItems.filter((i) => !q || `${i.item_name} ${i.category} ${i.supplier}`.toLowerCase().includes(q.toLowerCase()));

  const open = (i?: PurchaseItem) => {
    setError(null);
    setForm(i ? { ...i, stockNow: stock.get(i.id) ?? 0 } : { item_name: '', category: '', unit: '', stockNow: 0, min_quantity: 0, purchase_price: 0, supplier: '', notes: '' });
  };
  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const { stockNow, ...rest } = form;
      await savePurchaseItem(rest, stockNow);
      setForm(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button className="min-h-[56px] w-full" disabled={!purchaseSynced} onClick={() => open()}>
        <Plus size={20} aria-hidden /> Add item
      </Button>
      {purchaseItems.length > 6 && <TextField label="Find" value={q} onChange={setQ} placeholder="Soap, bedsheet…" />}
      {shown.length === 0 ? (
        <Empty>No items yet. Add soap, bedsheets, tissues and so on.</Empty>
      ) : (
        <ul className="space-y-2">
          {shown.map((i) => {
            const cur = stock.get(i.id) ?? 0;
            const lv = stockLevel(cur, i.min_quantity);
            return (
              <li key={i.id}>
                <button type="button" onClick={() => open(i)} className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left active:bg-secondary">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold">{i.item_name}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {[i.category, `min ${qty(i.min_quantity)}`, i.purchase_price ? `${formatRupees(i.purchase_price)} each` : '', i.supplier].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span className={`text-right text-xl font-bold ${lv === 'out' ? 'text-status-occupied' : lv === 'low' ? 'text-status-maintenance' : 'text-status-available'}`}>
                    {qty(cur)}
                    <span className="block text-xs font-semibold text-muted-foreground">{i.unit || ' '}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit item' : 'New item'}>
        {form && (
          <div className="space-y-3">
            <TextField label="Item name" value={form.item_name} onChange={(v) => setForm({ ...form, item_name: v })} placeholder="Soap, bedsheet, tissue roll" />
            <div className="grid grid-cols-2 gap-2">
              <TextField label="Category" hint="optional" value={form.category} onChange={(v) => setForm({ ...form, category: v })} placeholder="Toiletries" />
              <TextField label="Unit" hint="optional" value={form.unit} onChange={(v) => setForm({ ...form, unit: v })} placeholder="Pcs, Kg, Ltr" />
            </div>
            <NumberField label={form.id ? 'Stock now' : 'Stock now (opening)'} hint={form.id ? 'A change is saved as an Adjustment' : undefined} value={form.stockNow} onChange={(v) => setForm({ ...form, stockNow: v })} />
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Minimum stock" value={form.min_quantity} onChange={(v) => setForm({ ...form, min_quantity: v })} />
              <NumberField label="Price each" prefix="₹" value={form.purchase_price} onChange={(v) => setForm({ ...form, purchase_price: v })} />
            </div>
            <TextField label="Usual supplier" hint="optional" value={form.supplier} onChange={(v) => setForm({ ...form, supplier: v })} />
            <TextField label="Notes" hint="optional" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
            <ErrorLine error={error} />
            <Button className="min-h-[56px] w-full" disabled={busy || !purchaseSynced} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save item'}
            </Button>
            {form.id && (
              <div className="flex items-center justify-between rounded-xl border px-3 py-1">
                <span className="text-sm text-muted-foreground">Delete this item</span>
                <MiniDelete label="Delete item" onYes={() => deletePurchaseItem(form.id!).then(() => setForm(null)).catch((e) => setError(errText(e)))} />
              </div>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

// ---------- Bills ----------

type BillForm = { id?: string; bill_number: string; vendor: string; bill_date: string; invoice_amount: number; gst_amount: number; total_amount: number; payment_status: PurchasePaymentStatus; notes: string };

function Bills() {
  const today = useToday();
  const { purchaseBills, purchaseSynced } = useData();
  const [form, setForm] = useState<BillForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (b?: PurchaseBill) => {
    setError(null);
    setForm(b ? { ...b } : { bill_number: '', vendor: '', bill_date: today, invoice_amount: 0, gst_amount: 0, total_amount: 0, payment_status: 'Paid', notes: '' });
  };
  const amounts = (patch: Partial<BillForm>) => {
    if (!form) return;
    const next = { ...form, ...patch };
    next.total_amount = Math.round((next.invoice_amount + next.gst_amount) * 100) / 100;
    setForm(next);
  };
  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await savePurchaseBill(form);
      setForm(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button className="min-h-[56px] w-full" disabled={!purchaseSynced} onClick={() => open()}>
        <Plus size={20} aria-hidden /> Add purchase bill
      </Button>
      {purchaseBills.length === 0 ? (
        <Empty>No purchase bills yet.</Empty>
      ) : (
        <ul className="space-y-2">
          {purchaseBills.map((b) => (
            <li key={b.id}>
              <button type="button" onClick={() => open(b)} className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left active:bg-secondary">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-bold">{b.vendor}</span>
                  <span className="block truncate text-sm text-muted-foreground">
                    {[formatDayLabel(b.bill_date), b.bill_number && `Bill ${b.bill_number}`, b.notes].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="text-right">
                  <span className="block text-lg font-bold">{formatRupees(b.total_amount)}</span>
                  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${b.payment_status === 'Paid' ? 'bg-status-available/15 text-status-available' : 'bg-status-occupied/15 text-status-occupied'}`}>
                    {b.payment_status}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Edit bill' : 'New purchase bill'}>
        {form && (
          <div className="space-y-3">
            <TextField label="Vendor / supplier" value={form.vendor} onChange={(v) => setForm({ ...form, vendor: v })} />
            <div className="grid grid-cols-2 gap-2">
              <TextField label="Bill no." hint="optional" value={form.bill_number} onChange={(v) => setForm({ ...form, bill_number: v })} />
              <DateField label="Date" value={form.bill_date} max={today} onChange={(v) => setForm({ ...form, bill_date: v || form.bill_date })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NumberField label="Bill amount" prefix="₹" value={form.invoice_amount} onChange={(v) => amounts({ invoice_amount: v })} />
              <NumberField label="GST" prefix="₹" value={form.gst_amount} onChange={(v) => amounts({ gst_amount: v })} />
            </div>
            <NumberField label="Total" prefix="₹" value={form.total_amount} onChange={(v) => setForm({ ...form, total_amount: v })} />
            <ChipSelect label="Payment" value={form.payment_status} options={PURCHASE_PAYMENT_STATUSES} onChange={(v) => setForm({ ...form, payment_status: (v || 'Paid') as PurchasePaymentStatus })} />
            <TextField label="Notes" hint="optional" value={form.notes} onChange={(v) => setForm({ ...form, notes: v })} />
            <ErrorLine error={error} />
            <Button className="min-h-[56px] w-full" disabled={busy || !purchaseSynced} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save bill'}
            </Button>
            {form.id && (
              <div className="flex items-center justify-between rounded-xl border px-3 py-1">
                <span className="text-sm text-muted-foreground">Delete this bill</span>
                <MiniDelete label="Delete bill" onYes={() => deletePurchaseBill(form.id!).then(() => setForm(null)).catch((e) => setError(errText(e)))} />
              </div>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

// ---------- Stock in / out ----------

function Moves() {
  const today = useToday();
  const { purchaseItems, stockMoves, purchaseSynced } = useData();
  const stock = useMemo(() => stockByItem(purchaseItems, stockMoves), [purchaseItems, stockMoves]);
  const empty = { move_date: today, item_id: '', reason: 'Consumed', quantity: 0, user_name: '', remarks: '' };
  const [form, setForm] = useState<typeof empty | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reason = STOCK_REASONS.find((r) => r.reason === form?.reason);
  const [adjIn, setAdjIn] = useState(true);
  const goesIn = reason?.direction === 'in' || (reason?.direction === 'both' && adjIn);
  const nameOf = (id: string) => purchaseItems.find((i) => i.id === id);

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      await addStockMove({
        move_date: form.move_date,
        item_id: form.item_id,
        reason: form.reason,
        quantity_added: goesIn ? form.quantity : 0,
        quantity_removed: goesIn ? 0 : form.quantity,
        user_name: form.user_name,
        remarks: form.remarks,
      });
      setForm(null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button className="min-h-[56px] w-full" disabled={!purchaseSynced || purchaseItems.length === 0} onClick={() => { setError(null); setForm({ ...empty }); }}>
        <ArrowLeftRight size={20} aria-hidden /> Add / take out stock
      </Button>
      {purchaseItems.length === 0 && <p className="px-1 text-sm text-muted-foreground">Add an item first.</p>}
      {stockMoves.length === 0 ? (
        <Empty>No stock in / out yet.</Empty>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {stockMoves.map((m) => (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base font-semibold">{nameOf(m.item_id)?.item_name ?? m.item_name}</span>
                <span className="block text-sm text-muted-foreground">{[formatDayLabel(m.move_date), m.reason, m.user_name, m.remarks].filter(Boolean).join(' · ')}</span>
              </span>
              {m.quantity_added > 0 && (
                <span className="flex items-center gap-1 font-bold text-status-available">
                  <ArrowUp size={14} aria-hidden /> {qty(m.quantity_added)}
                </span>
              )}
              {m.quantity_removed > 0 && (
                <span className="flex items-center gap-1 font-bold text-status-occupied">
                  <ArrowDown size={14} aria-hidden /> {qty(m.quantity_removed)}
                </span>
              )}
              {purchaseSynced && <MiniDelete label="Delete entry" onYes={() => void deleteStockMove(m.id).catch((e) => setError(errText(e)))} />}
            </li>
          ))}
        </ul>
      )}
      {!form && <ErrorLine error={error} />}

      <Sheet open={!!form} onClose={() => setForm(null)} title="Stock in / out">
        {form && (
          <div className="space-y-3">
            <p className="px-1 text-sm font-semibold">Item</p>
            <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
              {purchaseItems.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => setForm({ ...form, item_id: i.id })}
                  aria-pressed={form.item_id === i.id}
                  className={`min-h-[44px] rounded-full px-4 text-base font-semibold ${form.item_id === i.id ? 'bg-accent text-accent-foreground' : 'bg-secondary text-foreground'}`}
                >
                  {i.item_name}
                </button>
              ))}
            </div>
            {form.item_id && (
              <p className="px-1 text-sm text-muted-foreground">
                {nameOf(form.item_id)?.item_name}: {qty(stock.get(form.item_id) ?? 0)} {nameOf(form.item_id)?.unit} in stock now
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              {STOCK_REASONS.map((r) => (
                <button
                  key={r.reason}
                  type="button"
                  onClick={() => setForm({ ...form, reason: r.reason })}
                  aria-pressed={form.reason === r.reason}
                  className={`min-h-[52px] rounded-xl px-2 text-sm font-bold ${form.reason === r.reason ? 'bg-accent text-accent-foreground' : 'bg-secondary text-foreground'}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {reason?.direction === 'both' && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setAdjIn(true)} className={`min-h-[48px] rounded-xl font-bold ${adjIn ? 'bg-status-available text-white' : 'bg-secondary'}`}>Add</button>
                <button type="button" onClick={() => setAdjIn(false)} className={`min-h-[48px] rounded-xl font-bold ${!adjIn ? 'bg-status-occupied text-white' : 'bg-secondary'}`}>Take out</button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <NumberField label={goesIn ? 'Quantity in' : 'Quantity out'} value={form.quantity} onChange={(v) => setForm({ ...form, quantity: v })} />
              <DateField label="Date" value={form.move_date} max={today} onChange={(v) => setForm({ ...form, move_date: v || form.move_date })} />
            </div>
            <TextField label="Staff name" hint="optional" value={form.user_name} onChange={(v) => setForm({ ...form, user_name: v })} placeholder="Who took / gave it" />
            <TextField label="Remarks" hint="optional" value={form.remarks} onChange={(v) => setForm({ ...form, remarks: v })} />
            <ErrorLine error={error} />
            <Button className="min-h-[56px] w-full" disabled={busy || !form.item_id || !(form.quantity > 0)} onClick={() => void save()}>
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </div>
        )}
      </Sheet>
    </>
  );
}

// ---------- Reports ----------

function Reports() {
  const today = useToday();
  const { purchaseItems, purchaseBills, stockMoves } = useData();
  const [month, setMonth] = useState(`${today.slice(0, 7)}-01`);
  const months = useMemo(() => totalByMonth(purchaseBills), [purchaseBills]);
  const cats = useMemo(() => valueByCategory(purchaseItems, stockMoves), [purchaseItems, stockMoves]);
  const vendors = useMemo(() => totalByVendor(purchaseBills), [purchaseBills]);
  const use = useMemo(() => itemUseInMonth(purchaseItems, stockMoves, month.slice(0, 7)), [purchaseItems, stockMoves, month]);
  const shift = (d: number) => {
    const [y, m] = month.split('-').map(Number);
    const t = new Date(y, m - 1 + d, 1);
    setMonth(`${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-01`);
  };

  const List = ({ title, rows, empty }: { title: string; rows: [string, string][]; empty: string }) => (
    <div className="rounded-xl border bg-card p-4">
      <p className="mb-2 font-bold">{title}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        rows.map(([k, v]) => (
          <div key={k} className="flex justify-between border-b border-border/60 py-1.5 text-base last:border-0">
            <span className="truncate pr-2">{k}</span>
            <span className="font-bold">{v}</span>
          </div>
        ))
      )}
    </div>
  );

  return (
    <>
      <List title="Bought each month" rows={months.map(([m, v]) => [monthTitle(`${m}-01`), formatRupees(v)])} empty="No purchase bills yet." />
      <div className="rounded-xl border bg-card p-4">
        <div className="mb-2 flex items-center justify-between">
          <p className="font-bold">Used in {monthTitle(month)}</p>
          <span className="flex gap-1">
            <button type="button" onClick={() => shift(-1)} className="h-10 rounded-lg bg-secondary px-3 font-semibold">‹</button>
            <button type="button" disabled={month.slice(0, 7) >= today.slice(0, 7)} onClick={() => shift(1)} className="h-10 rounded-lg bg-secondary px-3 font-semibold disabled:opacity-30">›</button>
          </span>
        </div>
        {use.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing came in or went out.</p>
        ) : (
          use.map(({ item, added, removed }) => (
            <div key={item.id} className="flex justify-between border-b border-border/60 py-1.5 last:border-0">
              <span className="truncate pr-2 font-semibold">{item.item_name}</span>
              <span className="shrink-0 whitespace-nowrap text-sm">
                {added > 0 && <span className="text-status-available">+{qty(added)} </span>}
                {removed > 0 && <span className="text-status-occupied">−{qty(removed)}</span>} {item.unit}
              </span>
            </div>
          ))
        )}
      </div>
      <List title="Stock value by category" rows={cats.map(([c, v]) => [c, formatRupees(v)])} empty="No items yet." />
      <List title="Top vendors" rows={vendors.map(([n, v]) => [n, formatRupees(v)])} empty="No purchase bills yet." />
    </>
  );
}
