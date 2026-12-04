import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';

export function ScreenHeader({ title, right, children, onBack }: { title: string; right?: ReactNode; children?: ReactNode; onBack?: () => void }) {
  return (
    <header className="pt-safe sticky top-0 z-10 border-b bg-card/95 backdrop-blur">
      <div className="flex min-h-touch items-center justify-between px-4">
        <h1 className="flex items-center gap-1 text-lg font-bold">
          {onBack && (
            <button type="button" onClick={onBack} aria-label="Back" className="press-scale -ml-3 flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
              <ArrowLeft size={22} />
            </button>
          )}
          {title}
        </h1>
        {right}
      </div>
      {children}
    </header>
  );
}

export function Placeholder({ title, phase, children }: { title: string; phase: number; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col">
      <ScreenHeader title={title} />
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          {title} arrives in Phase {phase}.
        </div>
        {children}
      </div>
    </div>
  );
}
