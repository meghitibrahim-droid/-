import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import type { GradeColumnKey, MiddleLevel, Student } from '../types/school';
import {
  parseClassGradesInput,
  tryParseGradeAverage,
  type StudentGradePatch,
} from './schoolService';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PositionedTextItem {
  x: number;
  str: string;
}

export interface PdfGradesParseResult {
  matched: StudentGradePatch[];
  unmatchedLines: string[];
  filesProcessed: number;
  skippedAbsentCount: number;
}

const RAQMANA_BANDS: Array<{ key: GradeColumnKey; minX: number; maxX: number }> = [
  { key: 'annualAverage', minX: 25, maxX: 75 },
  { key: 'term3Average', minX: 75, maxX: 112 },
  { key: 'term2Average', minX: 112, maxX: 143 },
  { key: 'term1Average', minX: 143, maxX: 190 },
];

function extractBandGrade(items: PositionedTextItem[], minX: number, maxX: number): string | null {
  const bandItems = items
    .filter((item) => item.x >= minX && item.x < maxX && item.str.length > 0)
    .sort((a, b) => a.x - b.x);
  if (bandItems.length === 0) return null;
  const joined = bandItems.map((i) => i.str).join('').trim();
  return tryParseGradeAverage(joined);
}

function isAbsentMarker(items: PositionedTextItem[]): boolean {
  const leftText = items
    .filter((i) => i.x < 192)
    .map((i) => i.str)
    .join(' ')
    .trim();
  return /غ\s*م/.test(leftText);
}

export async function parseGradesFromPdfFiles(
  files: File[],
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    targetColumn: GradeColumnKey | 'multi';
  },
  onProgress?: (fileIndex: number, totalFiles: number, fileName: string) => void,
): Promise<PdfGradesParseResult> {
  const scopedStudents = allStudents.filter((s) => {
    if (options.levelFilter !== 'all' && s.level !== options.levelFilter) return false;
    if (options.classFilter !== 'all' && s.className !== options.classFilter) return false;
    return true;
  });

  const byNationalId = new Map<string, Student>();
  for (const s of scopedStudents) {
    byNationalId.set(s.nationalId.toLowerCase(), s);
  }
  const allByNationalId = new Map<string, Student>();
  for (const s of allStudents) {
    allByNationalId.set(s.nationalId.toLowerCase(), s);
  }

  const matchedMap = new Map<string, StudentGradePatch>();
  const unmatchedLines: string[] = [];
  let skippedAbsentCount = 0;

  for (let fIdx = 0; fIdx < files.length; fIdx += 1) {
    const file = files[fIdx];
    onProgress?.(fIdx + 1, files.length, file.name);

    const buffer = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer), verbosity: 0 }).promise;

    const allPageRows: PositionedTextItem[][] = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum += 1) {
      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const linesByY = new Map<number, PositionedTextItem[]>();

      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || !('transform' in rawItem)) continue;
        const str = String(rawItem.str || '').trim();
        if (!str) continue;
        const x = Number(rawItem.transform[4] || 0);
        const y = Math.round(Number(rawItem.transform[5] || 0) / 4) * 4;
        const bucket = linesByY.get(y) || [];
        bucket.push({ x, str });
        linesByY.set(y, bucket);
      }

      const sortedY = Array.from(linesByY.entries()).sort((a, b) => b[0] - a[0]);
      for (const [, rowItems] of sortedY) {
        rowItems.sort((a, b) => a.x - b.x);
        allPageRows.push(rowItems);
      }
    }

    const raqmanaRows = allPageRows.filter((row) =>
      row.some((item) => /^\d{14,18}$/.test(item.str)),
    );

    if (raqmanaRows.length >= 2) {
      for (const row of raqmanaRows) {
        const natItem = row.find((item) => /^\d{14,18}$/.test(item.str));
        if (!natItem) continue;
        const natKey = natItem.str.toLowerCase();

        // Match within current filter first; if scoped didn't include all classes, respect scope
        const student = byNationalId.get(natKey);
        if (!student) {
          const existsElsewhere = allByNationalId.get(natKey);
          if (existsElsewhere) {
            unmatchedLines.push(
              `${existsElsewhere.fullName} (${existsElsewhere.className}) — خارج نطاق القسم المصفّى (${file.name})`,
            );
          } else {
            unmatchedLines.push(`${natItem.str} (${file.name})`);
          }
          continue;
        }

        const patch: Partial<Record<GradeColumnKey, string>> = {};
        if (options.targetColumn === 'multi') {
          for (const band of RAQMANA_BANDS) {
            const val = extractBandGrade(row, band.minX, band.maxX);
            if (val !== null) {
              patch[band.key] = val;
            }
          }
        } else {
          const matchingBand = RAQMANA_BANDS.find((b) => b.key === options.targetColumn);
          let resolved: string | null = matchingBand
            ? extractBandGrade(row, matchingBand.minX, matchingBand.maxX)
            : null;

          if (resolved === null) {
            // If only one grade exists across the grade bands on this row, map it to targetColumn
            const foundInBands = RAQMANA_BANDS.map((b) =>
              extractBandGrade(row, b.minX, b.maxX),
            ).filter((v): v is string => v !== null);
            if (foundInBands.length === 1) {
              resolved = foundInBands[0];
            }
          }

          if (resolved !== null) {
            if (options.targetColumn === 'bemAverage' && student.level !== '4AM') {
              unmatchedLines.push(
                `${student.fullName} (${student.className}) — معدل الشهادة مخصص لـ 4م فقط`,
              );
              continue;
            }
            patch[options.targetColumn] = resolved;
          }
        }

        if (Object.keys(patch).length > 0) {
          const prev = matchedMap.get(student.id);
          matchedMap.set(student.id, {
            student,
            patch: { ...(prev?.patch || {}), ...patch },
          });
        } else if (isAbsentMarker(row)) {
          skippedAbsentCount += 1;
        }
      }
    } else {
      // Fallback: generic tabular PDF -> convert each row RTL into TSV and parse with parseClassGradesInput
      const rawLines = allPageRows.map((row) =>
        [...row]
          .sort((a, b) => b.x - a.x)
          .map((i) => i.str)
          .join('\t'),
      );
      const parsed = parseClassGradesInput(rawLines.join('\n'), allStudents, options);
      for (const m of parsed.matched) {
        const prev = matchedMap.get(m.student.id);
        matchedMap.set(m.student.id, {
          student: m.student,
          patch: { ...(prev?.patch || {}), ...m.patch },
        });
      }
      for (const u of parsed.unmatchedLines) {
        unmatchedLines.push(`${u} (${file.name})`);
      }
    }
  }

  return {
    matched: Array.from(matchedMap.values()),
    unmatchedLines,
    filesProcessed: files.length,
    skippedAbsentCount,
  };
}
