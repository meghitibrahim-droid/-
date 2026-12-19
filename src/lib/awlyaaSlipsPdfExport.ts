import { jsPDF } from 'jspdf';
import type { AwlyaaSlipItem, SchoolSettings } from '../types/school';
import {
  shareOrDownloadPdf,
  triggerPdfDownload,
  type GeneratedPdfResult,
  type PdfGenerationProgress,
} from './barcodePdfExport';

export { shareOrDownloadPdf, triggerPdfDownload };

const A4_CANVAS_W = 1654; // ~200 DPI A4 Portrait
const A4_CANVAS_H = 2339;
const PAGE_MARGIN = 64;
const GRID_GAP = 26;
const COLS = 2;
const ROWS = 4;
const SLIPS_PER_PAGE = COLS * ROWS; // 8 slips per A4 page (2 per row)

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

function drawRtlField(
  ctx: CanvasRenderingContext2D,
  label: string,
  value: string,
  rightX: number,
  y: number,
  maxWidth: number,
  options?: { ltrValue?: boolean; boldValue?: boolean; valueFont?: string; valueColor?: string },
) {
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';

  ctx.font = '500 20px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#64748b';
  const labelW = ctx.measureText(label).width;
  ctx.fillText(label, rightX, y);

  const availW = Math.max(40, maxWidth - labelW - 6);
  ctx.font =
    options?.valueFont ||
    `${options?.boldValue ? '700' : '600'} 21px "IBM Plex Sans Arabic", "Cairo", sans-serif`;
  ctx.fillStyle = options?.valueColor || '#0f172a';
  const fitted = fitTextWithEllipsis(ctx, value, availW);

  if (options?.ltrValue) {
    const valW = ctx.measureText(fitted).width;
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillText(fitted, rightX - labelW - 6 - valW, y);
  } else {
    ctx.fillText(fitted, rightX - labelW - 6, y);
  }
  ctx.restore();
}

function drawSlipCard(
  ctx: CanvasRenderingContext2D,
  item: AwlyaaSlipItem,
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const pad = 26;

  // Outer card with dashed cut border
  ctx.save();
  roundRectPath(ctx, x, y, w, h, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.setLineDash([10, 7]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#94a3b8';
  ctx.stroke();
  ctx.restore();

  // Header left tag: قصاصة فضاء الأولياء
  const tagW = 198;
  const tagH = 42;
  const tagX = x + pad;
  const tagY = y + 20;

  ctx.save();
  roundRectPath(ctx, tagX, tagY, tagW, tagH, 10);
  ctx.fillStyle = '#eff6ff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#bfdbfe';
  ctx.stroke();
  ctx.direction = 'rtl';
  ctx.font = '700 18px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#1e3a8a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('قصاصة فضاء الأولياء', tagX + tagW / 2, tagY + tagH / 2 + 1);
  ctx.restore();

  // Header right school info
  const headerRightX = x + w - pad;
  const maxHeaderW = w - pad * 2 - tagW - 14;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';

  ctx.font = '500 17px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.fillText(
    fitTextWithEllipsis(ctx, 'وزارة التربية الوطنية · منصة فضاء الأولياء', maxHeaderW),
    headerRightX,
    y + 18,
  );

  ctx.font = '700 22px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(
    fitTextWithEllipsis(ctx, `${school.schoolName} — ${school.municipality}`, maxHeaderW),
    headerRightX,
    y + 44,
  );
  ctx.restore();

  // Header separator
  const dividerY = y + 84;
  ctx.save();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x + pad, dividerY);
  ctx.lineTo(x + w - pad, dividerY);
  ctx.stroke();
  ctx.restore();

  // Student info rows
  const contentRightX = x + w - pad;
  const contentW = w - pad * 2;
  const halfW = (contentW - 18) / 2;
  const leftColRightX = x + pad + halfW;

  const displayName = `${item.lastName} ${item.firstName === '—' ? '' : item.firstName}`.trim() || item.fullName;
  drawRtlField(ctx, 'التلميذ(ة): ', displayName, contentRightX, dividerY + 30, contentW, {
    boldValue: true,
    valueFont: '700 24px "Cairo", "IBM Plex Sans Arabic", sans-serif',
  });

  const classDisplay = item.className || 'خارج القائمة الحالية';
  drawRtlField(ctx, 'القسم / الفئة: ', classDisplay, contentRightX, dividerY + 70, halfW, {
    boldValue: true,
    valueColor: '#1e3a8a',
  });

  const secondaryRightVal = item.birthDate || item.nationalId || school.academicYear;
  const secondaryLabel = item.birthDate
    ? 'تاريخ الازدياد: '
    : item.nationalId
      ? 'رقم التعريف: '
      : 'السنة: ';
  drawRtlField(ctx, secondaryLabel, secondaryRightVal, leftColRightX, dividerY + 70, halfW, {
    ltrValue: true,
    valueFont: '500 19px "IBM Plex Mono", monospace',
  });

  // Credential Highlight Box
  const credBoxY = dividerY + 100;
  const credBoxH = 148;
  ctx.save();
  roundRectPath(ctx, x + pad, credBoxY, contentW, credBoxH, 12);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#cbd5e1';
  ctx.stroke();
  ctx.restore();

  // Email line inside box
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = '600 19px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('البريد الإلكتروني:', x + w - pad - 18, credBoxY + 32);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = '700 23px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(
    fitTextWithEllipsis(ctx, item.portalEmail || '—', contentW - 36),
    x + pad + 18,
    credBoxY + 66,
  );

  // Horizontal divider inside credential box
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + pad + 16, credBoxY + 90);
  ctx.lineTo(x + w - pad - 16, credBoxY + 90);
  ctx.stroke();

  // Password line inside box
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.font = '600 19px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('الرقم السري:', x + w - pad - 18, credBoxY + 119);

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = '700 24px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#1e3a8a';
  ctx.fillText(
    fitTextWithEllipsis(ctx, item.portalPassword || '—', contentW - 185),
    x + pad + 18,
    credBoxY + 119,
  );
  ctx.restore();

  // Bottom footer instructions
  const footerY = y + h - pad - 24;
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.font = '500 17px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#64748b';
  const extraParts: string[] = [];
  if (item.streamBranch) extraParts.push(`الشعبة: ${item.streamBranch}`);
  if (item.bemFeeStatus && item.bemFeeStatus !== 'غير معني') {
    extraParts.push(`حقوق BEM: ${item.bemFeeStatus}`);
  }
  const footerPrefix =
    extraParts.length > 0 ? extraParts.join(' · ') : 'للدخول والمتابعة عبر موقع فضاء الأولياء:';
  ctx.fillText(
    fitTextWithEllipsis(ctx, footerPrefix, contentW - 295),
    contentRightX,
    footerY,
  );

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.font = '600 18px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#1e40af';
  ctx.fillText('awlyaa.education.dz/login', x + pad, footerY);
  ctx.restore();
}

export function buildAwlyaaSlipsPdfFilename(items: AwlyaaSlipItem[]): string {
  if (items.length === 1) {
    const safeName = items[0].fullName.replace(/[\\/:*?"<>|]/g, '').trim();
    return `قصاصة-فضاء-الأولياء-${safeName}.pdf`;
  }
  const uniqueClasses = Array.from(new Set(items.map((x) => x.className).filter(Boolean)));
  if (uniqueClasses.length === 1) {
    return `قصاصات-فضاء-الأولياء-${uniqueClasses[0]}.pdf`;
  }
  return `قصاصات-فضاء-الأولياء-${items.length}-تلميذ.pdf`;
}

export async function generateAwlyaaSlipsPdf(
  items: AwlyaaSlipItem[],
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>,
  onProgress?: (progress: PdfGenerationProgress) => void,
): Promise<GeneratedPdfResult> {
  if (items.length === 0) {
    throw new Error('لا توجد حسابات صالحة لتصدير قصاصات فضاء الأولياء.');
  }

  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed cleanly even if fonts API rejects
    }
  }

  const totalPages = Math.ceil(items.length / SLIPS_PER_PAGE);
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

    const start = pageIdx * SLIPS_PER_PAGE;
    const pageItems = items.slice(start, start + SLIPS_PER_PAGE);

    for (let i = 0; i < pageItems.length; i += 1) {
      const row = Math.floor(i / COLS);
      // RTL visual grid: first slip on right column, second on left column
      const visualCol = COLS - 1 - (i % COLS);
      const x = PAGE_MARGIN + visualCol * (cardW + GRID_GAP);
      const y = PAGE_MARGIN + row * (cardH + GRID_GAP);
      drawSlipCard(ctx, pageItems[i], school, x, y, cardW, cardH);
    }

    if (pageIdx > 0) {
      pdf.addPage('a4', 'portrait');
    }

    const pageDataUrl = pageCanvas.toDataURL('image/png');
    pdf.addImage(pageDataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');

    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }

  const fileName = buildAwlyaaSlipsPdfFilename(items);
  const blob = pdf.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });

  return {
    blob,
    file,
    fileName,
    pageCount: totalPages,
  };
}
