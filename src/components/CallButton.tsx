import { Phone } from 'lucide-react';

/** Digits a phone dialer accepts: "+91 98765-43210" -> "+919876543210". */
export const dialNumber = (mobile: string | undefined | null): string => (mobile ?? '').replace(/[^\d+]/g, '');

/** A round 📞 button that opens the phone dialer on the guest's number. */
export function CallButton({ mobile, name, className = '' }: { mobile: string | undefined | null; name?: string; className?: string }) {
  const n = dialNumber(mobile);
  if (n.replace(/\D/g, '').length < 6) return null;
  return (
    <a
      href={`tel:${n}`}
      onClick={(e) => e.stopPropagation()}
      aria-label={`Call ${name || n}`}
      className={`press-scale inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-status-available/15 text-status-available active:bg-status-available/25 ${className}`}
    >
      <Phone size={18} aria-hidden />
    </a>
  );
}
