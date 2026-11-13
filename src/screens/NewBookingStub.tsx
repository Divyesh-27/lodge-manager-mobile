import { X } from 'lucide-react';
import { Button, Notice, Row } from '@/components/ui';
import { useBackHandler } from '@/lib/backStack';
import type { BookingPrefill } from './roomCards/RoomCardsScreen';
import { formatDayLabel } from '@/utils/roomDayStatus';

/**
 * Phase 1 stand-in for the booking form. It shows exactly what Room Cards
 * handed over, so the sheet and selection flows can be checked on the phone.
 * Phase 2 replaces it with the real stepped form, holds and the overlap check.
 */
export function NewBookingStub({ prefill, onClose }: { prefill: BookingPrefill; onClose: () => void }) {
  useBackHandler(true, onClose);
  return (
    <div className="pt-safe pb-safe fixed inset-0 z-30 flex flex-col bg-background">
      <header className="flex min-h-touch items-center justify-between border-b px-4">
        <h1 className="text-lg font-bold">{prefill.isReservation ? 'New reservation' : 'New check-in'}</h1>
        <button type="button" onClick={onClose} aria-label="Close" className="flex h-12 w-12 items-center justify-center rounded-full active:bg-secondary">
          <X size={22} />
        </button>
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <div className="overflow-hidden rounded-xl border bg-card">
          <Row label="Type">{prefill.isReservation ? 'Reservation' : 'Check-in'}</Row>
          <Row label="Date">{formatDayLabel(prefill.date)}</Row>
          <Row label={prefill.roomNos.length === 1 ? 'Room' : 'Rooms'}>{prefill.roomNos.join(', ')}</Row>
        </div>
        <Notice>The booking form arrives in Phase 2. Nothing has been saved.</Notice>
      </div>
      <div className="p-4">
        <Button variant="outline" className="w-full" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}
