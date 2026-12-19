import { jsPDF } from 'jspdf';
import {
  NOTICE_TYPE_LABELS,
  SESSION_LABELS,
  TYPE_LABELS,
  type AbsenceRecord,
  type NoticeSeverity,
  type SchoolSettings,
  type Student,
} from '../types/school';
import type { StudentEscalationInfo } from './absenceEscalation';
import { triggerPdfDownload, type GeneratedPdfResult } from './barcodePdfExport';

const A4_W = 1654; // ~200 DPI A4 Portrait width
const A4_H = 2339; // ~200 DPI A4 Portrait height
const MARGIN = 90;
const CONTENT_W = A4_W - MARGIN * 2;
const FONT_FAMILY = '"IBM Plex Sans Arabic", "Cairo", sans-serif';

async function waitForArabicFonts(): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // proceed with system fonts
    }
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawRtlText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options?: {
    align?: CanvasTextAlign;
    font?: string;
    color?: string;
    maxWidth?: number;
  },
): void {
  ctx.save();
  ctx.direction = 'rtl';
  ctx.textAlign = options?.align || 'right';
  ctx.textBaseline = 'top';
  ctx.font = options?.font || `400 28px ${FONT_FAMILY}`;
  ctx.fillStyle = options?.color || '#0f172a';
  if (options?.maxWidth) {
    ctx.fillText(text, x, y, options.maxWidth);
  } else {
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}

function wrapArabicParagraphs(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  font: string,
): string[] {
  ctx.save();
  ctx.font = font;
  const result: string[] = [];
  const paragraphs = rawText.split(/\r?\n/);

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      result.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        if (currentLine) result.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) result.push(currentLine);
  }

  ctx.restore();
  return result;
}

function drawOfficialHeader(
  ctx: CanvasRenderingContext2D,
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>,
  dateLabel: string,
): number {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, A4_W, A4_H);

  // Subtle top accent border
  ctx.fillStyle = '#0f766e';
  ctx.fillRect(0, 0, A4_W, 18);

  drawRtlText(ctx, 'الجمهورية الجزائرية الديمقراطية الشعبية', A4_W / 2, 54, {
    align: 'center',
    font: `700 32px ${FONT_FAMILY}`,
    color: '#0f172a',
  });
  drawRtlText(ctx, 'وزارة التربية الوطنية', A4_W / 2, 100, {
    align: 'center',
    font: `700 30px ${FONT_FAMILY}`,
    color: '#0f172a',
  });

  drawRtlText(ctx, `مديرية التربية لولاية ${school.wilaya}`, A4_W - MARGIN, 160, {
    align: 'right',
    font: `600 26px ${FONT_FAMILY}`,
    color: '#334155',
  });
  drawRtlText(ctx, `${school.schoolName} — ${school.municipality}`, A4_W - MARGIN, 200, {
    align: 'right',
    font: `700 28px ${FONT_FAMILY}`,
    color: '#0f172a',
  });

  drawRtlText(ctx, `السنة الدراسية: ${school.academicYear}`, MARGIN + 430, 160, {
    align: 'right',
    font: `600 26px ${FONT_FAMILY}`,
    color: '#334155',
  });
  drawRtlText(ctx, `التاريخ: ${dateLabel}`, MARGIN + 430, 200, {
    align: 'right',
    font: `600 26px ${FONT_FAMILY}`,
    color: '#0f766e',
  });

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(MARGIN, 258);
  ctx.lineTo(A4_W - MARGIN, 258);
  ctx.stroke();

  return 288;
}

export async function generateSingleNoticePdf(params: {
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  student?: Student;
  absence?: AbsenceRecord;
  noticeType: NoticeSeverity;
  message: string;
  unjustifiedDays: number;
  lastAbsenceDate?: string;
}): Promise<GeneratedPdfResult> {
  await waitForArabicFonts();

  const { school, student, absence, noticeType, message, unjustifiedDays, lastAbsenceDate } = params;
  const studentName = student?.fullName || absence?.studentName || '—';
  const className = student?.className || absence?.className || '—';
  const parentName = student?.parentName || absence?.parentName || 'ولي الأمر';
  const parentPhone = student?.parentPhone || absence?.parentPhone || 'غير مسجل';
  const nationalId = student?.nationalId || '—';
  const todayIso = new Date().toISOString().slice(0, 10);
  const docDate = absence?.date || lastAbsenceDate || todayIso;

  const canvas = document.createElement('canvas');
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر تهيئة صفحة PDF.');

  let y = drawOfficialHeader(ctx, school, todayIso);

  // Title banner
  const bannerColor =
    noticeType === 'struck_off'
      ? '#9f1239'
      : noticeType === 'summons'
        ? '#b91c1c'
        : noticeType === 'warning'
          ? '#c2410c'
          : '#0f766e';
  const bannerBg =
    noticeType === 'struck_off'
      ? '#fff1f2'
      : noticeType === 'summons'
        ? '#fef2f2'
        : noticeType === 'warning'
          ? '#fff7ed'
          : '#f0fdfa';

  roundRect(ctx, MARGIN, y, CONTENT_W, 130, 18);
  ctx.fillStyle = bannerBg;
  ctx.fill();
  ctx.strokeStyle = bannerColor;
  ctx.lineWidth = 4;
  ctx.stroke();

  drawRtlText(ctx, NOTICE_TYPE_LABELS[noticeType], A4_W / 2, y + 26, {
    align: 'center',
    font: `700 36px ${FONT_FAMILY}`,
    color: bannerColor,
    maxWidth: CONTENT_W - 60,
  });

  const subBanner =
    noticeType === 'summons'
      ? 'رسالة مضمونة مع وصل الاستلام — الأسبوع الثاني من الغياب غير المبرر'
      : noticeType === 'struck_off'
        ? 'وثيقة إدارية رسمية للشطب من القوائم الرسمية (تجاوز 32 يوماً غياباً غير مبرر)'
        : noticeType === 'warning'
          ? 'الإشعار الرسمي الثاني بعد أسبوع كامل من الغياب غير المبرر (7 أيام)'
          : 'الإشعار الرسمي الأول بعد 3 أيام غياب غير مبرر (يُرسل في اليوم الرابع)';
  drawRtlText(ctx, subBanner, A4_W / 2, y + 80, {
    align: 'center',
    font: `600 24px ${FONT_FAMILY}`,
    color: '#334155',
    maxWidth: CONTENT_W - 60,
  });

  y += 170;

  // Student info card
  roundRect(ctx, MARGIN, y, CONTENT_W, 290, 14);
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.stroke();

  const rightColX = A4_W - MARGIN - 40;
  const leftColX = A4_W / 2 - 20;
  const rowGap = 54;
  const rows: Array<Array<{ label: string; value: string }>> = [
    [
      { label: 'التلميذ(ة): ', value: studentName },
      { label: 'القسم: ', value: className },
    ],
    [
      { label: 'رقم التعريف: ', value: nationalId },
      { label: 'ولي الأمر: ', value: parentName },
    ],
    [
      { label: 'هاتف الولي: ', value: parentPhone },
      {
        label: 'مجموع الغيابات غير المبررة: ',
        value: `${unjustifiedDays} يوم`,
      },
    ],
    [
      {
        label: 'آخر تاريخ غياب: ',
        value: docDate,
      },
      {
        label: absence ? `الفترة (${TYPE_LABELS[absence.type]}): ` : 'الوضعية القانونية: ',
        value: absence
          ? SESSION_LABELS[absence.session]
          : noticeType === 'struck_off'
            ? 'مشطوب من القوائم الرسمية'
            : 'قيد المتابعة الإدارية',
      },
    ],
  ];

  rows.forEach((pair, rIdx) => {
    const ry = y + 34 + rIdx * rowGap;
    drawRtlText(ctx, `${pair[0].label}${pair[0].value}`, rightColX, ry, {
      align: 'right',
      font: `700 26px ${FONT_FAMILY}`,
      color: '#0f172a',
      maxWidth: CONTENT_W / 2 - 40,
    });
    drawRtlText(ctx, `${pair[1].label}${pair[1].value}`, leftColX, ry, {
      align: 'right',
      font: `700 26px ${FONT_FAMILY}`,
      color: '#0f172a',
      maxWidth: CONTENT_W / 2 - 40,
    });
  });

  y += 330;

  // Message body box
  const bodyFont = `500 30px ${FONT_FAMILY}`;
  const wrappedLines = wrapArabicParagraphs(ctx, message, CONTENT_W - 90, bodyFont);
  const lineH = 54;
  const bodyBoxH = Math.max(420, Math.min(760, wrappedLines.length * lineH + 90));

  roundRect(ctx, MARGIN, y, CONTENT_W, bodyBoxH, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.stroke();

  let ty = y + 42;
  for (const line of wrappedLines) {
    if (ty > y + bodyBoxH - 45) break;
    if (line === '') {
      ty += 22;
      continue;
    }
    drawRtlText(ctx, line, A4_W - MARGIN - 45, ty, {
      align: 'right',
      font: bodyFont,
      color: '#0f172a',
      maxWidth: CONTENT_W - 90,
    });
    ty += lineH;
  }

  y += bodyBoxH + 55;

  // Signatures block
  drawRtlText(ctx, 'مستشار(ة) التربية', A4_W - MARGIN - 200, y, {
    align: 'center',
    font: `700 28px ${FONT_FAMILY}`,
    color: '#0f172a',
  });
  drawRtlText(ctx, school.directorName || 'مدير المؤسسة', MARGIN + 220, y, {
    align: 'center',
    font: `700 28px ${FONT_FAMILY}`,
    color: '#0f172a',
  });
  drawRtlText(ctx, 'الإمضاء والختم', A4_W - MARGIN - 200, y + 125, {
    align: 'center',
    font: `400 24px ${FONT_FAMILY}`,
    color: '#64748b',
  });
  drawRtlText(ctx, 'الختم والتوقيع الرسمي', MARGIN + 220, y + 125, {
    align: 'center',
    font: `400 24px ${FONT_FAMILY}`,
    color: '#64748b',
  });

  // Footer tear-off slip (except struck off official decision where we put administrative tracking)
  const footerY = Math.max(y + 215, 1930);
  ctx.save();
  ctx.setLineDash([12, 10]);
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(MARGIN, footerY);
  ctx.lineTo(A4_W - MARGIN, footerY);
  ctx.stroke();
  ctx.restore();

  if (noticeType === 'struck_off') {
    drawRtlText(
      ctx,
      'ملاحظة إدارية: يُحفظ أصل هذا القرار في الملف المدرسي للتلميذ، وتُرسل نسخة إلى مديرية التربية (عند الاقتضاء) وولي الأمر.',
      A4_W - MARGIN,
      footerY + 34,
      { align: 'right', font: `600 23px ${FONT_FAMILY}`, color: '#475569', maxWidth: CONTENT_W },
    );
    drawRtlText(
      ctx,
      `حرر بـ ${school.municipality} بتاريخ: ${todayIso}`,
      A4_W - MARGIN,
      footerY + 94,
      { align: 'right', font: `600 24px ${FONT_FAMILY}`, color: '#0f172a' },
    );
  } else {
    drawRtlText(
      ctx,
      'قسيمة استلام وتبرير ولي الأمر (تُعاد إلى مكتب مستشار التربية مرفقة بدفتر المراسلة)',
      A4_W - MARGIN,
      footerY + 28,
      { align: 'right', font: `700 26px ${FONT_FAMILY}`, color: '#0f172a', maxWidth: CONTENT_W },
    );
    drawRtlText(
      ctx,
      `أنا الممضي أسفله السيد(ة): ..................................   ولي التلميذ(ة): ${studentName} (${className})`,
      A4_W - MARGIN,
      footerY + 86,
      { align: 'right', font: `500 24px ${FONT_FAMILY}`, color: '#334155', maxWidth: CONTENT_W },
    );
    drawRtlText(
      ctx,
      `أشهد أنني اطلعت على هذا الإشعار بتاريخ: ....../....../2026   وسبب الغياب هو: ..................................................`,
      A4_W - MARGIN,
      footerY + 144,
      { align: 'right', font: `500 24px ${FONT_FAMILY}`, color: '#334155', maxWidth: CONTENT_W },
    );
    drawRtlText(ctx, `إمضاء ولي الأمر: ..........................`, MARGIN + 340, footerY + 215, {
      align: 'right',
      font: `700 24px ${FONT_FAMILY}`,
      color: '#0f172a',
    });
  }

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');

  const safeSlug = studentName.replace(/[^\u0600-\u06FFa-zA-Z0-9]+/g, '_').slice(0, 32) || 'student';
  const fileName = `${noticeType}_${safeSlug}_${todayIso}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });
  return { blob, file, fileName, pageCount: 1 };
}

export async function generateStruckOffListPdf(params: {
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  items: StudentEscalationInfo[];
}): Promise<GeneratedPdfResult> {
  await waitForArabicFonts();

  const { school, items } = params;
  const todayIso = new Date().toISOString().slice(0, 10);
  const rowsPerPage = 16;
  const totalPages = Math.max(1, Math.ceil(items.length / rowsPerPage));

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Column widths sum to CONTENT_W = 1474
  const cols: Array<{ key: string; label: string; width: number; align: CanvasTextAlign }> = [
    { key: 'idx', label: '#', width: 70, align: 'center' },
    { key: 'name', label: 'اللقب والاسم', width: 344, align: 'right' },
    { key: 'cls', label: 'القسم', width: 120, align: 'center' },
    { key: 'nid', label: 'رقم التعريف', width: 230, align: 'center' },
    { key: 'days', label: 'أيام الغياب', width: 135, align: 'center' },
    { key: 'lastAbs', label: 'آخر غياب', width: 175, align: 'center' },
    { key: 'status', label: 'وضعية الشطب', width: 220, align: 'center' },
    { key: 'struckDate', label: 'تاريخ الشطب', width: 180, align: 'center' },
  ];

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('تعذر تهيئة صفحة PDF.');

    let y = drawOfficialHeader(ctx, school, todayIso);

    roundRect(ctx, MARGIN, y, CONTENT_W, 118, 16);
    ctx.fillStyle = '#fff1f2';
    ctx.fill();
    ctx.strokeStyle = '#9f1239';
    ctx.lineWidth = 4;
    ctx.stroke();

    drawRtlText(ctx, 'القائمة الرسمية للتلاميذ المشطوبين (32 يوماً فأكثر من الغياب غير المبرر)', A4_W / 2, y + 22, {
      align: 'center',
      font: `700 32px ${FONT_FAMILY}`,
      color: '#9f1239',
      maxWidth: CONTENT_W - 50,
    });
    drawRtlText(
      ctx,
      `إجمالي الحالات: ${items.length} تلميذ(ة)  ·  صفحة ${pageIdx + 1} من ${totalPages}`,
      A4_W / 2,
      y + 72,
      { align: 'center', font: `600 24px ${FONT_FAMILY}`, color: '#334155' },
    );

    y += 150;

    // Table header (RTL right-to-left)
    const headerH = 68;
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(MARGIN, y, CONTENT_W, headerH);

    let cursorRight = A4_W - MARGIN;
    for (const col of cols) {
      const colLeft = cursorRight - col.width;
      const textX = col.align === 'center' ? colLeft + col.width / 2 : cursorRight - 14;
      drawRtlText(ctx, col.label, textX, y + 18, {
        align: col.align,
        font: `700 23px ${FONT_FAMILY}`,
        color: '#ffffff',
        maxWidth: col.width - 14,
      });
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(colLeft, y);
      ctx.lineTo(colLeft, y + headerH);
      ctx.stroke();
      cursorRight = colLeft;
    }

    y += headerH;

    const pageItems = items.slice(pageIdx * rowsPerPage, (pageIdx + 1) * rowsPerPage);
    if (pageItems.length === 0) {
      roundRect(ctx, MARGIN, y + 20, CONTENT_W, 120, 12);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.stroke();
      drawRtlText(ctx, 'لا يوجد تلاميذ مشطوبون أو تجاوزوا 32 يوماً من الغياب غير المبرر حالياً.', A4_W / 2, y + 60, {
        align: 'center',
        font: `600 26px ${FONT_FAMILY}`,
        color: '#475569',
      });
      y += 170;
    } else {
      const rowH = 74;
      pageItems.forEach((info, localIdx) => {
        const globalIdx = pageIdx * rowsPerPage + localIdx + 1;
        ctx.fillStyle = localIdx % 2 === 0 ? '#ffffff' : '#f8fafc';
        ctx.fillRect(MARGIN, y, CONTENT_W, rowH);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(MARGIN, y, CONTENT_W, rowH);

        const rowValues: Record<string, string> = {
          idx: String(globalIdx),
          name: info.student.fullName,
          cls: info.student.className,
          nid: info.student.nationalId || '—',
          days: `${info.unjustifiedDays} يوم`,
          lastAbs: info.lastAbsenceDate || '—',
          status: info.isStruckOff ? 'مشطوب رسمياً' : 'مستوجب الشطب (32+)',
          struckDate: info.student.struckOffDate || 'قيد التنفيذ',
        };

        let cx = A4_W - MARGIN;
        for (const col of cols) {
          const cl = cx - col.width;
          const tx = col.align === 'center' ? cl + col.width / 2 : cx - 14;
          drawRtlText(ctx, rowValues[col.key] || '—', tx, y + 22, {
            align: col.align,
            font: col.key === 'name' || col.key === 'days'
              ? `700 22px ${FONT_FAMILY}`
              : `500 21px ${FONT_FAMILY}`,
            color:
              col.key === 'status'
                ? '#9f1239'
                : col.key === 'days'
                  ? '#b91c1c'
                  : '#0f172a',
            maxWidth: col.width - 14,
          });
          ctx.strokeStyle = '#e2e8f0';
          ctx.beginPath();
          ctx.moveTo(cl, y);
          ctx.lineTo(cl, y + rowH);
          ctx.stroke();
          cx = cl;
        }
        y += rowH;
      });
    }

    // Legend & Signatures on last page
    if (pageIdx === totalPages - 1) {
      const sigY = Math.max(y + 80, 1870);
      drawRtlText(
        ctx,
        'المرجع القانوني: 3 أيام غياب ← إشعار أول (اليوم 4)  |  7 أيام ← إشعار ثانٍ  |  14 يوماً ← إعذار مضمون  |  32 يوماً ← شطب رسمي',
        A4_W / 2,
        sigY - 46,
        { align: 'center', font: `600 22px ${FONT_FAMILY}`, color: '#475569', maxWidth: CONTENT_W },
      );

      drawRtlText(ctx, 'مستشار(ة) التربية', A4_W - MARGIN - 200, sigY + 18, {
        align: 'center',
        font: `700 28px ${FONT_FAMILY}`,
        color: '#0f172a',
      });
      drawRtlText(ctx, school.directorName || 'مدير المؤسسة', MARGIN + 220, sigY + 18, {
        align: 'center',
        font: `700 28px ${FONT_FAMILY}`,
        color: '#0f172a',
      });
      drawRtlText(ctx, `حرر في: ${school.municipality} بتاريخ ${todayIso}`, A4_W / 2, sigY + 155, {
        align: 'center',
        font: `600 24px ${FONT_FAMILY}`,
        color: '#334155',
      });
    }

    if (pageIdx > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
    await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
  }

  const fileName = `قائمة_المشطوبين_${todayIso}.pdf`;
  const blob = pdf.output('blob');
  const file = new File([blob], fileName, { type: 'application/pdf' });
  return { blob, file, fileName, pageCount: totalPages };
}

export function downloadGeneratedPdf(result: GeneratedPdfResult): void {
  triggerPdfDownload(result.blob, result.fileName);
}
