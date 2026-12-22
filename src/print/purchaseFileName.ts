import type { InventoryPurchase } from '@/utils/purchaseUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';

export const purchaseFileName = (p: Pick<InventoryPurchase, 'bill_date' | 'shop'>) =>
  `Purchase-${formatDayLabel(p.bill_date)}-${p.shop.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'bill'}.pdf`;
