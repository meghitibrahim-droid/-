import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import type { NotebookCodeFormat, Student } from '../types/school';

const STORAGE_KEY = 'school_notebook_code_format';

export function getSavedNotebookCodeFormat(): NotebookCodeFormat {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved === 'qr' ? 'qr' : 'barcode';
  } catch {
    return 'barcode';
  }
}

export function saveNotebookCodeFormat(format: NotebookCodeFormat): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, format);
  } catch {
    // Ignore storage quota / private mode failures
  }
}

function drawRoundedBox(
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

export async function renderStudentNotebookCodePng(
  student: Student,
  codeFormat: NotebookCodeFormat,
): Promise<{ blob: Blob; fileName: string; dataUrl: string }> {
  const canvas = document.createElement('canvas');
  canvas.width = codeFormat === 'qr' ? 560 : 680;
  canvas.height = codeFormat === 'qr' ? 420 : 340;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة لوحة الرسم لنسخ الرمز.');
  }

  // White crisp background for pasting on correspondence notebook or documents
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Dashed notebook sticker frame
  ctx.save();
  drawRoundedBox(ctx, 12, 12, canvas.width - 24, canvas.height - 24, 18);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0d9488';
  ctx.stroke();
  ctx.restore();

  // Top Aqua Header strip
  ctx.save();
  drawRoundedBox(ctx, 24, 24, canvas.width - 48, 66, 12);
  ctx.fillStyle = '#f0fdfa';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#99f6e4';
  ctx.stroke();
  ctx.restore();

  // Student Name & Class RTL
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = '700 22px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#0f172a';
  ctx.fillText(student.fullName, canvas.width - 42, 49, canvas.width - 210);

  ctx.font = '600 16px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillStyle = '#0f766e';
  ctx.fillText(`القسم: ${student.className} · دفتر المراسلة`, canvas.width - 42, 74, canvas.width - 210);
  ctx.restore();

  // Format Badge on left
  ctx.save();
  drawRoundedBox(ctx, 36, 36, 122, 42, 10);
  ctx.fillStyle = '#0f766e';
  ctx.fill();
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 15px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(codeFormat === 'qr' ? 'رمز QR' : 'كود بار', 36 + 61, 36 + 21);
  ctx.restore();

  if (codeFormat === 'barcode') {
    const bcCanvas = document.createElement('canvas');
    JsBarcode(bcCanvas, student.barcode, {
      format: 'CODE128',
      lineColor: '#0f172a',
      background: '#ffffff',
      width: 3.1,
      height: 120,
      displayValue: true,
      fontSize: 24,
      font: 'IBM Plex Mono, monospace',
      textMargin: 8,
      margin: 10,
    });

    const maxW = canvas.width - 72;
    const maxH = canvas.height - 130;
    const scale = Math.min(maxW / bcCanvas.width, maxH / bcCanvas.height);
    const drawW = bcCanvas.width * scale;
    const drawH = bcCanvas.height * scale;
    const drawX = (canvas.width - drawW) / 2;
    const drawY = 108 + (maxH - drawH) / 2;
    ctx.drawImage(bcCanvas, drawX, drawY, drawW, drawH);
  } else {
    const qrCanvas = document.createElement('canvas');
    const qrSize = 224;
    await QRCode.toCanvas(qrCanvas, student.barcode, {
      width: qrSize,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    const qrX = (canvas.width - qrSize) / 2;
    const qrY = 108;
    ctx.save();
    drawRoundedBox(ctx, qrX - 10, qrY - 6, qrSize + 20, qrSize + 12, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#cbd5e1';
    ctx.stroke();
    ctx.restore();

    ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

    ctx.save();
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 21px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(student.barcode, canvas.width / 2, qrY + qrSize + 32);

    ctx.direction = 'rtl';
    ctx.font = '600 14px "IBM Plex Sans Arabic", "Cairo", sans-serif';
    ctx.fillStyle = '#475569';
    ctx.fillText('يُلصق هذا الرمز على دفتر المراسلة للمسح السريع', canvas.width / 2, qrY + qrSize + 58);
    ctx.restore();
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('تعذر تحويل الرمز إلى صورة PNG.'));
    }, 'image/png');
  });

  const safeName = student.fullName.replace(/[\\/:*?"<>|]/g, '').trim() || student.barcode;
  const prefix = codeFormat === 'qr' ? 'QR' : 'كود-بار';
  const fileName = `${prefix}-${safeName}-${student.className}.png`;
  const dataUrl = canvas.toDataURL('image/png');

  return { blob, fileName, dataUrl };
}

export function triggerPngDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 12000);
}

export async function copyStudentCodeForNotebook(
  student: Student,
  codeFormat: NotebookCodeFormat,
): Promise<{ outcome: 'copied_image' | 'downloaded_png'; fileName: string }> {
  const { blob, fileName } = await renderStudentNotebookCodePng(student, codeFormat);

  try {
    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return { outcome: 'copied_image', fileName };
    }
  } catch {
    // Fall through cleanly to PNG download + text copy fallback
  }

  try {
    await navigator.clipboard?.writeText(student.barcode);
  } catch {
    // Ignore clipboard text fallback failure
  }

  triggerPngDownload(blob, fileName);
  return { outcome: 'downloaded_png', fileName };
}
