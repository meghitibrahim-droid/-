import JsBarcode from 'jsbarcode';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { NotebookCodeFormat, SchoolSettings, Student } from '../types/school';

export interface PdfGenerationProgress {
  currentPage: number;
  totalPages: number;
}

export interface GeneratedPdfResult {
  blob: Blob;
  file: File;
  fileName: string;
  pageCount: number;
}

const A4_CANVAS_W = 1654; // ~200 DPI A4 Portrait width
const A4_CANVAS_H = 2339; // ~200 DPI A4 Portrait height
const PAGE_MARGIN = 66;
const GRID_GAP = 28;
const COLS = 2;
const ROWS = 4;
const CARDS_PER_PAGE = COLS * ROWS; // 8 cards per A4 page (2 per row)

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ت';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0] || ''}${parts[1][0] || ''}`;
}

function fitTextWithEllipsis(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

async function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (!src || !src.trim()) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function renderBarcodeCanvas(value: string): HTMLCanvasElement | null {
  if (!value) return null;
  const barcodeCanvas = document.createElement('canvas');
  try {
    JsBarcode(barcodeCanvas, value, {
      format: 'CODE128',
      lineColor: '#0f172a',
      background: '#f8fafc',
      width: 2.8,
      height: 102,
      displayValue: true,
      fontSize: 24,
      font: 'IBM Plex Mono, monospace',
      textMargin: 6,
      margin: 6,
    });
    return barcodeCanvas;
  } catch {
    return null;
  }
}

async function renderQrCanvas(value: string, sizePx: number): Promise<HTMLCanvasElement | null> {
  if (!value) return null;
  const qrCanvas = document.createElement('canvas');
  try {
    await QRCode.toCanvas(qrCanvas, value, {
      width: sizePx,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });
    return qrCanvas;
  } catch {
    return null;
  }
}

function drawRtlLabelValue(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  rightX: number,
  y: number,
  maxWidth: number,
  options?: { valueFont?: string; labelFont?: string; boldValue?: boolean; ltrValue?: boolean },
) {
  const labelFont = options?.labelFont || '400 22px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  const valueFont =
    options?.valueFont ||
    `${options?.boldValue ? '700' : '600'} 22px "IBM Plex Sans Arabic", "Cairo", sans-serif`;

  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';

  ctx.font = labelFont;
  ctx.fillStyle = '#64748b';
  const labelW = ctx.measureText(label).width;
  ctx.fillText(label, rightX, y);

  const availForVal = Math.max(40, maxWidth - labelW - 6);
  ctx.font = valueFont;
  ctx.fillStyle = '#0f172a';
  const fittedVal = fitTextWithEllipsis(ctx, value, availForVal);

  if (options?.ltrValue) {
    // Draw LTR value safely right-adjacent to the Arabic label
    const valW = ctx.measureText(fittedVal).width;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(fittedVal, rightX - labelW - 6 - valW, y);
  } else {
    ctx.fillText(fittedVal, rightX - labelW - 6, y);
  }
  ctx.restore();
}

async function drawStickerCard(
  ctx: CanvasRenderingContext2D,
  stu: Student,
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>,
  x: number,
  y: number,
  w: number,
  h: number,
  codeFormat: NotebookCodeFormat = 'barcode',
) {
  const pad = 26;

  // Card background & dashed cut border
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.setLineDash([10, 7]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#2dd4bf';
  ctx.stroke();
  ctx.restore();

  // Header right text
  const headerRightX = x + w - pad;
  const headerLeftX = x + pad;
  const badgeW = 166;
  const badgeH = 44;

  // Header left badge: دفتر المراسلة
  ctx.save();
  roundRectPath(ctx, headerLeftX, y + 22, badgeW, badgeH, 10);
  ctx.fillStyle = '#f0fdfa';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#99f6e4';
  ctx.stroke();
  ctx.direction = 'rtl';
  ctx.font = '700 18px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#0f766e';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `دفتر المراسلة (${codeFormat === 'qr' ? 'QR' : 'كود بار'})`,
    headerLeftX + badgeW / 2,
    y + 22 + badgeH / 2 + 1,
  );
  ctx.restore();

  // Header right ministry + school
  const maxHeaderTextW = w - pad * 2 - badgeW - 18;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';

  ctx.font = '500 18px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#64748b';
  const ministryLine = fitTextWithEllipsis(
    ctx,
    'الجمهورية الجزائرية الديمقراطية الشعبية · وزارة التربية الوطنية',
    maxHeaderTextW,
  );
  ctx.fillText(ministryLine, headerRightX, y + 20);

  ctx.font = '700 23px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#0f172a';
  const schoolLine = fitTextWithEllipsis(
    ctx,
    `${school.schoolName} — ${school.municipality}`,
    maxHeaderTextW,
  );
  ctx.fillText(schoolLine, headerRightX, y + 48);
  ctx.restore();

  // Hairline divider under header
  const dividerY = y + 92;
  ctx.save();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + pad, dividerY);
  ctx.lineTo(x + w - pad, dividerY);
  ctx.stroke();
  ctx.restore();

  // Middle section: Student avatar on the right + details grid on the left
  const bodyTop = dividerY + 18;
  const avatarSize = 152;
  const avatarX = x + w - pad - avatarSize;
  const avatarY = bodyTop;

  const photoImg = await loadImageSafe(stu.photoUrl);
  ctx.save();
  roundRectPath(ctx, avatarX, avatarY, avatarSize, avatarSize, 18);
  if (photoImg) {
    ctx.clip();
    const minSide = Math.min(photoImg.width, photoImg.height);
    const sx = Math.max(0, (photoImg.width - minSide) / 2);
    const sy = Math.max(0, (photoImg.height - minSide) / 2);
    ctx.drawImage(photoImg, sx, sy, minSide, minSide, avatarX, avatarY, avatarSize, avatarSize);
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, avatarX, avatarY, avatarSize, avatarSize, 18);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2e8f0';
    ctx.stroke();
    ctx.restore();
  } else {
    const isFemale = stu.gender === 'أنثى';
    ctx.fillStyle = isFemale ? '#eef2ff' : '#f1f5f9';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isFemale ? '#c7d2fe' : '#cbd5e1';
    ctx.stroke();
    ctx.font = '700 44px "Cairo", "IBM Plex Sans Arabic", sans-serif';
    ctx.fillStyle = isFemale ? '#3730a3' : '#334155';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getInitials(stu.fullName), avatarX + avatarSize / 2, avatarY + avatarSize / 2 + 2);
    ctx.restore();
  }

  // Details Grid to the left of avatar
  const infoRightX = avatarX - 22;
  const infoLeftX = x + pad;
  const infoTotalW = infoRightX - infoLeftX;
  const halfW = (infoTotalW - 14) / 2;
  const leftColRightX = infoLeftX + halfW;

  // Row 1: Full Name
  drawRtlLabelValue(ctx, 'التلميذ(ة): ', stu.fullName, infoRightX, bodyTop + 20, infoTotalW, {
    boldValue: true,
    valueFont: '700 24px "Cairo", "IBM Plex Sans Arabic", sans-serif',
  });

  // Row 2: Class + Academic Year
  drawRtlLabelValue(ctx, 'القسم: ', stu.className, infoRightX, bodyTop + 62, halfW, {
    boldValue: true,
  });
  drawRtlLabelValue(ctx, 'السنة: ', school.academicYear, leftColRightX, bodyTop + 62, halfW, {
    valueFont: '500 20px "IBM Plex Mono", monospace',
    ltrValue: true,
  });

  // Row 3: Enrollment Number
  drawRtlLabelValue(
    ctx,
    'رقم القيد: ',
    stu.enrollmentNumber || '—',
    infoRightX,
    bodyTop + 102,
    infoTotalW,
    {
      valueFont: '500 20px "IBM Plex Mono", monospace',
      ltrValue: Boolean(stu.enrollmentNumber),
    },
  );

  // Row 4: Parent Phone
  drawRtlLabelValue(
    ctx,
    'هاتف الولي: ',
    stu.parentPhone || '—',
    infoRightX,
    bodyTop + 142,
    infoTotalW,
    {
      valueFont: '600 21px "IBM Plex Mono", monospace',
      ltrValue: Boolean(stu.parentPhone),
    },
  );

  // Bottom Barcode OR QR Container (exclusively the selected format)
  const barcodeBoxY = bodyTop + avatarSize + 20;
  const barcodeBoxH = y + h - pad - barcodeBoxY;
  const barcodeBoxW = w - pad * 2;

  ctx.save();
  roundRectPath(ctx, x + pad, barcodeBoxY, barcodeBoxW, barcodeBoxH, 12);
  ctx.fillStyle = codeFormat === 'qr' ? '#f0fdfa' : '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = codeFormat === 'qr' ? '#99f6e4' : '#e2e8f0';
  ctx.stroke();
  ctx.restore();

  if (codeFormat === 'barcode') {
    const bcCanvas = renderBarcodeCanvas(stu.barcode);
    if (bcCanvas) {
      const maxBcW = Math.max(200, barcodeBoxW - 36);
      const maxBcH = barcodeBoxH - 14;
      const scale = Math.min(maxBcW / bcCanvas.width, maxBcH / bcCanvas.height);
      const drawW = bcCanvas.width * scale;
      const drawH = bcCanvas.height * scale;
      const drawX = x + pad + (barcodeBoxW - drawW) / 2;
      const drawY = barcodeBoxY + (barcodeBoxH - drawH) / 2;
      ctx.drawImage(bcCanvas, drawX, drawY, drawW, drawH);
    }
  } else {
    const qrBoxSize = Math.max(96, barcodeBoxH - 16);
    const qrCanvas = await renderQrCanvas(stu.barcode, qrBoxSize);
    const qrPad = 18;
    if (qrCanvas) {
      const qrX = x + pad + qrPad;
      const qrY = barcodeBoxY + (barcodeBoxH - qrBoxSize) / 2;
      ctx.save();
      roundRectPath(ctx, qrX - 5, qrY - 5, qrBoxSize + 10, qrBoxSize + 10, 10);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#99f6e4';
      ctx.stroke();
      ctx.restore();
      ctx.drawImage(qrCanvas, qrX, qrY, qrBoxSize, qrBoxSize);

      // Clean RTL info beside QR Code
      const textRightX = x + pad + barcodeBoxW - 22;
      ctx.save();
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = '700 20px "Cairo", "IBM Plex Sans Arabic", sans-serif';
      ctx.fillStyle = '#0f766e';
      ctx.fillText('رمز QR السريع لدفتر المراسلة', textRightX, barcodeBoxY + barcodeBoxH * 0.28);

      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.font = '700 24px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(stu.barcode, textRightX, barcodeBoxY + barcodeBoxH * 0.56);

      ctx.direction = 'rtl';
      ctx.font = '500 17px "IBM Plex Sans Arabic", "Cairo", sans-serif';
      ctx.fillStyle = '#475569';
      ctx.fillText('امسح رمز QR لتسجيل الحضور مباشرة', textRightX, barcodeBoxY + barcodeBoxH * 0.8);
      ctx.restore();
    }
  }
}

export function buildBarcodePdfFilename(
  students: Student[],
  codeFormat: NotebookCodeFormat = 'barcode',
): string {
  const prefix = codeFormat === 'qr' ? 'QR' : 'كود-بار';
  if (students.length === 1) {
    const safeName = students[0].fullName.replace(/[\\/:*?"<>|]/g, '').trim();
    return `${prefix}-${safeName}-${students[0].className}.pdf`;
  }
  const uniqueClasses = Array.from(new Set(students.map((s) => s.className)));
  if (uniqueClasses.length === 1) {
    return `ملصقات-${prefix}-قسم-${uniqueClasses[0]}.pdf`;
  }
  return `ملصقات-${prefix}-${students.length}-تلميذ.pdf`;
}

export async function generateBarcodeCardsPdf(
  students: Student[],
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>,
  onProgress?: (progress: PdfGenerationProgress) => void,
  codeFormat: NotebookCodeFormat = 'barcode',
): Promise<GeneratedPdfResult> {
  if (students.length === 0) {
    throw new Error('لا يوجد تلاميذ محددون لتصدير ملصقات PDF.');
  }

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed cleanly even if fonts API rejects
    }
  }

  const totalPages = Math.ceil(students.length / CARDS_PER_PAGE);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = A4_CANVAS_W;
  pageCanvas.height = A4_CANVAS_H;
  const ctx = pageCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة لوحة الرسم لإنشاء ملف PDF على هذا المتصفح.');
  }

  const cardW = (A4_CANVAS_W - PAGE_MARGIN * 2 - GRID_GAP * (COLS - 1)) / COLS;
  const cardH = (A4_CANVAS_H - PAGE_MARGIN * 2 - GRID_GAP * (ROWS - 1)) / ROWS;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    onProgress?.({ currentPage: pageIdx + 1, totalPages });

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, A4_CANVAS_W, A4_CANVAS_H);

    const start = pageIdx * CARDS_PER_PAGE;
    const pageStudents = students.slice(start, start + CARDS_PER_PAGE);

    for (let i = 0; i < pageStudents.length; i += 1) {
      const row = Math.floor(i / COLS);
      // RTL visual grid: first card sits in the right column, second in the left column
      const visualCol = COLS - 1 - (i % COLS);
      const x = PAGE_MARGIN + visualCol * (cardW + GRID_GAP);
      const y = PAGE_MARGIN + row * (cardH + GRID_GAP);
      await drawStickerCard(ctx, pageStudents[i], school, x, y, cardW, cardH, codeFormat);
    }

    if (pageIdx > 0) {
      pdf.addPage('a4', 'portrait');
    }

    // PNG keeps Code128 black bars and QR modules 100% sharp without JPEG compression artifacts
    const pageDataUrl = pageCanvas.toDataURL('image/png');
    pdf.addImage(pageDataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');

    // Yield briefly between pages to keep mobile UI responsive
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }

  const fileName = buildBarcodePdfFilename(students, codeFormat);
  const blob = pdf.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });

  return {
    blob,
    file,
    fileName,
    pageCount: totalPages,
  };
}

export function triggerPdfDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export async function shareOrDownloadPdf(
  result: GeneratedPdfResult,
  schoolName: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };

  if (typeof nav.share === 'function') {
    const shareData: ShareData = {
      files: [result.file],
      title: 'ملصقات كود بار دفتر المراسلة',
      text: `${schoolName} — ملف PDF لملصقات كود بار دفتر المراسلة`,
    };
    const canShareFiles =
      typeof nav.canShare === 'function' ? nav.canShare({ files: [result.file] }) : true;

    if (canShareFiles) {
      try {
        await nav.share(shareData);
        return 'shared';
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return 'cancelled';
        }
        // Fallback cleanly to direct download if browser rejects share
      }
    }
  }

  triggerPdfDownload(result.blob, result.fileName);
  return 'downloaded';
}
