import type { jsPDF as JsPDF } from 'jspdf';
import { HOTEL } from './advanceReceipt';

/**
 * Shared A4 set-up for the phone's PDFs (advance receipt, final bill): Inter
 * embedded (it has the ₹ sign; jsPDF's built-in fonts do not) and the hotel
 * header the desktop prints on both.
 */

export interface PdfAssets {
  /** Base64 TTF files. */
  interRegular: string;
  interBold: string;
  /** "data:image/png;base64,..." or null to leave the logo out. */
  logoPng: string | null;
}

export const PAGE_W = 210;
export const MARGIN = 18;
export const CONTENT_W = PAGE_W - MARGIN * 2;
export const PT = 0.3528; // mm per point
export const CENTER = PAGE_W / 2;

export interface Pdf {
  doc: JsPDF;
  /** Sets Inter at `size` pt, bold or not, black or grey (or a custom RGB). */
  font: (size: number, bold?: boolean, color?: 'black' | 'grey' | [number, number, number]) => void;
}

export async function newPdf(assets: PdfAssets, title: string): Promise<Pdf> {
  const { jsPDF } = await import('jspdf');
  const doc: JsPDF = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  doc.addFileToVFS('Inter-Regular.ttf', assets.interRegular);
  doc.addFont('Inter-Regular.ttf', 'Inter', 'normal');
  doc.addFileToVFS('Inter-Bold.ttf', assets.interBold);
  doc.addFont('Inter-Bold.ttf', 'Inter', 'bold');
  doc.setProperties({ title, creator: HOTEL.name });
  const font: Pdf['font'] = (size, bold = false, color = 'black') => {
    doc.setFont('Inter', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    if (color === 'black') doc.setTextColor(0);
    else if (color === 'grey') doc.setTextColor(85);
    else doc.setTextColor(color[0], color[1], color[2]);
  };
  return { doc, font };
}

/**
 * Logo, hotel name, proprietor, mobile, website, address and (optionally)
 * GSTIN, centred, as both desktop layouts start. Returns the y below it.
 */
export function drawHotelHeader(pdf: Pdf, assets: PdfAssets, o: { logoW: number; nameSize: number; gstin: string | null; y?: number }): number {
  const { doc, font } = pdf;
  let y = o.y ?? MARGIN;
  if (assets.logoPng) {
    const props = doc.getImageProperties(assets.logoPng);
    const h = (props.height / props.width) * o.logoW;
    doc.addImage(assets.logoPng, 'PNG', CENTER - o.logoW / 2, y, o.logoW, h);
    y += h + 3;
  }
  font(o.nameSize, true);
  y += o.nameSize * PT * 0.8;
  doc.text(HOTEL.name.toUpperCase(), CENTER, y, { align: 'center', maxWidth: CONTENT_W });
  const line = (text: string, size: number, grey = false) => {
    font(size, !grey, grey ? 'grey' : 'black');
    y += size * PT + 1.5;
    doc.text(text, CENTER, y, { align: 'center', maxWidth: CONTENT_W });
  };
  line(HOTEL.proprietor, 11);
  line(HOTEL.mobile, 11);
  line(HOTEL.website, 11);
  line(HOTEL.address, 10, true);
  if (o.gstin) line(`GSTIN: ${o.gstin}`, 11);
  return y;
}

/** "Label: value" with a bold label, left- or right-aligned at x. */
export function labelled(pdf: Pdf, label: string, value: string, x: number, y: number, align: 'left' | 'right', size = 11) {
  const { doc, font } = pdf;
  font(size, true);
  const lw = doc.getTextWidth(`${label} `);
  font(size);
  const vw = doc.getTextWidth(value);
  const start = align === 'left' ? x : x - lw - vw;
  font(size, true);
  doc.text(`${label} `, start, y);
  font(size);
  doc.text(value, start + lw, y);
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}
