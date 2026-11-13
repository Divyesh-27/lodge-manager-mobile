import { Phone } from 'lucide-react';
import type { MobileBooking, MobileHistoryRecord } from '@/data/mappers';
import { billLabel } from '@/data/mappers';
import { formatRupees, timeOf } from '@/lib/format';
import { getCheckoutDayStr, normalizeToDayStr } from '@/utils/availabilityUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { Notice, Row, Sheet, StatusPill } from './ui';

export function BookingDetailsSheet({
  booking,
  fromHistory,
  onClose,
}: {
  booking: (MobileBooking | MobileHistoryRecord) | null;
  fromHistory?: boolean;
  onClose: () => void;
}) {
  const b = booking;
  const state = !b ? 'free' : fromHistory ? 'occupied' : b.isReservation ? 'reserved' : 'occupied';
  const inDay = b ? normalizeToDayStr(b.checkIn) : '';
  const outDay = b ? getCheckoutDayStr(b.checkIn, b.days || 1) : '';
  const advance = b ? (b.advancePayments?.length ? b.advancePayments.reduce((s, p) => s + (Number(p.amount) || 0), 0) : b.advance) : 0;
  const tel = (b?.mobile ?? '').replace(/[^\d+]/g, '');

  return (
    <Sheet open={!!b} onClose={onClose} title={b?.guestName ?? ''}>
      {b && (
        <>
          <div className="flex items-center justify-between">
            <StatusPill state={fromHistory ? 'occupied' : state} />
            <span className="text-sm text-muted-foreground">
              {fromHistory ? 'Checked out' : b.isReservation ? 'Reservation' : 'Checked in'}
              {billLabel(b) ? ` · Bill ${billLabel(b)}` : ''}
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border bg-card">
            <Row label="Rooms">{b.roomNos.join(', ') || '-'}</Row>
            <Row label="Check-in">
              {formatDayLabel(inDay)}
              {timeOf(b.checkIn) ? ` ${timeOf(b.checkIn)}` : ''}
            </Row>
            <Row label="Nights">
              {b.days} · until {formatDayLabel(outDay)}
            </Row>
            <Row label="Persons">
              {b.persons}
              {b.otherPersons ? ` (${b.otherPersons})` : ''}
            </Row>
            <Row label="Mobile">{b.mobile || '-'}</Row>
            <Row label="Address">{b.address || '-'}</Row>
            {(b.coming || b.going) && (
              <Row label="Travel">
                {b.coming || '-'} → {b.going || '-'}
              </Row>
            )}
            {b.identityProofType && <Row label="ID proof">{b.identityProofType}</Row>}
            {b.carNo && <Row label="Vehicle">{[b.carNo, b.carModel].filter(Boolean).join(' · ')}</Row>}
            <Row label="Advance paid">
              {formatRupees(advance)}
              {b.payMode ? ` (${b.payMode})` : ''}
            </Row>
            {fromHistory && 'finalAmount' in b && <Row label="Final bill">{formatRupees(b.finalAmount)}</Row>}
            {b.idPending && <Row label="ID photo">Pending on the desktop</Row>}
          </div>

          {tel && (
            <a
              href={`tel:${tel}`}
              className="flex min-h-[56px] items-center justify-center gap-2 rounded-lg bg-accent text-base font-semibold text-accent-foreground active:opacity-90"
            >
              <Phone size={20} aria-hidden /> Call {b.mobile}
            </a>
          )}

          <Notice>Edit, add advance, convert, cancel and billing arrive in Phase 2 and 4.</Notice>
        </>
      )}
    </Sheet>
  );
}
