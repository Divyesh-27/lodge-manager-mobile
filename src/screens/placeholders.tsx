import { Placeholder } from '@/components/Placeholder';
import { formatDayLabel, todayStr } from '@/utils/roomDayStatus';

const LEGEND = [
  { label: 'Free', cls: 'bg-status-available' },
  { label: 'Reserved', cls: 'bg-status-reserved' },
  { label: 'Occupied', cls: 'bg-status-occupied' },
  { label: 'Cleaning', cls: 'bg-status-cleaning' },
  { label: 'Maintenance', cls: 'bg-status-maintenance' },
];

export function DashboardScreen() {
  return (
    <Placeholder title="Dashboard" phase={1}>
      <div className="rounded-xl border bg-card p-4">
        <p className="text-sm text-muted-foreground">Today</p>
        <p className="text-2xl font-bold">{formatDayLabel(todayStr())}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {LEGEND.map((s) => (
          <div key={s.label} className="flex min-h-touch items-center gap-3 rounded-xl border bg-card px-4">
            <span className={`h-4 w-4 rounded-full ${s.cls}`} aria-hidden />
            <span className="text-sm font-medium">{s.label}</span>
          </div>
        ))}
      </div>
    </Placeholder>
  );
}

export const RoomCardsScreen = () => <Placeholder title="Room Cards" phase={1} />;
export const CalendarScreen = () => <Placeholder title="Calendar" phase={1} />;
export const BookingsScreen = () => <Placeholder title="Bookings" phase={1} />;
export const StaffScreen = () => <Placeholder title="Staff" phase={3} />;
