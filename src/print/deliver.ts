import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import interRegularUrl from './assets/Inter-Regular.ttf?url';
import interBoldUrl from './assets/Inter-Bold.ttf?url';
import logoUrl from './assets/mauli-logo.png?url';
import { receiptFileName, type AdvanceReceipt } from './advanceReceipt';
import { billFileName, renderBillPdf, type BillDoc } from './billPdf';
import { arrayBufferToBase64, type PdfAssets } from './pdfKit';
import { purchaseFileName } from './purchaseFileName';
import { renderAdvanceReceiptPdf } from './receiptPdf';

/**
 * Getting a receipt PDF off the phone:
 * - WhatsApp to the guest (primary, 8 Dec 2026): opens the guest's own chat
 *   with the PDF attached; the desk taps Send. Falls back to the share sheet
 *   when WhatsApp is not installed.
 * - Share: Android's share sheet (WhatsApp, Gmail, Drive, ...).
 * - Print (secondary): Android's print dialog (PdfPrint, a small native
 *   plugin in MainActivity), for a Wi-Fi printer or "Save as PDF".
 * Nothing is printed or sent without the user tapping a button.
 */

interface PdfPrintPlugin {
  print(options: { path: string; jobName: string }): Promise<void>;
  whatsAppStatus(): Promise<{ installed: boolean }>;
  sendWhatsApp(options: { phone: string; text: string; path?: string }): Promise<void>;
}
const PdfPrint = registerPlugin<PdfPrintPlugin>('PdfPrint');

let assetsPromise: Promise<PdfAssets> | null = null;

async function fetchBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status}).`);
  return arrayBufferToBase64(await res.arrayBuffer());
}

function loadAssets(): Promise<PdfAssets> {
  assetsPromise ??= Promise.all([fetchBase64(interRegularUrl), fetchBase64(interBoldUrl), fetchBase64(logoUrl).catch(() => null)])
    .then(([interRegular, interBold, logo]) => ({ interRegular, interBold, logoPng: logo ? `data:image/png;base64,${logo}` : null }))
    .catch((e) => {
      assetsPromise = null; // let the next tap retry
      throw e;
    });
  return assetsPromise;
}

/** One PDF the phone can hand over: its file name, a title for the share sheet, and how to draw it. */
export interface PdfJob {
  fileName: string;
  title: string;
  render: (assets: PdfAssets) => Promise<ArrayBuffer>;
}

export const receiptJob = (r: AdvanceReceipt): PdfJob => ({
  fileName: receiptFileName(r.receiptId),
  title: `Advance receipt ${r.receiptId}`,
  render: (a) => renderAdvanceReceiptPdf(r, a),
});

export const billJob = (bill: BillDoc): PdfJob => ({
  fileName: billFileName(bill.billNo),
  title: `Bill ${bill.billNo}`,
  render: (a) => renderBillPdf(bill, a),
});

export const salarySlipJob = (slip: import('@/data/staffPayout').ShortSlip): PdfJob => ({
  fileName: `Salary-slip-${slip.name.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '-') || 'staff'}-${slip.from}.pdf`,
  title: `Salary slip ${slip.name}`,
  render: async (a) => (await import('./salarySlipPdf')).renderSalarySlipPdf(slip, a),
});

/** A purchase bill (details and photos) as a PDF. */
export const purchaseJob = (p: import('@/utils/purchaseUtils').InventoryPurchase, photos: string[]): PdfJob => ({
  fileName: purchaseFileName(p),
  title: `Purchase ${p.shop || 'bill'}`,
  render: async (a) => (await import('./purchasePdf')).renderPurchasePdf(p, photos, a),
});

/** Opens WhatsApp with the PDF attached; the person picks the chat there. */
export async function pdfToWhatsApp(job: PdfJob, text: string): Promise<void> {
  if (!(await canWhatsApp())) return sharePdf(job);
  const { fileName, buf } = await makePdf(job);
  await PdfPrint.sendWhatsApp({ phone: '', text, path: await writeToCache(fileName, buf) });
}

/** Sends the PDF to the lodge PC's printer (18 Dec 2026). Returns the print job id to follow. */
export async function printAtLodge(job: PdfJob, kind: import('@/sync/cloud').PrintKind): Promise<string> {
  const { sendPrintJob } = await import('@/sync/cloud');
  const { getLocalDb } = await import('@/db');
  const { fileName, buf } = await makePdf(job);
  return sendPrintJob({ kind, title: job.title, fileName, pdf: buf, from: 'Phone', device: (await getLocalDb()).deviceId });
}

async function makePdf(job: PdfJob) {
  return { fileName: job.fileName, buf: await job.render(await loadAssets()) };
}

/** Writes the PDF to the app's cache (cleared by Android when space runs low) and returns its file:// uri. */
async function writeToCache(fileName: string, buf: ArrayBuffer): Promise<string> {
  const { uri } = await Filesystem.writeFile({
    path: `receipts/${fileName}`,
    data: arrayBufferToBase64(buf),
    directory: Directory.Cache,
    recursive: true,
  });
  return uri;
}

const isCancel = (e: unknown) => /cancel/i.test(e instanceof Error ? e.message : String(e));

export async function sharePdf(job: PdfJob): Promise<void> {
  const { fileName, buf } = await makePdf(job);
  if (Capacitor.isNativePlatform()) {
    const uri = await writeToCache(fileName, buf);
    try {
      await Share.share({ title: job.title, files: [uri], dialogTitle: `Share ${job.title.toLowerCase()}` });
    } catch (e) {
      if (!isCancel(e)) throw e; // closing the share sheet is not an error
    }
    return;
  }
  // Browser (npm run dev): Web Share with the file where supported, else a download.
  const file = new File([buf], fileName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    }
    return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export async function printPdf(job: PdfJob): Promise<void> {
  const { fileName, buf } = await makePdf(job);
  if (Capacitor.isNativePlatform()) {
    const uri = await writeToCache(fileName, buf);
    await PdfPrint.print({ path: uri, jobName: fileName.replace(/\.pdf$/, '') });
    return;
  }
  // Browser: open the PDF; its viewer has a print button.
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/pdf' }));
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** True when WhatsApp can open a guest's chat on this device. */
export async function canWhatsApp(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    return (await PdfPrint.whatsAppStatus()).installed;
  } catch {
    return false;
  }
}

/**
 * Sends the PDF file itself to the guest's own WhatsApp chat; the desk taps
 * Send. The owner wants the real PDF, not a link (14 Dec 2026), so the 13 Dec
 * link version was taken out. WhatsApp opens the chat straight away when the
 * number is saved or has chatted before (a reserve link counts); for a brand
 * new number it may show its own chat list instead, and the desk picks the
 * guest there. Without WhatsApp it falls back to the share sheet.
 * `phone` is from whatsAppNumber().
 */
export async function sendPdfOnWhatsApp(job: PdfJob, phone: string, text: string): Promise<void> {
  if (!(await canWhatsApp())) return sharePdf(job);
  const { fileName, buf } = await makePdf(job);
  const uri = await writeToCache(fileName, buf);
  await PdfPrint.sendWhatsApp({ phone, text, path: uri });
}

/** Opens WhatsApp on the guest's chat with a message (a form link). */
export async function sendTextOnWhatsApp(phone: string, text: string): Promise<void> {
  if (Capacitor.isNativePlatform() && (await canWhatsApp())) return PdfPrint.sendWhatsApp({ phone, text });
  window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank');
}

/** Shares a message through any app (no WhatsApp, or no usable number). */
export async function shareText(text: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Share.share({ text });
    return;
  }
  if (navigator.share) {
    try {
      await navigator.share({ text });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    }
    return;
  }
  await navigator.clipboard?.writeText(text);
}

export const shareReceipt = (r: AdvanceReceipt) => sharePdf(receiptJob(r));
export const printReceipt = (r: AdvanceReceipt) => printPdf(receiptJob(r));
