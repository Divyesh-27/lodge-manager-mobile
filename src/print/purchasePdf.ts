import type { jsPDF as JsPDF } from 'jspdf';
import { formatRupees } from '@/lib/format';
import type { InventoryPurchase } from '@/utils/purchaseUtils';
import { formatDayLabel } from '@/utils/roomDayStatus';
import { HOTEL } from './advanceReceipt';
import { PT, type PdfAssets } from './pdfKit';

/** A purchase bill for WhatsApp, laid out like Mauli Bhoj's: the details, then the bill photos (JPEG, base64). */
const W = 100;
const M = 6;

export function purchaseRows(p: InventoryPurchase): [string, string, boolean?][] {
  const rows: [string, string, boolean?][] = [
    ['Vendor', p.shop || '-', true],
    ['Date', formatDayLabel(p.bill_date)],
    ['Amount', p.amount ? formatRupees(p.amount) : '-', true],
    ['Payment', p.due ? 'Pay later (NOT PAID)' : p.paid_on ? `${p.payment_mode} · paid ${formatDayLabel(p.paid_on)}` : p.payment_mode, p.due],
  ];
  if (p.note) rows.push(['Note', p.note]);
  return rows;
}

export async function renderPurchasePdf(p: InventoryPurchase, photos: string[], assets: PdfAssets): Promise<ArrayBuffer> {
  const { jsPDF } = await import('jspdf');
  const make = (h: number): JsPDF => {
    const doc = new jsPDF({ unit: 'mm', format: [W, h], orientation: 'portrait', compress: true });
    doc.addFileToVFS('Inter-Regular.ttf', assets.interRegular);
    doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
    doc.addFileToVFS('Inter-Bold.ttf', assets.interBold);
    doc.addFont('Inter-Bold.ttf', 'Inter', 'bold');
    doc.setTextColor(0);
    return doc;
  };
  const draw = (doc: JsPDF): number => {
    let y = M;
    const font = (size: number, bold = false) => {
      doc.setFont('Inter', bold ? 'bold' : 'normal');
      doc.setFontSize(size);
    };
    const center = (text: string, size: number) => {
      font(size, true);
      for (const line of doc.splitTextToSize(text, W - 2 * M) as string[]) {
        y += size * PT + 1;
        doc.text(line, W / 2, y, { align: 'center' });
      }
    };
    const dash = () => {
      y += 2.2;
      doc.setLineDashPattern([1, 1], 0);
      doc.setLineWidth(0.2);
      doc.line(M, y, W - M, y);
      doc.setLineDashPattern([], 0);
      y += 1;
    };
    if (assets.logoPng) {
      const { width, height } = doc.getImageProperties(assets.logoPng);
      const h = 14;
      const w = Math.min(60, (h * width) / height);
      doc.addImage(assets.logoPng, 'PNG', (W - w) / 2, y, w, h);
      y += h;
    }
    center(HOTEL.name, 13);
    center('PURCHASE BILL', 10);
    dash();
    for (const [left, right, strong] of purchaseRows(p)) {
      const size = left === 'Amount' ? 12 : 10;
      font(size, !!strong);
      const lines = doc.splitTextToSize(right, W - 2 * M - 26) as string[];
      lines.forEach((line, i) => {
        y += size * PT + 1.6;
        if (i === 0) doc.text(left, M, y);
        doc.text(line, W - M, y, { align: 'right' });
      });
    }
    dash();
    for (const b64 of photos) {
      const data = `data:image/jpeg;base64,${b64}`;
      const { width, height } = doc.getImageProperties(data);
      const full = W - 2 * M;
      const h = Math.min((full * height) / width, 160);
      const w = Math.min(full, (h * width) / height);
      y += 3;
      doc.addImage(data, 'JPEG', (W - w) / 2, y, w, h);
      y += h;
    }
    return y + M;
  };
  const h = Math.max(W + 1, Math.ceil(draw(make(2000))));
  const doc = make(h);
  draw(doc);
  return doc.output('arraybuffer');
}
