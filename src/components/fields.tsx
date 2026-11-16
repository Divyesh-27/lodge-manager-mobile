import { useEffect, useState, type ReactNode } from 'react';

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between">
        <span className="text-sm font-semibold">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </span>
      {children}
      {error && <span className="mt-1 block text-sm text-destructive">{error}</span>}
    </label>
  );
}

const inputCls = 'min-h-[52px] w-full rounded-lg border bg-background px-4 text-base';

export function TextField({
  label,
  value,
  onChange,
  error,
  hint,
  multiline,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  multiline?: boolean;
  type?: string;
  inputMode?: 'text' | 'tel' | 'email' | 'numeric' | 'decimal';
  placeholder?: string;
  autoCapitalize?: string;
  maxLength?: number;
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      {multiline ? (
        <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={2} className={`${inputCls} py-3`} {...rest} />
      ) : (
        <input value={value} onChange={(e) => onChange(e.target.value)} className={inputCls} {...rest} />
      )}
    </Field>
  );
}

/**
 * A number field that can be typed into, cleared, pasted into and hold
 * decimals (the desktop's NumberInput rule). The text is kept as typed; the
 * parsed value is reported, with an empty box meaning `empty` (default 0).
 */
export function NumberField({
  label,
  value,
  onChange,
  error,
  hint,
  min = 0,
  empty = 0,
  prefix,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  error?: string;
  hint?: string;
  min?: number;
  empty?: number;
  prefix?: string;
}) {
  const [text, setText] = useState(() => (value === empty ? '' : String(value)));

  // Follow the value when it is changed from outside (e.g. the AC discount button).
  useEffect(() => {
    const parsed = text.trim() === '' ? empty : Number(text);
    if (parsed !== value) setText(value === empty ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const apply = (next: string) => {
    const cleaned = next.replace(/[^\d.]/g, '');
    setText(cleaned);
    if (cleaned.trim() === '') return onChange(empty);
    const n = Number(cleaned);
    if (Number.isFinite(n) && n >= min) onChange(n);
  };

  return (
    <Field label={label} hint={hint} error={error}>
      <span className="flex items-center rounded-lg border bg-background">
        {prefix && <span className="pl-4 text-base text-muted-foreground">{prefix}</span>}
        <input
          value={text}
          onChange={(e) => apply(e.target.value)}
          inputMode="decimal"
          size={1}
          className="min-h-[52px] w-full min-w-0 rounded-lg border-0 bg-transparent px-4 text-base"
        />
      </span>
    </Field>
  );
}

/**
 * Nights, persons: big minus/plus either side of the number.
 * A fixed three-column grid, so the row always fits (360 dp wide and up): an
 * <input> has a built-in minimum width of about 20 characters that a flex
 * child will not shrink below, which pushed the + button off the screen.
 */
export function Stepper({ label, value, onChange, min = 1, max = 99 }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const set = (v: number) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <Field label={label}>
      <span className="grid grid-cols-[52px_minmax(0,1fr)_52px] items-center gap-2">
        <button
          type="button"
          onClick={() => set(value - 1)}
          disabled={value <= min}
          aria-label={`One fewer ${label.toLowerCase()}`}
          className="h-[52px] w-[52px] rounded-lg bg-secondary text-2xl font-bold text-secondary-foreground active:opacity-80 disabled:opacity-40"
        >
          −
        </button>
        <input
          value={Number.isFinite(value) ? value : min}
          onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')) || min)}
          inputMode="numeric"
          size={1}
          aria-label={label}
          className="min-h-[52px] w-full min-w-0 rounded-lg border bg-background text-center text-xl font-bold"
        />
        <button
          type="button"
          onClick={() => set(value + 1)}
          disabled={value >= max}
          aria-label={`One more ${label.toLowerCase()}`}
          className="h-[52px] w-[52px] rounded-lg bg-secondary text-2xl font-bold text-secondary-foreground active:opacity-80 disabled:opacity-40"
        >
          +
        </button>
      </span>
    </Field>
  );
}

/** A row of choices, for pay mode / discount reason / occupation. */
export function ChipSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  allowEmpty,
}: {
  label: string;
  value: T | '';
  options: readonly T[];
  onChange: (v: T | '') => void;
  allowEmpty?: boolean;
}) {
  return (
    <Field label={label}>
      <span className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = value === o;
          return (
            <button
              key={o}
              type="button"
              onClick={() => onChange(on && allowEmpty ? '' : o)}
              aria-pressed={on}
              className={`min-h-touch rounded-full px-4 text-sm font-semibold ${on ? 'bg-accent text-accent-foreground' : 'bg-secondary text-secondary-foreground'}`}
            >
              {o}
            </button>
          );
        })}
      </span>
    </Field>
  );
}

export function Switch({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-touch w-full items-center justify-between gap-4 rounded-lg border bg-card px-4 py-2 text-left"
    >
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className={`flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors ${checked ? 'bg-accent' : 'bg-muted/50'}`}>
        <span className={`h-5 w-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </span>
    </button>
  );
}
