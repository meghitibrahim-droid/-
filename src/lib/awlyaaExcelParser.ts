import * as XLSX from 'xlsx';
import {
  FIELD_LIMITS,
  type AwlyaaColumnKey,
  type MiddleLevel,
  type Student,
} from '../types/school';
import {
  normalizeBarcode,
  normalizeBemFeeStatus,
  normalizePortalPassword,
  normalizePortalStatus,
  normalizeStreamBranch,
  sanitizeText,
  type AwlyaaExternalInput,
  type StudentAwlyaaPatch,
} from './schoolService';

export type AwlyaaImportMode = 'auto' | 'external_only' | 'current_only';

export interface AwlyaaMatchedStudentPatch extends StudentAwlyaaPatch {
  matchReason?: string;
}

export interface AwlyaaParsedImportResult {
  matchedCurrentStudents: AwlyaaMatchedStudentPatch[];
  externalAccounts: AwlyaaExternalInput[];
  unmatchedLines: string[];
  totalRowsScanned: number;
  detectedColumns: string[];
  sourceLabel: string;
  emailsExtracted?: number;
  passwordsExtracted?: number;
  phonesExtracted?: number;
}

const MAX_EXCEL_FILE_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_IMPORT_ROWS = 2500;
const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
const EMAIL_IN_TEXT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

const PLACEHOLDER_RE =
  /^(?:[-–—_.*/\\]+|n\/?a|none|null|undefined|empty|vide|sans|غير\s*مسجل|غير\s*متوفر|غير\s*معني|غير\s*محدد|لا\s*يوجد|فارغ|بدون)$/i;

function cleanCellValue(raw: unknown): string {
  return String(raw ?? '')
    .replace(INVISIBLE_CHARS_RE, '')
    .replace(/\u00A0/g, ' ')
    .replace(/＠/g, '@')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPlaceholderValue(raw: string): boolean {
  const c = cleanCellValue(raw);
  return !c || PLACEHOLDER_RE.test(c);
}

function toAsciiDigits(raw: string): string {
  return raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function normalizeMatchKey(value: string): string {
  return cleanCellValue(value)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[-_.,'"`()/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function normalizeCollapsedArabicKey(value: string): string {
  return normalizeMatchKey(value)
    .replace(/\bعبد\s+/g, 'عبد')
    .replace(/\bبن\s+/g, 'بن')
    .replace(/\bبل\s+/g, 'بل')
    .replace(/\bبو\s+/g, 'بو')
    .replace(/\bايت\s+/g, 'ايت')
    .replace(/\bال\s+/g, 'ال')
    .replace(/\s+/g, '');
}

function normalizeHeaderToken(value: string): string {
  return normalizeMatchKey(value)
    .replace(/[_:/\\()[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeBirthDateKey(raw: string): string {
  const cleaned = toAsciiDigits(cleanCellValue(raw));
  if (!cleaned) return '';
  const ymd = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
  }
  const dmy = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

function normalizeClassKey(raw: string): string {
  return toAsciiDigits(cleanCellValue(raw))
    .replace(/\s+/g, '')
    .toLowerCase()
    .replace(/am/g, 'م');
}

function cleanPasswordCandidate(raw: string): string {
  const trimmed = cleanCellValue(raw);
  if (!trimmed || isPlaceholderValue(trimmed)) return '';
  // Convert Arabic-Indic digits if token has no Arabic letters (only Arabic digits + ASCII)
  const hasArabicLetters = /[\u0621-\u064A]/.test(trimmed);
  const normalizedDigits = hasArabicLetters ? trimmed : toAsciiDigits(trimmed);
  return normalizePortalPassword(normalizedDigits);
}

function extractLabeledPasswordFromText(text: string): string {
  const m = text.match(
    /(?:pass(?:word)?|pasword|passwd|pwd|m\.?d\.?p|mot\s*de\s*passe?|code\s*(?:secret|d'?\s*acces|acces)|كلمة\s*(?:ال)?سر|كلمةالسر|الرقم\s*(?:ال)?سري|الرقمالسري|كلمة\s*(?:ال)?مرور|كلمةالمرور|كلمة\s*(?:ال)?عبور|الرمز\s*(?:ال)?سري)\s*[:=\-–—]?\s*([^\s|,;]+)/i,
  );
  if (m && m[1]) {
    return cleanPasswordCandidate(m[1]);
  }
  return '';
}

function extractAlgerianPhoneStrict(raw: string): string {
  const cleaned = toAsciiDigits(cleanCellValue(raw));
  if (!cleaned || isPlaceholderValue(cleaned) || EMAIL_IN_TEXT_RE.test(cleaned)) return '';
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(cleaned) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(cleaned)) {
    return '';
  }

  const strippedLabel = cleaned.replace(
    /^(?:tel(?:ephone)?|t[eé]l[eé]phone|gsm|mobile|phone|portable|هاتف(?:\s*الولي)?|رقم\s*(?:الهاتف|النقال|الولي|الجوال)|النقال|الجوال)\s*[:=\-–—]?\s*/i,
    '',
  );

  const segments = strippedLabel.split(/[/|;\n,]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const compact = seg.replace(/[\s.\-()]/g, '');
    if (!compact || /^\d{13,20}$/.test(compact)) continue;

    const intl = compact.match(/^(?:\+|00)?2130?([567]\d{8}|[234]\d{7})$/);
    if (intl?.[1]) return `0${intl[1]}`;

    if (/^0[567]\d{8}$/.test(compact)) return compact;
    if (/^[567]\d{8}$/.test(compact)) return `0${compact}`;
    if (/^0[234]\d{7}$/.test(compact)) return compact;
  }

  return '';
}

function normalizePhoneFromColumn(raw: string): string {
  const strict = extractAlgerianPhoneStrict(raw);
  if (strict) return strict;

  const cleaned = toAsciiDigits(cleanCellValue(raw));
  if (!cleaned || isPlaceholderValue(cleaned) || EMAIL_IN_TEXT_RE.test(cleaned)) return '';
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(cleaned) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(cleaned)) {
    return '';
  }

  const segments = cleaned.split(/[/|;\n,]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const compact = seg.replace(/[\s.\-()]/g, '').replace(/[^0-9+]/g, '');
    if (!compact || /^\d{13,20}$/.test(compact)) continue;

    const intl = compact.match(/^(?:\+|00)?2130?([567]\d{8}|[234]\d{7})$/);
    if (intl?.[1]) return `0${intl[1]}`;

    if (/^[567]\d{8}$/.test(compact) || /^[234]\d{7}$/.test(compact)) {
      return `0${compact}`;
    }

    if (
      compact.length >= FIELD_LIMITS.PHONE_MIN &&
      compact.length <= FIELD_LIMITS.PHONE_MAX &&
      FIELD_LIMITS.PHONE_PATTERN.test(compact)
    ) {
      return compact;
    }
  }

  return '';
}

function extractEmailAndRemainder(raw: string): { email: string; remainder: string } {
  const cleaned = cleanCellValue(raw).replace(/^mailto:/i, '').trim();
  if (!cleaned || isPlaceholderValue(cleaned)) return { email: '', remainder: '' };

  if (FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(cleaned)) {
    return { email: cleaned.slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX), remainder: '' };
  }

  // Handle accidental spaces around @ or . inside copy-pasted Excel cells
  const compactEmailAttempt = cleaned
    .replace(/^[<("']+|[>)"']+$/g, '')
    .replace(/\s*@\s*/g, '@')
    .replace(/\s*\.\s*/g, '.');
  if (FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(compactEmailAttempt) && !cleaned.includes('/')) {
    return { email: compactEmailAttempt.slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX), remainder: '' };
  }

  const match = cleaned.match(EMAIL_IN_TEXT_RE);
  if (match) {
    const email = match[0].slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX);
    const leftover = cleaned.replace(match[0], ' ').trim();
    const labeledPw = extractLabeledPasswordFromText(leftover);
    if (labeledPw) {
      return { email, remainder: labeledPw };
    }

    const remainder = leftover
      .replace(/^[\s:/|\-–—;,<>()]+|[\s:/|\-–—;,<>()]+$/g, '')
      .replace(
        /^(?:e-?mail|mail|courriel|login|user(?:name)?|البريد(?:\s*الإلكتروني)?|الإيمايل|الايميل)\s*[:=\-–—]?\s*/i,
        '',
      )
      .replace(
        /^(?:pass(?:word)?|pasword|passwd|pwd|m\.?d\.?p|mot\s*de\s*passe?|كلمة\s*(?:ال)?سر|كلمةالسر|الرقم\s*(?:ال)?سري|الرقمالسري|كلمة\s*(?:ال)?مرور|كلمةالمرور|كلمة\s*(?:ال)?عبور)\s*[:=\-–—]?\s*/i,
        '',
      )
      .trim();
    return { email, remainder };
  }

  return { email: '', remainder: '' };
}

function isLikelyPasswordToken(
  raw: string,
  allowShort = false,
  knownIdSet?: { has: (key: string) => boolean },
): boolean {
  const c = cleanPasswordCandidate(raw);
  const minLen = allowShort ? 2 : 3;
  if (!c || c.length < minLen || c.length > FIELD_LIMITS.PORTAL_PASSWORD_MAX) return false;
  if (/[\u0621-\u064A]/.test(c)) return false; // Arabic words/names are not passwords
  if (EMAIL_IN_TEXT_RE.test(c)) return false;
  if (extractAlgerianPhoneStrict(c)) return false;
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(c) || /^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(c)) {
    return false;
  }
  if (/^[1-4]\s*(?:م|am)\s*\d{1,2}$/i.test(c)) return false;
  if (normalizeBemFeeStatus(c) || normalizePortalStatus(c)) return false;
  if (/^\d{13,20}$/.test(c) && (!allowShort || knownIdSet?.has(c.toLowerCase()))) return false;
  return /^[^\s]{2,100}$/.test(c) || /^[A-Za-z0-9!@#$%^&*()_+\-=.,:;?/\\~`[\]{}<>\s]{2,80}$/.test(c);
}

type ColumnRole =
  | 'nationalId'
  | 'lastName'
  | 'firstName'
  | 'fullName'
  | 'birthDate'
  | 'className'
  | 'parentPhone'
  | 'portalEmail'
  | 'portalPassword'
  | 'bemFeeStatus'
  | 'streamBranch'
  | 'portalStatus'
  | 'notes';

const COLUMN_ROLE_LABELS: Record<ColumnRole, string> = {
  nationalId: 'رقم التعريف',
  lastName: 'اللقب',
  firstName: 'الاسم',
  fullName: 'اللقب والاسم',
  birthDate: 'تاريخ الازدياد',
  className: 'القسم',
  parentPhone: 'رقم الهاتف',
  portalEmail: 'البريد الإلكتروني',
  portalPassword: 'الرقم السري',
  bemFeeStatus: 'حقوق BEM',
  streamBranch: 'الشعبة',
  portalStatus: 'الحالة',
  notes: 'ملاحظات',
};

function detectColumnRole(rawHeader: string): ColumnRole | null {
  const h = normalizeHeaderToken(rawHeader);
  if (!h) return null;
  const hCompact = h.replace(/\s+/g, '');

  // Check Password FIRST so headers like "كود الدخول" / "رقم سري" / "رمز سري" aren't stolen
  if (
    h.includes('رقم سري') ||
    h.includes('رقم السري') ||
    h.includes('الرقم السري') ||
    (h.includes('رقم') && h.includes('سري')) ||
    (h.includes('كلمه') && h.includes('سر')) ||
    hCompact.includes('رقمسري') ||
    hCompact.includes('رقمالسري') ||
    hCompact.includes('كلمهالسر') ||
    hCompact.includes('كلمهالمرور') ||
    hCompact.includes('كلمهالعبور') ||
    hCompact.includes('رمزسري') ||
    hCompact.includes('كودسري') ||
    hCompact.includes('كودالدخول') ||
    h.includes('كلمه السر') ||
    h.includes('كلمه سر') ||
    h.includes('كلمه السريه') ||
    h.includes('كلمه السري') ||
    h.includes('كلمه المرور') ||
    h.includes('كلمه مرور') ||
    h.includes('كلمه العبور') ||
    h.includes('كلمه عبور') ||
    h.includes('القن السري') ||
    h.includes('قن سري') ||
    h.includes('رمز سري') ||
    h.includes('الرمز السري') ||
    h.includes('رمز الدخول') ||
    h.includes('كود الدخول') ||
    h.includes('كود سري') ||
    h.includes('الكود السري') ||
    h === 'كود' ||
    h === 'الكود' ||
    h === 'الرمز' ||
    h === 'مفتاح' ||
    h.includes('mot de pass') ||
    hCompact.includes('motdepasse') ||
    h.includes('m d p') ||
    h === 'passe' ||
    h === 'mdp' ||
    h.includes('password') ||
    h.includes('pasword') ||
    h.includes('passcode') ||
    h.includes('passwd') ||
    h === 'pwd' ||
    /\bpass\b/.test(h) ||
    h.includes('code secret') ||
    h.includes('code acces') ||
    h.includes('code d acces') ||
    h === 'pin' ||
    h === 'secret' ||
    h === 'سري' ||
    h === 'السر' ||
    h === 'السري'
  ) {
    return 'portalPassword';
  }

  // Check Email BEFORE National ID only when clearly email/login/account, NOT "رقم التعريف" or phone
  if (
    h.includes('بريد') ||
    h.includes('ايميل') ||
    h.includes('ايمايل') ||
    hCompact.includes('بريدالكتروني') ||
    hCompact.includes('الايميل') ||
    h.includes('email') ||
    h.includes('e mail') ||
    /\bmail\b/.test(h) ||
    h.includes('courriel') ||
    h.includes('adresse mail') ||
    h.includes('adresse electronique') ||
    h.includes('عنوان الكتروني') ||
    h.includes('العنوان الالكتروني') ||
    h.includes('اسم المستخدم') ||
    h.includes('معرف الدخول') ||
    h.includes('حساب الولي') ||
    h.includes('حساب فضاء') ||
    h === 'الحساب' ||
    h === 'حساب' ||
    h === 'login' ||
    h === 'username' ||
    h === 'user' ||
    h === 'utilisateur' ||
    h === 'compte' ||
    h === 'identifiant de connexion'
  ) {
    return 'portalEmail';
  }

  // Check Phone BEFORE National ID so "رقم الهاتف" / "رقم الولي" maps to parentPhone cleanly
  if (
    h.includes('هاتف') ||
    h.includes('نقال') ||
    h.includes('جوال') ||
    h.includes('موبايل') ||
    h.includes('محمول') ||
    h.includes('تلفون') ||
    h.includes('تيليفون') ||
    h.includes('اتصال') ||
    h.includes('رقم الولي') ||
    h.includes('رقم الام') ||
    h.includes('رقم الاب') ||
    h.includes('واتساب') ||
    h.includes('phone') ||
    h.includes('telephone') ||
    /\btel\b/.test(h) ||
    h.startsWith('tel ') ||
    h.includes('mobile') ||
    h.includes('gsm') ||
    h.includes('portable') ||
    h.includes('whatsapp') ||
    h === 'contact'
  ) {
    return 'parentPhone';
  }

  if (
    h.includes('تعريف') ||
    h.includes('رقم التسجيل') ||
    h.includes('رقم القيد') ||
    h.includes('matricule') ||
    h === 'nin' ||
    h === 'id' ||
    h === 'identifiant'
  ) {
    return 'nationalId';
  }

  if (
    (h.includes('لقب') && h.includes('اسم')) ||
    (h.includes('nom') && h.includes('prenom')) ||
    h.includes('الاسم الكامل') ||
    h.includes('nom complet') ||
    h === 'full name' ||
    h === 'fullname' ||
    h === 'التلميذ' ||
    h === 'المترشح' ||
    h === 'eleve' ||
    h === 'student'
  ) {
    return 'fullName';
  }

  if (
    (h.includes('لقب') && !h.includes('اسم')) ||
    h === 'nom' ||
    h.startsWith('nom ') ||
    h.includes('last name') ||
    h === 'lastname'
  ) {
    return 'lastName';
  }

  if (
    (h.includes('اسم') &&
      !h.includes('لقب') &&
      !h.includes('مستخدم') &&
      !h.includes('كامل') &&
      !h.includes('ولي') &&
      !h.includes('اب') &&
      !h.includes('ام') &&
      !h.includes('هاتف') &&
      !h.includes('مؤسس')) ||
    h.includes('prenom') ||
    h.includes('first name') ||
    h === 'firstname'
  ) {
    return 'firstName';
  }

  if (
    h.includes('ازدياد') ||
    h.includes('ميلاد') ||
    h.includes('naissance') ||
    h === 'dob' ||
    h.includes('birth')
  ) {
    return 'birthDate';
  }

  if (h.includes('قسم') || h.includes('فوج') || h.includes('classe') || h === 'class') {
    return 'className';
  }

  if (h.includes('bem') || h.includes('حقوق') || h.includes('مستحقات') || h.includes('frais')) {
    return 'bemFeeStatus';
  }

  if (h.includes('شعب') || h.includes('توجيه') || h.includes('filier') || h === 'stream') {
    return 'streamBranch';
  }

  if (h.includes('حال') || h.includes('وضع') || h === 'statut' || h === 'status') {
    return 'portalStatus';
  }

  if (h.includes('ملاحظ') || h === 'notes' || h === 'remarque') {
    return 'notes';
  }

  return null;
}

function splitFullNameTokens(fullName: string): { lastName: string; firstName: string; fullName: string } {
  const clean = sanitizeText(cleanCellValue(fullName), FIELD_LIMITS.FULL_NAME_MAX);
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { lastName: '', firstName: '', fullName: '' };
  }
  if (parts.length === 1) {
    return {
      lastName: sanitizeText(parts[0], FIELD_LIMITS.SHORT_NAME_MAX),
      firstName: '—',
      fullName: clean,
    };
  }
  return {
    lastName: sanitizeText(parts[0], FIELD_LIMITS.SHORT_NAME_MAX),
    firstName: sanitizeText(parts.slice(1).join(' '), FIELD_LIMITS.SHORT_NAME_MAX),
    fullName: clean,
  };
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(cleanCellValue(current));
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(cleanCellValue(current));
  return cells;
}

function parseTextToGrid(rawText: string): string[][] {
  const trimmed = cleanCellValue(rawText);
  if (!trimmed) return [];

  if (/<tr[\s>]/i.test(rawText) && /<t[dh][\s>]/i.test(rawText)) {
    const parser = new DOMParser();
    const htmlDoc = parser.parseFromString(rawText, 'text/html');
    return Array.from(htmlDoc.querySelectorAll('table tr'))
      .map((tr) => {
        const rowCells: string[] = [];
        for (const cellEl of Array.from(tr.querySelectorAll('td,th'))) {
          let cellVal = cleanCellValue(cellEl.textContent || '');
          if (!EMAIL_IN_TEXT_RE.test(cellVal)) {
            const mailtoLink = cellEl.querySelector('a[href^="mailto:"]');
            const href = mailtoLink?.getAttribute('href') || '';
            const hrefEmail = href.replace(/^mailto:/i, '').split('?')[0].trim();
            if (EMAIL_IN_TEXT_RE.test(hrefEmail)) {
              cellVal = hrefEmail;
            }
          }
          const span = Math.max(1, Math.min(20, Number.parseInt(cellEl.getAttribute('colspan') || '1', 10) || 1));
          rowCells.push(cellVal);
          for (let k = 1; k < span; k += 1) {
            rowCells.push('');
          }
        }
        return rowCells;
      })
      .filter((cells) => cells.some((c) => c.length > 0));
  }

  return rawText
    .split(/\r?\n/)
    .map((line) => line.replace(INVISIBLE_CHARS_RE, '').trim())
    .filter(Boolean)
    .map((line) => {
      if (line.includes('\t')) return line.split('\t').map((c) => cleanCellValue(c));
      if (line.includes(';')) return splitCsvLine(line, ';');
      if (line.includes('|')) return line.split('|').map((c) => cleanCellValue(c));
      if (line.includes(',')) return splitCsvLine(line, ',');
      return [cleanCellValue(line)];
    });
}

function buildWorksheetGrid(sheet: XLSX.WorkSheet): string[][] {
  const ref = sheet['!ref'];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const maxR = Math.min(range.e.r, range.s.r + MAX_IMPORT_ROWS + 30);
  const maxC = Math.min(range.e.c, range.s.c + 40);

  const rawGrid: string[][] = [];
  for (let r = range.s.r; r <= maxR; r += 1) {
    const rowArr: string[] = [];
    for (let c = range.s.c; c <= maxC; c += 1) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = sheet[addr] as XLSX.CellObject | undefined;
      if (!cell || cell.t === 'e') {
        rowArr.push('');
        continue;
      }

      const rawFormatted = cleanCellValue(cell.w ?? '');
      const isNarrowMasked = /^#+$/.test(rawFormatted);
      let val = isNarrowMasked ? cleanCellValue(cell.v ?? '') : cleanCellValue(cell.w ?? cell.v ?? '');

      // Rescue mailto hyperlinks hidden behind friendly link labels
      const linkTarget = cleanCellValue((cell as { l?: { Target?: string } }).l?.Target || '');
      if (linkTarget && /^mailto:/i.test(linkTarget) && !EMAIL_IN_TEXT_RE.test(val)) {
        const mailAddr = linkTarget.replace(/^mailto:/i, '').split('?')[0].trim();
        if (mailAddr) {
          val = val ? `${val} ${mailAddr}` : mailAddr;
        }
      }

      // Rescue numeric cells masked by narrow columns (###), formatted as scientific notation (1.23E+07), or grouped with commas/spaces
      if (cell.t === 'n' && typeof cell.v === 'number' && Number.isFinite(cell.v)) {
        const numFmt = typeof cell.z === 'string' ? cell.z.trim() : '';
        if (isNarrowMasked && /^0+$/.test(numFmt) && Number.isInteger(cell.v) && cell.v >= 0) {
          val = String(cell.v).padStart(numFmt.length, '0');
        } else if (
          isNarrowMasked ||
          /^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(val) ||
          /^\d[\d\s,]+$/.test(val)
        ) {
          val = Number.isInteger(cell.v) ? String(cell.v) : cleanCellValue(cell.v);
        }
      }

      rowArr.push(val);
    }
    rawGrid.push(rowArr);
  }

  // Expand merged cells safely into empty target slots
  const merges = sheet['!merges'] || [];
  for (const m of merges) {
    const srcR = m.s.r - range.s.r;
    const srcC = m.s.c - range.s.c;
    const srcVal = rawGrid[srcR]?.[srcC] || '';
    if (!srcVal) continue;
    for (let r = m.s.r; r <= m.e.r; r += 1) {
      const gr = r - range.s.r;
      if (gr < 0 || gr >= rawGrid.length) continue;
      for (let c = m.s.c; c <= m.e.c; c += 1) {
        const gc = c - range.s.c;
        if (gc < 0 || gc >= rawGrid[gr].length) continue;
        if (!rawGrid[gr][gc]) {
          rawGrid[gr][gc] = srcVal;
        }
      }
    }
  }

  return rawGrid.filter((row) => row.some((c) => c.length > 0)).slice(0, MAX_IMPORT_ROWS + 30);
}

function decodeTextBuffer(buffer: ArrayBuffer): string {
  const utf8 = new TextDecoder('utf-8').decode(buffer);
  const replacementCount = (utf8.match(/\uFFFD/g) || []).length;
  if (replacementCount > 3 || /charset\s*=\s*windows-1256/i.test(utf8.slice(0, 1200))) {
    try {
      return new TextDecoder('windows-1256').decode(buffer);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

function computeTokenSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

function scoreNameSimilarity(rowFull: string, rowLast: string, rowFirst: string, student: Student): number {
  const sFull = normalizeMatchKey(student.fullName);
  const sCombined = normalizeMatchKey(`${student.lastName} ${student.firstName}`);
  const sRev = normalizeMatchKey(`${student.firstName} ${student.lastName}`);
  const rFull = normalizeMatchKey(rowFull);
  const rCombined = normalizeMatchKey(`${rowLast} ${rowFirst === '—' ? '' : rowFirst}`);

  if (
    rFull === sFull ||
    rFull === sCombined ||
    rFull === sRev ||
    rCombined === sFull ||
    rCombined === sCombined ||
    rCombined === sRev
  ) {
    return 1;
  }

  const rCollapsed = normalizeCollapsedArabicKey(rCombined || rFull);
  const sCollapsed = normalizeCollapsedArabicKey(sCombined || sFull);
  const sRevCollapsed = normalizeCollapsedArabicKey(sRev);
  if (rCollapsed && (rCollapsed === sCollapsed || rCollapsed === sRevCollapsed)) {
    return 0.98;
  }

  const rowTokens = (rCombined || rFull).split(' ').filter((t) => t.length >= 2);
  const stuTokens = (sCombined || sFull).split(' ').filter((t) => t.length >= 2);
  if (rowTokens.length === 0 || stuTokens.length === 0) return 0;

  let matchedWeight = 0;
  const usedStu = new Set<number>();
  for (const rt of rowTokens) {
    let bestTokenSim = 0;
    let bestIdx = -1;
    for (let j = 0; j < stuTokens.length; j += 1) {
      if (usedStu.has(j)) continue;
      const sim = computeTokenSimilarity(rt, stuTokens[j]);
      if (sim > bestTokenSim) {
        bestTokenSim = sim;
        bestIdx = j;
      }
    }
    if (bestIdx >= 0 && bestTokenSim >= 0.78) {
      usedStu.add(bestIdx);
      matchedWeight += bestTokenSim;
    }
  }

  const unionTokens = Math.max(rowTokens.length, stuTokens.length);
  const tokenCoverage = matchedWeight / unionTokens;
  const directEditSim = Math.max(
    computeTokenSimilarity(rCollapsed, sCollapsed),
    computeTokenSimilarity(rCollapsed, sRevCollapsed),
  );

  return Math.max(tokenCoverage, directEditSim * 0.95);
}

function mergeExternalAccountRecords(
  prev: AwlyaaExternalInput,
  cur: AwlyaaExternalInput,
): AwlyaaExternalInput {
  const mergedEmail = cur.portalEmail || prev.portalEmail;
  const mergedPassword = cur.portalPassword || prev.portalPassword;
  const mergedStatus =
    normalizePortalStatus(cur.portalStatus || '') ||
    normalizePortalStatus(prev.portalStatus || '') ||
    (mergedEmail && mergedPassword ? 'مسجل' : 'غير مسجل');

  return {
    ...prev,
    nationalId: cur.nationalId || prev.nationalId,
    birthDate: cur.birthDate || prev.birthDate,
    className:
      cur.className && cur.className !== 'خارج القائمة الحالية'
        ? cur.className
        : prev.className || cur.className,
    parentPhone: cur.parentPhone || prev.parentPhone,
    portalEmail: mergedEmail,
    portalPassword: mergedPassword,
    bemFeeStatus: cur.bemFeeStatus || prev.bemFeeStatus,
    streamBranch: cur.streamBranch || prev.streamBranch,
    portalStatus: mergedStatus,
    sourceLabel: cur.sourceLabel || prev.sourceLabel,
    notes: cur.notes || prev.notes,
  };
}

export async function parseAwlyaaSpreadsheetFile(
  file: File,
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    importMode: AwlyaaImportMode;
    scopeMatchToFilter?: boolean;
  },
): Promise<AwlyaaParsedImportResult> {
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('حجم الملف يتجاوز 8 ميغابايت؛ يرجى تقسيم الملف أو تقليل حجمه.');
  }

  const buffer = await file.arrayBuffer();
  const lowerName = file.name.toLowerCase();
  const headText = decodeTextBuffer(buffer.slice(0, Math.min(buffer.byteLength, 4096)));
  const looksLikeHtmlOrXmlTable =
    /<tr[\s>]/i.test(headText) && /<t[dh][\s>]/i.test(headText);
  const isTextFormat =
    lowerName.endsWith('.csv') ||
    lowerName.endsWith('.tsv') ||
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.html') ||
    lowerName.endsWith('.htm') ||
    looksLikeHtmlOrXmlTable;

  if (isTextFormat) {
    const text = decodeTextBuffer(buffer);
    const grid = parseTextToGrid(text);
    return parseAwlyaaGrid(grid, allStudents, {
      ...options,
      sourceLabel: file.name,
    });
  }

  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  const validSheetNames = workbook.SheetNames.filter((name) => {
    const ws = workbook.Sheets[name];
    return Boolean(ws && ws['!ref']);
  });

  if (validSheetNames.length === 0) {
    throw new Error('لم يتم العثور على أي ورقة عمل صالحة داخل ملف Excel.');
  }

  const mergedMatched = new Map<string, AwlyaaMatchedStudentPatch>();
  const mergedExternal = new Map<string, AwlyaaExternalInput>();
  const allUnmatched: string[] = [];
  const allDetectedCols = new Set<string>();
  let totalRowsScanned = 0;

  for (const sheetName of validSheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const grid = buildWorksheetGrid(sheet);
    if (grid.length === 0) continue;

    const sheetResult = parseAwlyaaGrid(grid, allStudents, {
      ...options,
      sourceLabel: validSheetNames.length > 1 ? `${file.name} (${sheetName})` : file.name,
    });

    totalRowsScanned += sheetResult.totalRowsScanned;
    for (const col of sheetResult.detectedColumns) {
      allDetectedCols.add(col);
    }
    for (const m of sheetResult.matchedCurrentStudents) {
      const prev = mergedMatched.get(m.student.id);
      if (!prev) {
        mergedMatched.set(m.student.id, m);
      } else {
        const mergedPatch: Partial<Record<AwlyaaColumnKey, string>> = { ...prev.patch };
        for (const [k, v] of Object.entries(m.patch) as Array<[AwlyaaColumnKey, string | undefined]>) {
          if (v) mergedPatch[k] = v;
        }
        mergedMatched.set(m.student.id, {
          student: m.student,
          patch: mergedPatch,
          matchReason: prev.matchReason || m.matchReason,
        });
      }
    }
    for (const ext of sheetResult.externalAccounts) {
      const display = ext.fullName || `${ext.lastName} ${ext.firstName}`.trim();
      const normName = normalizeMatchKey(display);
      const emailKey = ext.portalEmail.toLowerCase();
      const exactKey = `${normName}|${emailKey}`;
      const nameOnlyKey = Array.from(mergedExternal.keys()).find((k) => k.startsWith(`${normName}|`));
      const targetKey =
        mergedExternal.has(exactKey)
          ? exactKey
          : !emailKey && nameOnlyKey
            ? nameOnlyKey
            : emailKey && mergedExternal.has(`${normName}|`)
              ? `${normName}|`
              : exactKey;

      const prev = mergedExternal.get(targetKey);
      if (prev) {
        const merged = mergeExternalAccountRecords(prev, ext);
        if (targetKey !== exactKey && merged.portalEmail) {
          mergedExternal.delete(targetKey);
          mergedExternal.set(`${normName}|${merged.portalEmail.toLowerCase()}`, merged);
        } else {
          mergedExternal.set(targetKey, merged);
        }
      } else {
        mergedExternal.set(exactKey, ext);
      }
    }
    allUnmatched.push(...sheetResult.unmatchedLines);
  }

  const matchedArr = Array.from(mergedMatched.values());
  const externalArr = Array.from(mergedExternal.values());
  return {
    matchedCurrentStudents: matchedArr,
    externalAccounts: externalArr,
    unmatchedLines: allUnmatched,
    totalRowsScanned,
    detectedColumns: Array.from(allDetectedCols),
    sourceLabel: file.name,
    emailsExtracted:
      matchedArr.filter((m) => Boolean(m.patch.portalEmail)).length +
      externalArr.filter((e) => Boolean(e.portalEmail)).length,
    passwordsExtracted:
      matchedArr.filter((m) => Boolean(m.patch.portalPassword)).length +
      externalArr.filter((e) => Boolean(e.portalPassword)).length,
    phonesExtracted:
      matchedArr.filter((m) => Boolean(m.patch.parentPhone)).length +
      externalArr.filter((e) => Boolean(e.parentPhone)).length,
  };
}

export function parseAwlyaaTextInput(
  rawText: string,
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    importMode: AwlyaaImportMode;
    scopeMatchToFilter?: boolean;
    sourceLabel?: string;
  },
): AwlyaaParsedImportResult {
  const grid = parseTextToGrid(rawText);
  return parseAwlyaaGrid(grid, allStudents, {
    ...options,
    sourceLabel: options.sourceLabel || 'نص ملصق',
  });
}

export function parseAwlyaaGrid(
  grid: string[][],
  allStudents: Student[],
  options: {
    levelFilter: 'all' | MiddleLevel;
    classFilter: string;
    importMode: AwlyaaImportMode;
    scopeMatchToFilter?: boolean;
    sourceLabel: string;
  },
): AwlyaaParsedImportResult {
  if (grid.length === 0) {
    return {
      matchedCurrentStudents: [],
      externalAccounts: [],
      unmatchedLines: [],
      totalRowsScanned: 0,
      detectedColumns: [],
      sourceLabel: options.sourceLabel,
      emailsExtracted: 0,
      passwordsExtracted: 0,
      phonesExtracted: 0,
    };
  }

  const scopedStudents = options.scopeMatchToFilter
    ? allStudents.filter((s) => {
        if (options.levelFilter !== 'all' && s.level !== options.levelFilter) return false;
        if (options.classFilter !== 'all' && s.className !== options.classFilter) return false;
        return true;
      })
    : allStudents;

  const byNationalId = new Map<string, Student>();
  const byFullName = new Map<string, Student[]>();
  const byCollapsedName = new Map<string, Student[]>();

  for (const s of scopedStudents) {
    if (s.nationalId) byNationalId.set(s.nationalId.toLowerCase(), s);
    if (s.enrollmentNumber) byNationalId.set(s.enrollmentNumber.toLowerCase(), s);
    if (s.barcode) byNationalId.set(s.barcode.toLowerCase(), s);

    const normFull = normalizeMatchKey(s.fullName);
    const normCombined = normalizeMatchKey(`${s.lastName} ${s.firstName}`);
    const normRev = normalizeMatchKey(`${s.firstName} ${s.lastName}`);

    for (const key of [normFull, normCombined, normRev]) {
      if (!key) continue;
      const list = byFullName.get(key) || [];
      if (!list.includes(s)) list.push(s);
      byFullName.set(key, list);

      const collapsed = normalizeCollapsedArabicKey(key);
      if (collapsed) {
        const cList = byCollapsedName.get(collapsed) || [];
        if (!cList.includes(s)) cList.push(s);
        byCollapsedName.set(collapsed, cList);
      }
    }
  }

  const analyzeHeaderRow = (cells: string[]) => {
    const hasLiteralData = cells.some(
      (c) => EMAIL_IN_TEXT_RE.test(c) || Boolean(extractAlgerianPhoneStrict(c)),
    );
    if (hasLiteralData) return null;

    const detected = new Map<number, ColumnRole>();
    const rowExtraEmails: number[] = [];
    const rowExtraPws: number[] = [];
    const rowExtraPhones: number[] = [];

    for (let c = 0; c < cells.length; c += 1) {
      const role = detectColumnRole(cells[c]);
      if (!role) continue;
      if (!Array.from(detected.values()).includes(role)) {
        detected.set(c, role);
      } else if (role === 'portalEmail') {
        rowExtraEmails.push(c);
      } else if (role === 'portalPassword') {
        rowExtraPws.push(c);
      } else if (role === 'parentPhone') {
        rowExtraPhones.push(c);
      }
    }

    const roles = Array.from(detected.values());
    const hasNameRole =
      roles.includes('lastName') || roles.includes('firstName') || roles.includes('fullName');
    const hasPortalRole =
      roles.includes('portalEmail') ||
      roles.includes('portalPassword') ||
      roles.includes('parentPhone');

    if (detected.size < 2 || (!hasNameRole && !hasPortalRole)) return null;

    const score =
      detected.size * 10 +
      (roles.includes('portalEmail') ? 8 : 0) +
      (roles.includes('portalPassword') ? 8 : 0) +
      (roles.includes('parentPhone') ? 6 : 0) +
      (hasNameRole ? 5 : 0);

    return {
      detected,
      rowExtraEmails,
      rowExtraPws,
      rowExtraPhones,
      score,
    };
  };

  // 1. Detect best header row in first 80 rows (scoring highest role coverage)
  let headerRowIdx = -1;
  let colRoleByIndex = new Map<number, ColumnRole>();
  let extraEmailCols: number[] = [];
  let extraPwCols: number[] = [];
  let extraPhoneCols: number[] = [];
  let bestHeaderScore = 0;

  const scanLimit = Math.min(grid.length, 80);
  for (let r = 0; r < scanLimit; r += 1) {
    const analyzed = analyzeHeaderRow(grid[r]);
    if (analyzed && analyzed.score > bestHeaderScore) {
      bestHeaderScore = analyzed.score;
      headerRowIdx = r;
      colRoleByIndex = analyzed.detected;
      extraEmailCols = analyzed.rowExtraEmails;
      extraPwCols = analyzed.rowExtraPws;
      extraPhoneCols = analyzed.rowExtraPhones;
    }
  }

  const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;

  // 2. Content-Based Smart Column Inference across up to 400 rows
  const sampleEnd = Math.min(grid.length, startRow + 400);
  const maxCols = Math.max(...grid.slice(startRow, sampleEnd).map((r) => r.length), 0);

  const hasRole = (role: ColumnRole) => Array.from(colRoleByIndex.values()).includes(role);
  const findRoleCol = (role: ColumnRole): number => {
    for (const [idx, r] of colRoleByIndex.entries()) {
      if (r === role) return idx;
    }
    return -1;
  };

  if (maxCols > 0) {
    // 2a. Infer or validate Email column
    if (!hasRole('portalEmail')) {
      let bestEmailCol = -1;
      let bestEmailHits = 0;
      for (let c = 0; c < maxCols; c += 1) {
        if (colRoleByIndex.has(c)) continue;
        let hits = 0;
        for (let r = startRow; r < sampleEnd; r += 1) {
          const val = grid[r]?.[c] || '';
          if (extractEmailAndRemainder(val).email) hits += 1;
        }
        if (hits > bestEmailHits) {
          bestEmailHits = hits;
          bestEmailCol = c;
        }
      }
      if (bestEmailCol >= 0 && bestEmailHits >= 1) {
        colRoleByIndex.set(bestEmailCol, 'portalEmail');
      }
    }

    // 2b. Infer Phone column BEFORE Password so phone numbers never steal the password column!
    if (!hasRole('parentPhone')) {
      let bestPhoneCol = -1;
      let bestPhoneHits = 0;
      for (let c = 0; c < maxCols; c += 1) {
        if (colRoleByIndex.has(c)) continue;
        let nonEmpty = 0;
        let phoneHits = 0;
        for (let r = startRow; r < sampleEnd; r += 1) {
          const val = cleanCellValue(grid[r]?.[c] || '');
          if (!val || isPlaceholderValue(val)) continue;
          nonEmpty += 1;
          if (extractAlgerianPhoneStrict(val)) phoneHits += 1;
        }
        if (nonEmpty === 0) continue;
        if (
          (phoneHits >= 2 && phoneHits >= Math.ceil(nonEmpty * 0.45)) ||
          (nonEmpty <= 2 && phoneHits === nonEmpty)
        ) {
          if (phoneHits > bestPhoneHits) {
            bestPhoneHits = phoneHits;
            bestPhoneCol = c;
          }
        }
      }
      if (bestPhoneCol >= 0) {
        colRoleByIndex.set(bestPhoneCol, 'parentPhone');
      }
    }

    // 2c. Infer Password column if missing from headers
    const emailColIdx = findRoleCol('portalEmail');
    if (!hasRole('portalPassword')) {
      let bestPwCol = -1;
      let bestPwScore = 0;

      for (let c = 0; c < maxCols; c += 1) {
        if (colRoleByIndex.has(c)) continue;
        let nonEmpty = 0;
        let pwLikes = 0;
        let sequentialNums = 0;
        let knownStudentIdHits = 0;
        let phoneLikes = 0;

        for (let r = startRow; r < sampleEnd; r += 1) {
          const val = cleanCellValue(grid[r]?.[c] || '');
          if (!val || isPlaceholderValue(val)) continue;
          nonEmpty += 1;
          if (/^\d{1,3}$/.test(toAsciiDigits(val)) && c === 0) sequentialNums += 1;
          if (byNationalId.has(val.toLowerCase())) knownStudentIdHits += 1;
          if (extractAlgerianPhoneStrict(val)) phoneLikes += 1;
          if (
            isLikelyPasswordToken(
              val,
              emailColIdx >= 0 && Math.abs(c - emailColIdx) === 1,
              byNationalId,
            )
          ) {
            pwLikes += 1;
          }
        }

        if (nonEmpty === 0) continue;
        if (sequentialNums >= Math.ceil(nonEmpty * 0.7)) continue;
        if (knownStudentIdHits >= Math.ceil(nonEmpty * 0.5)) continue;
        if (phoneLikes >= Math.ceil(nonEmpty * 0.45) && phoneLikes >= 2) continue;

        const ratio = pwLikes / nonEmpty;
        if (pwLikes < 1 || (nonEmpty > 3 && ratio < 0.18)) continue;

        let score = pwLikes * 2 + ratio * 5;
        if (emailColIdx >= 0 && (c === emailColIdx + 1 || c === emailColIdx - 1)) {
          score += 12;
        }
        if (score > bestPwScore) {
          bestPwScore = score;
          bestPwCol = c;
        }
      }

      if (bestPwCol >= 0) {
        colRoleByIndex.set(bestPwCol, 'portalPassword');
      }
    }
  }

  const detectedColumnsSet = new Set<string>(
    Array.from(colRoleByIndex.values()).map((r) => COLUMN_ROLE_LABELS[r]),
  );
  const matchedMap = new Map<string, AwlyaaMatchedStudentPatch>();
  const externalMap = new Map<string, AwlyaaExternalInput>();
  const unmatchedLines: string[] = [];
  let totalRowsScanned = 0;

  const findSmartStudentMatch = (params: {
    nationalId: string;
    lastName: string;
    firstName: string;
    fullName: string;
    birthDate: string;
    className: string;
  }): { student: Student; reason: string } | null => {
    const nidKey = params.nationalId.toLowerCase();
    if (nidKey && byNationalId.has(nidKey)) {
      return { student: byNationalId.get(nidKey)!, reason: 'مطابقة برقم التعريف' };
    }

    const rBirth = normalizeBirthDateKey(params.birthDate);
    const rClass = normalizeClassKey(params.className);

    const pickDisambiguated = (candidates: Student[] | undefined, baseReason: string) => {
      if (!candidates || candidates.length === 0) return null;
      if (candidates.length === 1) return { student: candidates[0], reason: baseReason };
      if (rBirth) {
        const birthMatches = candidates.filter((s) => normalizeBirthDateKey(s.birthDate) === rBirth);
        if (birthMatches.length === 1) {
          return { student: birthMatches[0], reason: 'مطابقة بالاسم وتاريخ الازدياد' };
        }
      }
      if (rClass) {
        const classMatches = candidates.filter((s) => normalizeClassKey(s.className) === rClass);
        if (classMatches.length === 1) {
          return { student: classMatches[0], reason: 'مطابقة بالاسم والقسم' };
        }
      }
      return null;
    };

    const nameCandidatesKeys: string[] = [];
    if (params.lastName && params.firstName && params.firstName !== '—') {
      nameCandidatesKeys.push(
        normalizeMatchKey(`${params.lastName} ${params.firstName}`),
        normalizeMatchKey(`${params.firstName} ${params.lastName}`),
      );
    }
    if (params.fullName) {
      nameCandidatesKeys.push(normalizeMatchKey(params.fullName));
    }

    for (const k of nameCandidatesKeys) {
      if (!k) continue;
      const exactHit = pickDisambiguated(byFullName.get(k), 'مطابقة باللقب والاسم');
      if (exactHit) return exactHit;
      const collapsedHit = pickDisambiguated(
        byCollapsedName.get(normalizeCollapsedArabicKey(k)),
        'مطابقة ذكية للاسم',
      );
      if (collapsedHit) return collapsedHit;
    }

    if (!params.fullName && !params.lastName) return null;
    let bestStudent: Student | null = null;
    let bestScore = 0;
    let secondBestScore = 0;

    for (const s of scopedStudents) {
      let score = scoreNameSimilarity(params.fullName, params.lastName, params.firstName, s);
      if (score < 0.72) continue;

      if (rBirth) {
        const sBirth = normalizeBirthDateKey(s.birthDate);
        if (sBirth && sBirth === rBirth) score += 0.14;
      }
      if (rClass) {
        const sClass = normalizeClassKey(s.className);
        if (sClass && sClass === rClass) score += 0.08;
      }

      if (score > bestScore) {
        secondBestScore = bestScore;
        bestScore = score;
        bestStudent = s;
      } else if (score > secondBestScore) {
        secondBestScore = score;
      }
    }

    if (bestStudent && bestScore >= 0.84 && bestScore - secondBestScore >= 0.06) {
      return { student: bestStudent, reason: 'مطابقة ذكية متقاربة' };
    }

    return null;
  };

  for (let r = startRow; r < grid.length && totalRowsScanned < MAX_IMPORT_ROWS; r += 1) {
    const cells = grid[r].map((c) => cleanCellValue(c));
    const nonEmptyCells = cells.filter((c) => c.length > 0);
    if (nonEmptyCells.length === 0) continue;

    // Dynamically handle repeated or per-class shifted header blocks within the same sheet
    const midHeader = analyzeHeaderRow(cells);
    if (midHeader) {
      colRoleByIndex = midHeader.detected;
      extraEmailCols = midHeader.rowExtraEmails;
      extraPwCols = midHeader.rowExtraPws;
      extraPhoneCols = midHeader.rowExtraPhones;
      for (const role of colRoleByIndex.values()) {
        detectedColumnsSet.add(COLUMN_ROLE_LABELS[role]);
      }
      continue;
    }

    const joined = nonEmptyCells.join(' ');
    if (
      /^(#|رقم|الرقم|اللقب|الاسم|الإسم|التلميذ|البريد|الهاتف|mot de passe|nom|الجمهوريه|وزاره|مديريه|متوسطه)/i.test(
        nonEmptyCells[0],
      ) &&
      !nonEmptyCells.some(
        (c) => EMAIL_IN_TEXT_RE.test(c) || Boolean(extractAlgerianPhoneStrict(c)),
      )
    ) {
      continue;
    }

    totalRowsScanned += 1;

    let nationalId = '';
    let lastName = '';
    let firstName = '';
    let fullName = '';
    let birthDate = '';
    let className = '';
    let parentPhone = '';
    let portalEmail = '';
    let portalPassword = '';
    let invalidEmailHint = '';
    let bemFeeRaw = '';
    let streamBranch = '';
    let portalStatusRaw = '';
    let notes = '';

    const hasStructuredRoles = colRoleByIndex.size > 0;

    if (hasStructuredRoles) {
      const consumed = new Set<number>();
      const getByRole = (role: ColumnRole): string => {
        const idx = findRoleCol(role);
        if (idx >= 0 && idx < cells.length) {
          consumed.add(idx);
          return cells[idx].trim();
        }
        return '';
      };

      nationalId = normalizeBarcode(getByRole('nationalId'));
      lastName = sanitizeText(getByRole('lastName'), FIELD_LIMITS.SHORT_NAME_MAX);
      firstName = sanitizeText(getByRole('firstName'), FIELD_LIMITS.SHORT_NAME_MAX);
      const rawFull = getByRole('fullName');
      birthDate = sanitizeText(getByRole('birthDate'), 10);
      className = sanitizeText(getByRole('className'), FIELD_LIMITS.CLASS_NAME_MAX);

      const rawPhoneCell = getByRole('parentPhone');
      parentPhone = normalizePhoneFromColumn(rawPhoneCell);
      if (!parentPhone) {
        for (const pCol of extraPhoneCols) {
          if (pCol >= 0 && pCol < cells.length && !consumed.has(pCol)) {
            const extraPhone = normalizePhoneFromColumn(cells[pCol]);
            if (extraPhone) {
              parentPhone = extraPhone;
              consumed.add(pCol);
              break;
            }
          }
        }
      }

      const rawEmailCell = getByRole('portalEmail');
      const extracted = extractEmailAndRemainder(rawEmailCell);
      if (extracted.email) {
        portalEmail = extracted.email;
      } else if (rawEmailCell && !isPlaceholderValue(rawEmailCell)) {
        invalidEmailHint = rawEmailCell;
      }

      const pwColIdx = findRoleCol('portalPassword');
      const rawPwCell = getByRole('portalPassword');
      const pwCellEmailCheck = extractEmailAndRemainder(rawPwCell);
      if (pwCellEmailCheck.email) {
        // Password and Email columns swapped in this row or combined!
        if (!portalEmail) {
          portalEmail = pwCellEmailCheck.email;
        }
        if (pwCellEmailCheck.remainder && !isPlaceholderValue(pwCellEmailCheck.remainder)) {
          portalPassword = cleanPasswordCandidate(pwCellEmailCheck.remainder);
        }
        // If email column actually contained the password, rescue it!
        if (
          !portalPassword &&
          invalidEmailHint &&
          isLikelyPasswordToken(invalidEmailHint, true, byNationalId)
        ) {
          portalPassword = cleanPasswordCandidate(invalidEmailHint);
          invalidEmailHint = '';
        }
      } else if (rawPwCell && !isPlaceholderValue(rawPwCell)) {
        portalPassword = cleanPasswordCandidate(rawPwCell);
      }

      if (
        !portalPassword &&
        extracted.remainder &&
        isLikelyPasswordToken(extracted.remainder, true, byNationalId)
      ) {
        portalPassword = cleanPasswordCandidate(extracted.remainder);
      }

      bemFeeRaw = getByRole('bemFeeStatus');
      streamBranch = normalizeStreamBranch(getByRole('streamBranch'));
      portalStatusRaw = getByRole('portalStatus');
      notes = sanitizeText(getByRole('notes'), FIELD_LIMITS.NOTES_MAX);

      // Per-row fallback rescue if mapped email cell was blank/swapped/shifted
      let rescuedEmailCol = findRoleCol('portalEmail');
      if (!portalEmail) {
        const emailScanOrder = [
          ...extraEmailCols.filter((idx) => idx < cells.length && !consumed.has(idx)),
          ...cells
            .map((_, idx) => idx)
            .filter((idx) => !consumed.has(idx) && !extraEmailCols.includes(idx)),
        ];
        for (const idx of emailScanOrder) {
          const res = extractEmailAndRemainder(cells[idx]);
          if (res.email) {
            portalEmail = res.email;
            rescuedEmailCol = idx;
            consumed.add(idx);
            if (!portalPassword && res.remainder && !isPlaceholderValue(res.remainder)) {
              portalPassword = cleanPasswordCandidate(res.remainder);
            }
            break;
          }
        }
      }

      // Rescue Phone from any unconsumed cell BEFORE fallback password scan so phones don't masquerade as passwords
      if (!parentPhone) {
        for (let idx = 0; idx < cells.length; idx += 1) {
          if (consumed.has(idx)) continue;
          const strictPhone = extractAlgerianPhoneStrict(cells[idx]);
          if (strictPhone) {
            parentPhone = strictPhone;
            consumed.add(idx);
            break;
          }
        }
      }

      // Per-row fallback rescue if mapped password cell was blank, merged into an adjacent column, or shifted
      if (!portalPassword) {
        for (const pIdx of extraPwCols) {
          if (pIdx < 0 || pIdx >= cells.length || consumed.has(pIdx)) continue;
          const cellTxt = cells[pIdx];
          if (cellTxt && !isPlaceholderValue(cellTxt) && !EMAIL_IN_TEXT_RE.test(cellTxt)) {
            portalPassword = cleanPasswordCandidate(cellTxt);
            consumed.add(pIdx);
            break;
          }
        }
      }

      if (!portalPassword) {
        const neighborCandidates: number[] = [
          ...(pwColIdx >= 0 ? [pwColIdx + 1, pwColIdx - 1] : []),
          ...(rescuedEmailCol >= 0
            ? [rescuedEmailCol + 1, rescuedEmailCol - 1, rescuedEmailCol + 2, rescuedEmailCol - 2]
            : []),
        ];
        for (const nIdx of neighborCandidates) {
          if (nIdx < 0 || nIdx >= cells.length || consumed.has(nIdx)) continue;
          const cellTxt = cells[nIdx];
          if (isLikelyPasswordToken(cellTxt, true, byNationalId)) {
            portalPassword = cleanPasswordCandidate(cellTxt);
            consumed.add(nIdx);
            break;
          }
        }
      }

      if (!portalPassword) {
        for (let idx = 0; idx < cells.length; idx += 1) {
          if (consumed.has(idx)) continue;
          const labeled = extractLabeledPasswordFromText(cells[idx]);
          if (labeled) {
            portalPassword = labeled;
            consumed.add(idx);
            break;
          }
        }
      }

      if (!portalPassword) {
        // Final rescue scan across any remaining unconsumed cells that look like passwords
        for (let idx = 0; idx < cells.length; idx += 1) {
          if (consumed.has(idx)) continue;
          const c = cells[idx];
          if (!c || isPlaceholderValue(c)) continue;
          if (idx === 0 && cells.length >= 3 && /^\d{1,3}$/.test(toAsciiDigits(c))) continue;
          if (normalizeBirthDateKey(c)) continue;
          if (byNationalId.has(c.toLowerCase()) || /^\d{13,20}$/.test(toAsciiDigits(c))) continue;
          if (extractAlgerianPhoneStrict(c)) continue;
          if (isLikelyPasswordToken(c, false, byNationalId)) {
            portalPassword = cleanPasswordCandidate(c);
            consumed.add(idx);
            break;
          }
        }
      }

      if (lastName || firstName) {
        if (!lastName || !firstName) {
          const split = splitFullNameTokens(`${lastName} ${firstName}`.trim());
          lastName = lastName || split.lastName;
          firstName = firstName || split.firstName;
        }
        fullName = sanitizeText(
          `${lastName} ${firstName === '—' ? '' : firstName}`.trim(),
          FIELD_LIMITS.FULL_NAME_MAX,
        );
      } else if (rawFull) {
        const split = splitFullNameTokens(rawFull);
        lastName = split.lastName;
        firstName = split.firstName;
        fullName = split.fullName;
      } else {
        // Unmapped name columns (e.g. headerless sheet where only email/password/phone columns were inferred)
        const nameTokens: string[] = [];
        for (let idx = 0; idx < cells.length; idx += 1) {
          if (consumed.has(idx)) continue;
          const c = cells[idx];
          if (!c || isPlaceholderValue(c)) continue;
          if (idx === 0 && cells.length >= 3 && /^\d{1,3}$/.test(toAsciiDigits(c))) {
            consumed.add(idx);
            continue;
          }
          if (!birthDate && normalizeBirthDateKey(c)) {
            birthDate = sanitizeText(c, 10);
            consumed.add(idx);
            continue;
          }
          if (!className && /^[1-4]\s*(?:م|am)\s*\d{1,2}$/i.test(toAsciiDigits(c))) {
            className = sanitizeText(c, FIELD_LIMITS.CLASS_NAME_MAX);
            consumed.add(idx);
            continue;
          }
          if (!parentPhone) {
            const pHit = extractAlgerianPhoneStrict(c);
            if (pHit) {
              parentPhone = pHit;
              consumed.add(idx);
              continue;
            }
          }
          if (!nationalId && (byNationalId.has(c.toLowerCase()) || /^\d{13,20}$/.test(toAsciiDigits(c)))) {
            nationalId = normalizeBarcode(c);
            consumed.add(idx);
            continue;
          }
          const feeVal = normalizeBemFeeStatus(c);
          if (feeVal && !bemFeeRaw) {
            bemFeeRaw = feeVal;
            consumed.add(idx);
            continue;
          }
          const stVal = normalizePortalStatus(c);
          if (stVal && !portalStatusRaw) {
            portalStatusRaw = stVal;
            consumed.add(idx);
            continue;
          }
          if (
            !/[\u0621-\u064A]/.test(c) &&
            !portalPassword &&
            isLikelyPasswordToken(c, false, byNationalId)
          ) {
            portalPassword = cleanPasswordCandidate(c);
            consumed.add(idx);
            continue;
          }
          if (/[\u0621-\u064AA-Za-z]/.test(c)) {
            nameTokens.push(c);
          }
        }

        if (nameTokens.length >= 2) {
          lastName = sanitizeText(nameTokens[0], FIELD_LIMITS.SHORT_NAME_MAX);
          firstName = sanitizeText(nameTokens[1], FIELD_LIMITS.SHORT_NAME_MAX);
          fullName = sanitizeText(`${lastName} ${firstName}`, FIELD_LIMITS.FULL_NAME_MAX);
        } else if (nameTokens.length === 1) {
          const split = splitFullNameTokens(nameTokens[0]);
          lastName = split.lastName;
          firstName = split.firstName;
          fullName = split.fullName;
        }
      }
    } else {
      // Headless heuristic extraction: extract Email + Phone + Password cleanly
      const consumed = new Set<number>();
      let emailIdx = -1;

      // Pass 1: Email (plus combined email/password in same cell)
      for (let idx = 0; idx < cells.length; idx += 1) {
        const c = cells[idx];
        if (!c) continue;
        const { email, remainder } = extractEmailAndRemainder(c);
        if (email) {
          portalEmail = email;
          emailIdx = idx;
          consumed.add(idx);
          if (remainder && isLikelyPasswordToken(remainder, true, byNationalId)) {
            portalPassword = cleanPasswordCandidate(remainder);
          }
          break;
        }
      }

      // Pass 2: Phone number (consume before Password & National ID checks)
      for (let idx = 0; idx < cells.length; idx += 1) {
        if (consumed.has(idx)) continue;
        const phone = extractAlgerianPhoneStrict(cells[idx]);
        if (phone) {
          parentPhone = phone;
          consumed.add(idx);
          break;
        }
      }

      // Pass 3: Password adjacent to Email
      if (!portalPassword && emailIdx >= 0) {
        for (const neighborIdx of [emailIdx + 1, emailIdx - 1, emailIdx + 2, emailIdx - 2]) {
          if (
            neighborIdx >= 0 &&
            neighborIdx < cells.length &&
            !consumed.has(neighborIdx) &&
            isLikelyPasswordToken(cells[neighborIdx], true, byNationalId)
          ) {
            portalPassword = cleanPasswordCandidate(cells[neighborIdx]);
            consumed.add(neighborIdx);
            break;
          }
        }
      }

      // Pass 4: Row index, National ID, BirthDate, Class, BEM, Status
      for (let idx = 0; idx < cells.length; idx += 1) {
        if (consumed.has(idx)) continue;
        const c = cells[idx];
        if (!c || isPlaceholderValue(c)) {
          consumed.add(idx);
          continue;
        }
        if (idx === 0 && cells.length >= 3 && /^\d{1,3}$/.test(toAsciiDigits(c))) {
          consumed.add(idx);
          continue;
        }
        if (normalizeBirthDateKey(c) && !birthDate) {
          birthDate = sanitizeText(c, 10);
          consumed.add(idx);
          continue;
        }
        if (/^[1-4]\s*(?:م|am)\s*\d{1,2}$/i.test(toAsciiDigits(c)) && !className) {
          className = sanitizeText(c, FIELD_LIMITS.CLASS_NAME_MAX);
          consumed.add(idx);
          continue;
        }
        if (
          !nationalId &&
          (byNationalId.has(c.toLowerCase()) || /^\d{13,20}$/.test(toAsciiDigits(c)))
        ) {
          nationalId = normalizeBarcode(c);
          consumed.add(idx);
          continue;
        }
        const feeVal = normalizeBemFeeStatus(c);
        if (feeVal && !bemFeeRaw) {
          bemFeeRaw = feeVal;
          consumed.add(idx);
          continue;
        }
        const stVal = normalizePortalStatus(c);
        if (stVal && !portalStatusRaw) {
          portalStatusRaw = stVal;
          consumed.add(idx);
          continue;
        }
      }

      // Pass 5: Remaining tokens -> labeled/password fallback + student name tokens
      const nameTokens: string[] = [];
      for (let idx = 0; idx < cells.length; idx += 1) {
        if (consumed.has(idx)) continue;
        const c = cells[idx];
        if (!c || isPlaceholderValue(c)) continue;
        if (!portalPassword) {
          const labeled = extractLabeledPasswordFromText(c);
          if (labeled) {
            portalPassword = labeled;
            consumed.add(idx);
            continue;
          }
          if (isLikelyPasswordToken(c, false, byNationalId)) {
            portalPassword = cleanPasswordCandidate(c);
            consumed.add(idx);
            continue;
          }
        }
        nameTokens.push(c);
      }

      if (nameTokens.length >= 2) {
        lastName = sanitizeText(nameTokens[0], FIELD_LIMITS.SHORT_NAME_MAX);
        firstName = sanitizeText(nameTokens[1], FIELD_LIMITS.SHORT_NAME_MAX);
        fullName = sanitizeText(`${lastName} ${firstName}`, FIELD_LIMITS.FULL_NAME_MAX);
        if (nameTokens[2] && !streamBranch) {
          streamBranch = normalizeStreamBranch(nameTokens[2]);
        }
      } else if (nameTokens.length === 1) {
        const split = splitFullNameTokens(nameTokens[0]);
        lastName = split.lastName;
        firstName = split.firstName;
        fullName = split.fullName;
      }
    }

    // Final validation of portalEmail
    if (portalEmail && !FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(portalEmail)) {
      const rescued = extractEmailAndRemainder(portalEmail);
      if (rescued.email && FIELD_LIMITS.PORTAL_EMAIL_PATTERN.test(rescued.email)) {
        portalEmail = rescued.email;
        if (
          !portalPassword &&
          rescued.remainder &&
          isLikelyPasswordToken(rescued.remainder, true, byNationalId)
        ) {
          portalPassword = cleanPasswordCandidate(rescued.remainder);
        }
      } else if (!portalPassword && !parentPhone) {
        unmatchedLines.push(`${fullName || joined.slice(0, 40)} (صيغة البريد غير صالحة: ${portalEmail})`);
        continue;
      } else {
        portalEmail = '';
      }
    }

    if (!portalEmail && !portalPassword && !parentPhone && invalidEmailHint) {
      unmatchedLines.push(
        `${fullName || joined.slice(0, 40)} (صيغة البريد غير صالحة: ${invalidEmailHint})`,
      );
      continue;
    }

    // Smart matching with current-year students (unless importMode === 'external_only')
    const smartMatch =
      options.importMode !== 'external_only'
        ? findSmartStudentMatch({
            nationalId,
            lastName,
            firstName,
            fullName,
            birthDate,
            className,
          })
        : null;

    const bemFeeStatus = normalizeBemFeeStatus(bemFeeRaw);
    const portalStatus = normalizePortalStatus(portalStatusRaw);

    if (smartMatch) {
      const { student: foundStudent, reason: matchReason } = smartMatch;
      const patch: Partial<Record<AwlyaaColumnKey, string>> = {};
      if (parentPhone) patch.parentPhone = parentPhone;
      if (portalEmail) patch.portalEmail = portalEmail.slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX);
      if (portalPassword) patch.portalPassword = portalPassword;
      if (bemFeeStatus) patch.bemFeeStatus = bemFeeStatus;
      if (streamBranch) patch.streamBranch = streamBranch;
      if (portalStatus) {
        patch.portalStatus = portalStatus;
      } else if (portalEmail && portalPassword && !foundStudent.portalStatus) {
        patch.portalStatus = 'مسجل';
      }

      if (Object.keys(patch).length === 0) {
        unmatchedLines.push(`${foundStudent.fullName} (بدون رقم هاتف أو بريد أو رقم سري)`);
        continue;
      }

      const prevMatch = matchedMap.get(foundStudent.id);
      if (prevMatch) {
        const mergedPatch = { ...prevMatch.patch };
        for (const [k, v] of Object.entries(patch) as Array<[AwlyaaColumnKey, string | undefined]>) {
          if (v) mergedPatch[k] = v;
        }
        matchedMap.set(foundStudent.id, {
          student: foundStudent,
          patch: mergedPatch,
          matchReason: prevMatch.matchReason || matchReason,
        });
      } else {
        matchedMap.set(foundStudent.id, {
          student: foundStudent,
          patch,
          matchReason,
        });
      }
      continue;
    }

    if (options.importMode === 'current_only') {
      unmatchedLines.push(joined.slice(0, 80));
      continue;
    }

    // Not found in current year -> import as AwlyaaExternalAccount
    if (!fullName || fullName.length < FIELD_LIMITS.FULL_NAME_MIN || !lastName) {
      unmatchedLines.push(`${joined.slice(0, 80)} (اللقب والاسم غير واضحين)`);
      continue;
    }
    if (!portalEmail && !portalPassword && !parentPhone) {
      unmatchedLines.push(`${fullName} (بيانات الحساب أو رقم الهاتف غير متوفرة)`);
      continue;
    }

    const normName = normalizeMatchKey(fullName);
    const emailLower = portalEmail.toLowerCase();
    const dedupeKey = `${normName}|${emailLower}`;
    const nextExt: AwlyaaExternalInput = {
      nationalId,
      lastName,
      firstName: firstName || '—',
      fullName,
      birthDate,
      className: className || 'خارج القائمة الحالية',
      parentPhone,
      portalEmail: portalEmail.slice(0, FIELD_LIMITS.PORTAL_EMAIL_MAX),
      portalPassword,
      bemFeeStatus,
      streamBranch,
      portalStatus: portalStatus || (portalEmail && portalPassword ? 'مسجل' : 'غير مسجل'),
      sourceLabel: sanitizeText(options.sourceLabel, FIELD_LIMITS.SOURCE_LABEL_MAX),
      notes,
    };

    const existingSameNameEmptyEmailKey = emailLower
      ? `${normName}|`
      : Array.from(externalMap.keys()).find((k) => k.startsWith(`${normName}|`));
    const targetKey = externalMap.has(dedupeKey)
      ? dedupeKey
      : existingSameNameEmptyEmailKey && externalMap.has(existingSameNameEmptyEmailKey)
        ? existingSameNameEmptyEmailKey
        : dedupeKey;

    const prevExt = externalMap.get(targetKey);
    if (prevExt) {
      const merged = mergeExternalAccountRecords(prevExt, nextExt);
      if (targetKey !== dedupeKey && merged.portalEmail) {
        externalMap.delete(targetKey);
        externalMap.set(`${normName}|${merged.portalEmail.toLowerCase()}`, merged);
      } else {
        externalMap.set(targetKey, merged);
      }
    } else {
      externalMap.set(dedupeKey, nextExt);
    }
  }

  const matchedArr = Array.from(matchedMap.values());
  const externalArr = Array.from(externalMap.values());

  return {
    matchedCurrentStudents: matchedArr,
    externalAccounts: externalArr,
    unmatchedLines,
    totalRowsScanned,
    detectedColumns: Array.from(detectedColumnsSet),
    sourceLabel: options.sourceLabel,
    emailsExtracted:
      matchedArr.filter((m) => Boolean(m.patch.portalEmail)).length +
      externalArr.filter((e) => Boolean(e.portalEmail)).length,
    passwordsExtracted:
      matchedArr.filter((m) => Boolean(m.patch.portalPassword)).length +
      externalArr.filter((e) => Boolean(e.portalPassword)).length,
    phonesExtracted:
      matchedArr.filter((m) => Boolean(m.patch.parentPhone)).length +
      externalArr.filter((e) => Boolean(e.parentPhone)).length,
  };
}
