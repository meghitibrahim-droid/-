import {
  LEVEL_SHORT_PREFIX,
  LEVEL_TO_YEAR_LABEL,
  type AbsenceSession,
  type AbsenceType,
  type MiddleLevel,
  type Student,
  type StudentGender,
  type SubjectKey,
  type TermKey,
} from '../types/school';
import { normalizeArabicKey, type AppSectionId } from './universalExcelService';

export type VoiceLang = 'ar-DZ' | 'ar-SA' | 'fr-FR' | 'en-US';

export type AnalyticsVoiceQueryType =
  | 'highest'
  | 'lowest'
  | 'top_students'
  | 'struggling_students'
  | 'best_class'
  | 'worst_class'
  | 'best_subject'
  | 'worst_subject'
  | 'pass_rate'
  | 'fail_rate'
  | 'honor_students'
  | 'threshold_above'
  | 'threshold_below'
  | 'most_absent'
  | 'school_summary';

export type ParsedVoiceIntent =
  | {
      kind: 'navigate';
      target: AppSectionId | 'secret_audit';
      label: string;
      searchQuery?: string;
      rawText: string;
    }
  | {
      kind: 'lookup_student_grade';
      student: Student;
      matchedStudents?: Student[];
      matchedQuery?: string;
      term: TermKey;
      subjectKey: SubjectKey | null;
      subjectLabel: string;
      rawText: string;
      spokenSummary?: string;
    }
  | {
      kind: 'lookup_student_profile';
      student: Student;
      matchedStudents?: Student[];
      matchedQuery?: string;
      targetSection: AppSectionId;
      rawText: string;
      spokenSummary?: string;
    }
  | {
      kind: 'lookup_student_attendance';
      student: Student;
      matchedStudents?: Student[];
      matchedQuery?: string;
      rawText: string;
      spokenSummary?: string;
    }
  | {
      kind: 'lookup_class_analysis';
      className: string;
      term: TermKey;
      rawText: string;
      spokenSummary?: string;
    }
  | {
      kind: 'lookup_subject_analysis';
      subjectKey: SubjectKey;
      subjectLabel: string;
      className?: string;
      term: TermKey;
      rawText: string;
      spokenSummary?: string;
    }
  | {
      kind: 'lookup_analytics_query';
      analyticsType: AnalyticsVoiceQueryType;
      level?: MiddleLevel;
      className?: string;
      subjectKey?: SubjectKey | null;
      subjectLabel?: string;
      term: TermKey;
      threshold?: number;
      rawText: string;
      spokenSummary?: string;
    }
  | {
      kind: 'excel_export';
      rawText: string;
    }
  | {
      kind: 'excel_import';
      rawText: string;
    }
  | {
      kind: 'add_student';
      lastName: string;
      firstName: string;
      level: MiddleLevel;
      sectionNumber: string;
      className: string;
      gender: StudentGender;
      parentPhone: string;
      rawText: string;
    }
  | {
      kind: 'record_attendance';
      student: Student;
      attendanceKind: 'present' | AbsenceType;
      session: AbsenceSession;
      reason: string;
      rawText: string;
    }
  | {
      kind: 'record_grade';
      student: Student;
      score: string;
      term: TermKey;
      subjectKey: SubjectKey | null;
      subjectLabel: string;
      rawText: string;
    }
  | {
      kind: 'unknown';
      rawText: string;
    };

export interface AIResolveOutput {
  source: 'gemini' | 'local';
  intent: ParsedVoiceIntent;
  errorNote?: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}
interface SpeechRecognitionErrorEventLike {
  error: string;
}
export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isVoiceSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function speakArabicFeedback(text: string, lang: VoiceLang = 'ar-DZ'): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = 1.05;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synth restrictions
  }
}

export function convertArabicDigitsToLatin(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/فاصل[ةه]?|نقطه|٫/g, '.')
    .replace(/,/g, '.');
}

export const NAV_KEYWORDS: Array<{
  target: AppSectionId | 'secret_audit';
  label: string;
  patterns: RegExp[];
}> = [
  {
    target: 'secret_audit',
    label: 'الخانة السرية',
    patterns: [/خانه سريه|الخانات السريه|سجل النشاط|السجل السري|المراقبه|historique|audit|secret log|activity log/],
  },
  {
    target: 'analysis',
    label: 'تحليل النتائج (الأقسام والمواد)',
    patterns: [/تحليل النتائج|تحليل المواد|تحليل الاقسام|الاحصائيات|احصائيه|analyse|analysis|statistics|stats/],
  },
  {
    target: 'grades',
    label: 'المعدلات والنتائج الفصلية',
    patterns: [/المعدلات|النتائج الفصليه|النقاط|النتائج|نقطه|معدل|notes|resultats|grades|results|scores|averages/],
  },
  {
    target: 'awlyaa',
    label: 'فضاء الأولياء (Awlyaa)',
    patterns: [/فضاء الاولياء|اولياء الامور|الاولياء|awlyaa|بوابه الاولياء|parents|parent portal/],
  },
  {
    target: 'notifications',
    label: 'إشعار الأولياء',
    patterns: [/اشعار|اشعارات|استدعاء|انذار|مراسله الولي|notification|notifications|summons|alerts/],
  },
  {
    target: 'years',
    label: 'السنوات الدراسية والأرشيف',
    patterns: [/السنوات|السنه الدراسيه|الارشيف|سنوات سابقه|سنه جديده|archive|annee|academic year|years/],
  },
  {
    target: 'fingerprint',
    label: 'تسجيل وحضور البصمة',
    patterns: [/البصمه|بصمه|empreinte|fingerprint|biometric/],
  },
  {
    target: 'face',
    label: 'التسجيل والحضور بالوجه',
    patterns: [/الوجه|التعرف علي الوجه|وجه|visage|face|face recognition/],
  },
  {
    target: 'scanner',
    label: 'الحضور والغياب بالكود بار',
    patterns: [/كود ?بار|الباركود|الماسح|qr|الحضور بالكود|حضور وغياب|scanner|barcode|attendance/],
  },
  {
    target: 'students',
    label: 'التلاميذ ودفتر المراسلة',
    patterns: [/التلاميذ|قائمه التلاميذ|دفتر المراسله|تلميذ جديد|eleve|student|students|pupils/],
  },
  {
    target: 'settings',
    label: 'الإعدادات والطاقم',
    patterns: [/الاعدادات|الطاقم|اعدادات|الاداره|parametres|settings|staff|admin/],
  },
  {
    target: 'dashboard',
    label: 'لوحة المتابعة اليومية',
    patterns: [/الرئيسيه|لوحه المتابعه|لوحه التحكم|الصفحه الاولي|accueil|dashboard|home|main/],
  },
];

export const SUBJECT_PATTERNS: Array<{ key: SubjectKey; label: string; regex: RegExp }> = [
  { key: 'arabic', label: 'اللغة العربية', regex: /عربيه|اللغه العربيه|عربي|arabe|arabic/ },
  { key: 'math', label: 'الرياضيات', regex: /رياضيات|الرياضيات|math|mathematics/ },
  { key: 'french', label: 'اللغة الفرنسية', regex: /فرنسيه|فرنسي|francais|french/ },
  { key: 'english', label: 'اللغة الإنجليزية', regex: /انجليزيه|انجليزي|انكليزيه|anglais|english/ },
  { key: 'sciences', label: 'علوم الطبيعة والحياة', regex: /علوم طبيعيه|علوم الطبيعه|العلوم|علوم|svt|sciences|science|biology/ },
  { key: 'physics', label: 'العلوم الفيزيائية والتكنولوجيا', regex: /فيزياء|الفيزياء|فيزيائيه|physique|physics|technology/ },
  { key: 'history_geo', label: 'التاريخ والجغرافيا', regex: /تاريخ|جغرافيا|اجتماعيات|histoire|geo|history|geography/ },
  { key: 'islamic', label: 'التربية الإسلامية', regex: /اسلاميه|تربيه اسلاميه|دين|islamique|islamic/ },
  { key: 'civic', label: 'التربية المدنية', regex: /مدنيه|تربيه مدنيه|civique|civic|civics/ },
  { key: 'info', label: 'الإعلام الآلي', regex: /اعلام الي|معلوماتيه|حاسوب|informatique|info|computer|it\b/ },
  { key: 'sport', label: 'التربية البدنية والرياضية', regex: /رياضه|بدنيه|تربيه بدنيه|sport|eps|physical|\bpe\b/ },
  { key: 'art', label: 'التربية التشكيلية', regex: /تشكيلية|تشكيليه|رسم|dessin|art|drawing/ },
  { key: 'music', label: 'التربية الموسيقية', regex: /موسيقي|موسيقيه|musique|music/ },
  { key: 'amazigh', label: 'اللغة الأمازيغية', regex: /امازيغيه|امازيغ|tamazight|amazigh/ },
];

const STOP_WORDS = new Set([
  'اذهب', 'اروح', 'افتح', 'اعرض', 'اخرج', 'وريني', 'اعطني', 'جيب', 'ابحث', 'بحث', 'الي', 'إلى', 'عن', 'في', 'من',
  'معدل', 'نقطه', 'نقطة', 'نتيجه', 'نتيجة', 'النتائج', 'نتائج', 'تلميذ', 'التلميذ', 'التلميذه', 'تلميذه',
  'ما', 'هو', 'هي', 'كم', 'تحليل', 'قسم', 'فصل', 'الاول', 'الثاني', 'الثالث', 'اول', 'ثاني', 'ثالث',
  'ف1', 'ف2', 'ف3', 'ماده', 'مادة', 'للتلميذ', 'للتلميذة', 'التفاصيل', 'ملف', 'معلومات', 'هاتف', 'رقم',
  'ولي', 'الاولياء', 'فضاء', 'غياب', 'غيابات', 'تاخر', 'تاخرات', 'حضور', 'لوحه', 'متابعه', 'مع', 'او', 'و',
  'go', 'to', 'open', 'show', 'find', 'search', 'grade', 'average', 'result', 'results', 'score', 'mark',
  'student', 'of', 'for', 'the', 'in', 'aller', 'voir', 'moyenne', 'note', 'resultat', 'eleve', 'de', 'du',
]);

function normalizeLooseToken(token: string): string {
  return normalizeArabicKey(token)
    .replace(/^ال/, '')
    .replace(/^(لل|ب|ل|ك|و|ف)(?=.{3,})/, '');
}

function levenshteinSmall(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[b.length];
}

function scoreStudentMatch(normalizedTranscript: string, queryTokens: string[], stu: Student): number {
  const full = normalizeArabicKey(stu.fullName);
  if (!full) return 0;

  // Direct substring match on full name
  if (normalizedTranscript.includes(full)) {
    return full.length + 200;
  }

  // National ID or barcode match
  const compactDigits = normalizedTranscript.replace(/\s+/g, '');
  if (stu.nationalId && stu.nationalId.length >= 6 && compactDigits.includes(stu.nationalId)) {
    return 180;
  }
  if (stu.barcode && stu.barcode.length >= 6 && compactDigits.includes(stu.barcode.toLowerCase())) {
    return 180;
  }

  const stuTokens = full.split(/\s+/).filter((t) => t.length >= 2);
  if (stuTokens.length === 0) return 0;

  let score = 0;
  let hits = 0;
  let exactHits = 0;

  for (const sTok of stuTokens) {
    const sLoose = normalizeLooseToken(sTok);
    if (queryTokens.includes(sTok) || (sLoose.length >= 3 && queryTokens.includes(sLoose))) {
      hits += 1;
      exactHits += 1;
      score += 36 + sTok.length;
      continue;
    }
    const fuzzyHit = queryTokens.some((qTok) => {
      if (qTok.length < 3 || sLoose.length < 3) return false;
      const dist = levenshteinSmall(qTok, sLoose);
      return dist <= 1 || (sLoose.length >= 5 && dist <= 2);
    });
    if (fuzzyHit) {
      hits += 1;
      score += 22;
    }
  }

  // Require at least 2 matching tokens for high confidence, or 1 very distinctive token (>= 5 chars)
  if (hits >= 2) {
    if (stuTokens.length >= 2 && exactHits === stuTokens.length) score += 45;
    if (stu.className && normalizedTranscript.includes(normalizeArabicKey(stu.className))) {
      score += 25;
    }
    return score;
  }

  if (hits === 1 && exactHits === 1 && queryTokens.length === 1 && queryTokens[0].length >= 4) {
    return score;
  }

  return 0;
}

export function findTopStudentCandidates(
  rawText: string,
  students: Student[],
  maxCount = 45,
): Student[] {
  const norm = normalizeArabicKey(convertArabicDigitsToLatin(rawText));
  const queryTokens = norm
    .split(/\s+/)
    .map((t) => normalizeLooseToken(t))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  if (queryTokens.length === 0 && !/\d{6,}/.test(norm)) {
    return students.slice(0, Math.min(25, maxCount));
  }

  const scored: Array<{ student: Student; score: number }> = [];
  for (const stu of students) {
    const score = scoreStudentMatch(norm, queryTokens, stu);
    if (score > 0) {
      scored.push({ student: stu, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map((i) => i.student);
}

export function extractSpokenSearchQuery(rawText: string): string {
  const cleaned = convertArabicDigitsToLatin(rawText)
    .replace(/[؟?!.,،;:«»"']/g, ' ')
    .replace(/\b[1-4]\s*(?:م|am)\s*\d{1,2}\b/gi, ' ')
    .trim();

  const subjectWordSet = new Set([
    'عربيه', 'عربي', 'رياضيات', 'فرنسيه', 'فرنسي', 'انجليزيه', 'انجليزي', 'علوم', 'فيزياء',
    'تاريخ', 'جغرافيا', 'اجتماعيات', 'اسلاميه', 'مدنيه', 'معلوماتيه', 'رياضه', 'بدنيه',
    'تشكيليه', 'موسيقيه', 'امازيغيه', 'اللغه', 'التربيه', 'الفيزياء', 'الرياضيات', 'الفرنسيه',
    'الانجليزيه', 'العربيه', 'العلوم', 'math', 'arabic', 'french', 'english', 'physics', 'science',
  ]);

  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  for (const tok of rawTokens) {
    const normTok = normalizeArabicKey(tok);
    const loose = normalizeLooseToken(tok);
    if (normTok.length < 2) continue;
    if (STOP_WORDS.has(normTok) || STOP_WORDS.has(loose) || subjectWordSet.has(normTok) || subjectWordSet.has(loose)) {
      continue;
    }
    kept.push(tok);
  }
  return kept.join(' ').trim() || cleaned;
}

export function findAllMatchingStudents(
  normalizedTranscript: string,
  students: Student[],
  maxResults = 40,
): Student[] {
  const queryTokens = normalizedTranscript
    .split(/\s+/)
    .map((t) => normalizeLooseToken(t))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  if (queryTokens.length === 0 && !/\d{6,}/.test(normalizedTranscript.replace(/\s+/g, ''))) {
    return [];
  }

  // Filter out common subject words so searching "معدل الرياضيات عشير" keeps focus on "عشير"
  const subjectNoise = new Set([
    'عربيه', 'عربي', 'رياضيات', 'فرنسيه', 'فرنسي', 'انجليزيه', 'انجليزي', 'علوم', 'فيزياء',
    'تاريخ', 'جغرافيا', 'اجتماعيات', 'اسلاميه', 'مدنيه', 'معلوماتيه', 'رياضه', 'بدنيه',
    'تشكيليه', 'موسيقيه', 'امازيغيه', 'لغه', 'تربيه', 'math', 'arabic', 'french', 'english', 'physics', 'science',
  ]);
  const nameTokens = queryTokens.filter((t) => !subjectNoise.has(t));
  const activeTokens = nameTokens.length > 0 ? nameTokens : queryTokens;

  // Check for nationalId or barcode exact match first
  const compactDigits = normalizedTranscript.replace(/\s+/g, '');
  if (compactDigits.length >= 6) {
    const idHits = students.filter(
      (s) =>
        (s.nationalId && s.nationalId.length >= 6 && compactDigits.includes(s.nationalId)) ||
        (s.barcode && s.barcode.length >= 6 && compactDigits.includes(s.barcode.toLowerCase())),
    );
    if (idHits.length > 0) return idHits;
  }

  const scored: Array<{ student: Student; score: number; exactTokenHits: number; fullNameSub: boolean }> = [];

  for (const stu of students) {
    const full = normalizeArabicKey(stu.fullName);
    const last = normalizeArabicKey(stu.lastName || '');
    const first = normalizeArabicKey(stu.firstName || '');
    if (!full) continue;

    const lastTokens = last.split(/\s+/).filter((t) => t.length >= 2).map(normalizeLooseToken);
    const firstTokens = first.split(/\s+/).filter((t) => t.length >= 2).map(normalizeLooseToken);
    const fullTokens = full.split(/\s+/).filter((t) => t.length >= 2).map(normalizeLooseToken);

    const fullNameSub = full.length >= 4 && normalizedTranscript.includes(full);
    let exactTokenHits = 0;
    let fuzzyHits = 0;
    let lastMatch = false;
    let firstMatch = false;

    for (const qTok of activeTokens) {
      if (fullTokens.includes(qTok)) {
        exactTokenHits += 1;
        if (lastTokens.includes(qTok)) lastMatch = true;
        if (firstTokens.includes(qTok)) firstMatch = true;
      } else if (
        qTok.length >= 3 &&
        fullTokens.some((ft) => ft.length >= 3 && (levenshteinSmall(qTok, ft) <= 1 || (ft.length >= 5 && levenshteinSmall(qTok, ft) <= 2)))
      ) {
        fuzzyHits += 1;
      }
    }

    // If user gave a single name token (e.g. only surname "مغيت" or only first name "محمد" / "أيمن"),
    // match ALL students whose surname or first name contains that token!
    if (activeTokens.length === 1) {
      const qTok = activeTokens[0];
      if (qTok.length >= 2 && (exactTokenHits >= 1 || fuzzyHits >= 1)) {
        const score = (lastTokens.includes(qTok) ? 110 : firstTokens.includes(qTok) ? 95 : exactTokenHits > 0 ? 80 : 45) + qTok.length;
        scored.push({ student: stu, score, exactTokenHits, fullNameSub });
      }
      continue;
    }

    // Multi-token spoken query (e.g. "مغيت محمد" or "بن عودة"):
    const minNeeded = activeTokens.length >= 2 ? 2 : 1;
    const totalHits = exactTokenHits + fuzzyHits;
    if (fullNameSub || totalHits >= minNeeded) {
      const score =
        (fullNameSub ? 220 : 0) +
        exactTokenHits * 42 +
        fuzzyHits * 22 +
        (lastMatch && firstMatch ? 35 : 0) +
        (stu.className && normalizedTranscript.includes(normalizeArabicKey(stu.className)) ? 30 : 0);
      scored.push({ student: stu, score, exactTokenHits, fullNameSub });
      continue;
    }

    // Also include students matching the exact surname token if the full spoken phrase matches a family name like "بن عودة"
    if (last.length >= 3 && activeTokens.length <= 2 && lastTokens.length === activeTokens.length && lastTokens.every((lt) => activeTokens.includes(lt))) {
      scored.push({ student: stu, score: 130, exactTokenHits: lastTokens.length, fullNameSub: false });
    }
  }

  if (scored.length === 0) return [];

  // Fallback check: if there are exact full-name matches, check if there are multiple students with that exact name OR a class filter
  const explicitClass = extractExplicitClass(normalizedTranscript);
  const exactFullMatches = scored.filter((item) => item.fullNameSub);

  if (exactFullMatches.length > 0) {
    // If user explicitly mentioned a class name, narrow down to that class when present
    if (explicitClass) {
      const inClass = exactFullMatches.filter((i) => i.student.className === explicitClass);
      if (inClass.length > 0) {
        return inClass.map((i) => i.student);
      }
    }
    // Check if there are other students sharing all spoken tokens (e.g. middle-name variations)
    const maxExact = Math.max(...scored.map((s) => s.exactTokenHits));
    const strongFamilyOrFull = scored.filter((i) => i.fullNameSub || (i.exactTokenHits >= maxExact && i.exactTokenHits >= 2));
    strongFamilyOrFull.sort((a, b) => b.score - a.score || a.student.fullName.localeCompare(b.student.fullName, 'ar'));
    return strongFamilyOrFull.slice(0, maxResults).map((i) => i.student);
  }

  // Otherwise keep ALL matches meeting the best match tier (never drop duplicates!)
  const maxScore = Math.max(...scored.map((s) => s.score));
  const bestExactHits = Math.max(...scored.map((s) => s.exactTokenHits));

  let kept = scored.filter((i) => {
    if (explicitClass && i.student.className === explicitClass && i.exactTokenHits >= 1) return true;
    if (bestExactHits >= 2) {
      return i.exactTokenHits >= bestExactHits || i.score >= maxScore - 25;
    }
    if (bestExactHits === 1) {
      return i.exactTokenHits >= 1;
    }
    return i.score >= maxScore - 15;
  });

  if (explicitClass) {
    const classNarrowed = kept.filter((i) => i.student.className === explicitClass);
    if (classNarrowed.length > 0) kept = classNarrowed;
  }

  kept.sort((a, b) => b.score - a.score || a.student.fullName.localeCompare(b.student.fullName, 'ar'));
  return kept.slice(0, maxResults).map((i) => i.student);
}

export function findBestMatchingStudent(
  normalizedTranscript: string,
  students: Student[],
): Student | null {
  const all = findAllMatchingStudents(normalizedTranscript, students, 5);
  return all.length > 0 ? all[0] : null;
}

function detectTerm(text: string): TermKey {
  if (/ثالث|فصل 3|ف3|trimestre 3|term ?3|third term/.test(text)) return 'term3';
  if (/ثاني|فصل 2|ف2|trimestre 2|term ?2|second term/.test(text)) return 'term2';
  return 'term1';
}

function detectSession(text: string): AbsenceSession {
  if (/مساء|مسائي|عشيه|apres.?midi|soir|afternoon|evening/.test(text)) return 'afternoon';
  if (/يوم كامل|اليوم كامل|النهار كامل|journee|full day/.test(text)) return 'full_day';
  return 'morning';
}

function extractExplicitClass(rawText: string, availableClasses?: string[]): string | null {
  const norm = normalizeArabicKey(convertArabicDigitsToLatin(rawText));

  const compact = norm.match(/\b([1-4])\s*(?:م|am)\s*(\d{1,2})\b/i);
  if (compact) {
    const lv = `${compact[1]}AM` as MiddleLevel;
    const candidate = `${LEVEL_SHORT_PREFIX[lv]}${compact[2]}`;
    if (!availableClasses || availableClasses.includes(candidate)) return candidate;
    return candidate;
  }

  const wordMap: Array<{ re: RegExp; prefix: string }> = [
    { re: /(?:اولي|أولي|الأولي|الاولي|سنه 1|السنه الاولي|اولي متوسط)\s*(?:متوسط\s*)?(?:قسم\s*)?(\d{1,2})/, prefix: '1م' },
    { re: /(?:ثانيه|ثانية|الثانيه|الثانية|سنه 2|السنه الثانيه|ثانيه متوسط)\s*(?:متوسط\s*)?(?:قسم\s*)?(\d{1,2})/, prefix: '2م' },
    { re: /(?:ثالثه|ثالثة|الثالثه|الثالثة|سنه 3|السنه الثالثه|ثالثه متوسط)\s*(?:متوسط\s*)?(?:قسم\s*)?(\d{1,2})/, prefix: '3م' },
    { re: /(?:رابعه|رابعة|الرابعه|الرابعة|سنه 4|السنه الرابعه|رابعه متوسط)\s*(?:متوسط\s*)?(?:قسم\s*)?(\d{1,2})/, prefix: '4م' },
  ];
  for (const w of wordMap) {
    const m = norm.match(w.re);
    if (m) {
      const candidate = `${w.prefix}${m[1]}`;
      if (!availableClasses || availableClasses.includes(candidate)) return candidate;
    }
  }
  return null;
}

function parseSpokenClass(text: string): { level: MiddleLevel; sectionNumber: string; className: string } {
  let level: MiddleLevel = '1AM';
  if (/رابع|4 ?م|4 ?am|رابعه|fourth|year 4/.test(text)) level = '4AM';
  else if (/ثالث|3 ?م|3 ?am|ثالثه|third|year 3/.test(text)) level = '3AM';
  else if (/ثاني|2 ?م|2 ?am|ثانيه|second|year 2/.test(text)) level = '2AM';

  const compact = text.match(/([1-4])\s*(?:م|am)\s*(\d{1,2})/i);
  if (compact) {
    const lv = `${compact[1]}AM` as MiddleLevel;
    return {
      level: lv,
      sectionNumber: compact[2],
      className: `${LEVEL_SHORT_PREFIX[lv]}${compact[2]}`,
    };
  }
  const afterWord = text.match(/(?:قسم|فوج|رقم|اولي|ثانيه|ثالثه|رابعه|متوسط|class|section|group)\s*(\d{1,2})/i);
  const sec = afterWord ? afterWord[1] : '1';
  return {
    level,
    sectionNumber: sec,
    className: `${LEVEL_SHORT_PREFIX[level]}${sec}`,
  };
}

/**
 * Determines whether text spoken inside an inline search box is a global
 * AI/navigation/result command (e.g. "أذهب إلى معدل ...", "نتيجة ...") vs a
 * plain local search query (e.g. "عشير", "1م2").
 */
function detectAnalyticsLevel(norm: string): MiddleLevel | undefined {
  if (/(?:^|\s)(?:4\s*(?:م|am)|السنه الرابعه|سنه رابعه|الرابعه متوسط|رابعه متوسط|fourth|4th)(?:\s|$)/.test(norm)) {
    return '4AM';
  }
  if (/(?:^|\s)(?:3\s*(?:م|am)|السنه الثالثه|سنه ثالثه|الثالثه متوسط|ثالثه متوسط|third|3rd)(?:\s|$)/.test(norm)) {
    return '3AM';
  }
  if (/(?:^|\s)(?:2\s*(?:م|am)|السنه الثانيه|سنه ثانيه|الثانيه متوسط|ثانيه متوسط|second|2nd)(?:\s|$)/.test(norm)) {
    return '2AM';
  }
  if (/(?:^|\s)(?:1\s*(?:م|am)|السنه الاولي|سنه اولي|الاولي متوسط|اولي متوسط|first|1st)(?:\s|$)/.test(norm)) {
    return '1AM';
  }
  return undefined;
}

function detectAnalyticsQuery(
  rawText: string,
  norm: string,
  latinized: string,
  availableClasses?: string[],
): Extract<ParsedVoiceIntent, { kind: 'lookup_analytics_query' }> | null {
  const term = detectTerm(norm);
  const explicitClass = extractExplicitClass(latinized, availableClasses);
  const level = explicitClass ? undefined : detectAnalyticsLevel(norm);
  const subjectHit = SUBJECT_PATTERNS.find((sp) => sp.regex.test(norm)) || null;

  const base = {
    level,
    className: explicitClass || undefined,
    subjectKey: subjectHit ? subjectHit.key : null,
    subjectLabel: subjectHit ? subjectHit.label : undefined,
    term,
    rawText,
  };

  // 1. Most absent students
  if (/(اكثر|اعلي|أكثر|أعلى)\s*(?:التلاميذ\s*|تلميذ\s*|تلميذه\s*)?(غياب|غيابا|غيابات|تغيبا|تغيب)|(الاكثر|الأكثر)\s*(غياب|غيابا|غيابات)|most absent|highest absence/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'most_absent', ...base };
  }

  // 2. Best / worst class
  const mentionsClassWord = /\b(قسم|القسم|اقسام|الأقسام|الاقسام|class|classes|classe)\b/.test(norm);
  if (mentionsClassWord && !explicitClass) {
    if (/(اعلي|أعلي|احسن|أحسن|افضل|أفضل|الاعلي|الأعلي|الأفضل|الافضل|اقوي|أقوي|top|best|highest|meilleur)/.test(norm)) {
      return { kind: 'lookup_analytics_query', analyticsType: 'best_class', ...base };
    }
    if (/(اقل|أقل|ادني|أدني|اضعف|أضعف|الاقل|الأقل|الادني|الأدني|الاضعف|الأضعف|اسوا|أسوأ|worst|lowest|weakest|pire)/.test(norm)) {
      return { kind: 'lookup_analytics_query', analyticsType: 'worst_class', ...base };
    }
  }

  // 3. Best / worst subject
  const mentionsSubjectWord = /\b(ماده|الماده|مواد|المواد|subject|subjects|matiere)\b/.test(norm);
  if (mentionsSubjectWord && !subjectHit) {
    if (/(اعلي|أعلي|احسن|أحسن|افضل|أفضل|اسهل|أسهل|الاسهل|الأسهل|الاعلي|الأعلي|best|highest|easiest)/.test(norm)) {
      return { kind: 'lookup_analytics_query', analyticsType: 'best_subject', ...base };
    }
    if (/(اقل|أقل|ادني|أدني|اضعف|أضعف|اصعب|أصعب|الاصعب|الأصعب|الاقل|الأقل|الادني|الأدني|worst|lowest|hardest|most difficult)/.test(norm)) {
      return { kind: 'lookup_analytics_query', analyticsType: 'worst_subject', ...base };
    }
  }

  // 4. Score threshold queries (e.g. "فوق 15", "أقل من 10", "أكبر من 16", "تحت 8")
  const thresholdSrc = latinized
    .replace(/فصل\s*[123]/g, ' ')
    .replace(/ف\s*[123]/g, ' ')
    .replace(/term\s*[123]/gi, ' ')
    .replace(/[1-4]\s*(?:م|am)\s*\d{1,2}/gi, ' ');
  const aboveMatch = thresholdSrc.match(/(?:فوق|أكثر\s*من|اكثر\s*من|أكبر\s*من|اكبر\s*من|أعلى\s*من|اعلي\s*من|من\s*فوق|above|over|greater\s*than|>=?|>|plus\s*de)\s*(20(?:\.0{1,2})?|[01]?\d(?:\.\d{1,2})?)/i);
  if (aboveMatch) {
    const val = Number(aboveMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 20) {
      return { kind: 'lookup_analytics_query', analyticsType: 'threshold_above', threshold: val, ...base };
    }
  }
  const belowMatch = thresholdSrc.match(/(?:تحت|أقل\s*من|اقل\s*من|أدنى\s*من|ادني\s*من|دون|أصغر\s*من|اصغر\s*من|below|under|less\s*than|<=?|<|moins\s*de)\s*(20(?:\.0{1,2})?|[01]?\d(?:\.\d{1,2})?)/i);
  if (belowMatch) {
    const val = Number(belowMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 20) {
      return { kind: 'lookup_analytics_query', analyticsType: 'threshold_below', threshold: val, ...base };
    }
  }

  // 5. Pass rate / Fail rate / Honor / Struggling lists
  if (/(نسبه النجاح|معدل النجاح|كم نسبه النجاح|الناجحين|الناجحون|عدد الناجحين|pass rate|passing|reussite|taux de reussite)/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'pass_rate', ...base };
  }
  if (/(نسبه الرسوب|الراسبين|الراسبون|دون المعدل|تحت المعدل|عدد الراسبين|لم يتحصلوا|fail rate|failing|echec|below average)/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'fail_rate', ...base };
  }
  if (/(المتفوقين|المتفوقون|لوحه الشرف|الامتياز|امتياز|honor roll|honors|excellence|top performers|excellents)/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'honor_students', ...base };
  }
  if (/(المتعثرين|المتعثرون|الضعاف|يحتاجون دعم|بحاجه لدعم|struggling|weak students|en difficulte)/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'struggling_students', ...base };
  }

  // 6. Highest / Top students (e.g. "أعلى معدل", "أفضل تلميذ", "الأول في", "أحسن نقطة")
  if (/(اعلي|أعلي|احسن|أحسن|افضل|أفضل|اكبر|أكبر|الاعلي|الأعلي|الاول|الأول|اوائل|أوائل|الاوائل|الأوائل|الاحسن|الأحسن|الافضل|الأفضل|المرتبه الاولي|الرتبه الاولي|highest|best|top|maximum|max |meilleur|premier)/.test(norm) &&
    /(معدل|نتيجه|نتائج|نقطه|علامه|تلميذ|تلميذه|التلاميذ|متوسطه|قسم|اول|أوائل|average|score|grade|result|student|students|moyenne|note|eleve|class|school|رياضيات|عربيه|فرنسيه|انجليزيه|علوم|فيزياء|تاريخ|جغرافيا|اسلاميه|مدنيه|معلوماتيه|بدنيه|تشكيليه|موسيقيه|امازيغيه)/.test(norm)) {
    const isPlural = /(اوائل|أوائل|الاوائل|الأوائل|افضل\s*\d|أفضل\s*\d|top\s*\d|اعلي\s*التلاميذ|top students|best students|meilleurs)/.test(norm);
    return {
      kind: 'lookup_analytics_query',
      analyticsType: isPlural ? 'top_students' : 'highest',
      ...base,
    };
  }
  // Bare "أعلى معدل" / "أعلى نقطة"
  if (/^(اعلي معدل|أعلى معدل|اعلي نتيجه|أعلى نتيجه|اعلي نقطه|أعلى نقطه|highest average|highest grade|top score|meilleure moyenne)$/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'highest', ...base };
  }

  // 7. Lowest / Weakest students (e.g. "أقل معدل", "أدنى معدل", "أضعف نقطة", "الأخير")
  if (/(اقل|أقل|ادني|أدني|اضعف|أضعف|اسوا|أسوأ|اصغر|أصغر|الاقل|الأقل|الادني|الأدني|الاضعف|الأضعف|الاخير|الأخير|اواخر|أواخر|lowest|worst|weakest|minimum|min |plus bas|dernier)/.test(norm) &&
    /(معدل|نتيجه|نتائج|نقطه|علامه|تلميذ|تلميذه|التلاميذ|متوسطه|قسم|average|score|grade|result|student|students|moyenne|note|eleve|class|school|رياضيات|عربيه|فرنسيه|انجليزيه|علوم|فيزياء|تاريخ|جغرافيا|اسلاميه|مدنيه|معلوماتيه|بدنيه|تشكيليه|موسيقيه|امازيغيه)/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'lowest', ...base };
  }
  if (/^(اقل معدل|أقل معدل|ادني معدل|أدنى معدل|اقل نتيجه|أقل نتيجه|اقل نقطه|أقل نقطه|lowest average|lowest grade|plus basse moyenne)$/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'lowest', ...base };
  }

  // 8. Overall school / level summary (e.g. "معدل المتوسطة", "تحليل النتائج", "ملخص النتائج", "إحصائيات النتائج")
  if (/(معدل المتوسطه|معدل المؤسسه|المعدل العام للمؤسسه|تحليل النتائج العام|النتائج العامه|ملخص النتائج|احصائيات النتائج|احصائيات المتوسطه|school average|overall average|results summary|school summary|moyenne generale|bilan)/.test(norm)) {
    return { kind: 'lookup_analytics_query', analyticsType: 'school_summary', ...base };
  }

  return null;
}

export function isGlobalSmartVoiceQuery(rawText: string): boolean {
  const norm = normalizeArabicKey(convertArabicDigitsToLatin(rawText));
  if (!norm) return false;
  if (/(اذهب|اروح|افتح|اعرض|اخرج|وريني|اعطني|ما هو|ما هي|كم معدل|تحليل قسم|نتائج قسم|نتائج ماده|نتيجه|نتائج|معدل|اعلي|أعلى|اقل|أقل|ادني|أدنى|افضل|أفضل|احسن|أحسن|اصعب|أصعب|اسهل|أسهل|اضعف|أضعف|الاول|اوائل|المتفوقين|المتعثرين|نسبه النجاح|الناجحين|الراسبين|دون المعدل|فوق \d|تحت \d|اكثر غياب|highest|lowest|best|worst|top |pass rate|fail rate|above \d|below \d|most absent|go to|open |show |find grade|average of|result of|aller a|moyenne de|note de)/.test(norm)) {
    return true;
  }
  if (/(صدر|تصدير|export|download|جلب|استيراد|import).*(ايكسل|اكسل|excel)/.test(norm)) {
    return true;
  }
  return false;
}

export function parseVoiceCommand(
  rawText: string,
  students: Student[],
  availableClasses?: string[],
): ParsedVoiceIntent {
  const cleanedRaw = rawText.trim();
  const latinized = convertArabicDigitsToLatin(cleanedRaw);
  const norm = normalizeArabicKey(latinized);

  if (!norm) {
    return { kind: 'unknown', rawText: cleanedRaw };
  }

  // 1. Excel Export / Import triggers (Arabic / French / English)
  if (/(صدر|تصدير|تحميل|انزال|export|download|save).*?(ايكسل|اكسل|إكسل|excel|xlsx)/.test(norm)) {
    return { kind: 'excel_export', rawText: cleanedRaw };
  }
  if (/(جلب|استيراد|ارفع|ادخل|import|upload|load).*?(ايكسل|اكسل|إكسل|excel|xlsx)/.test(norm)) {
    return { kind: 'excel_import', rawText: cleanedRaw };
  }

  // 2. Spoken Add Student (Arabic / French / English)
  if (/^(اضف|اضافه|سجل|تسجيل|ادخل|ادخال)\s+تلميذ|^(add|register|new)\s+student|^(ajouter|inscrire)\s+eleve/.test(norm)) {
    const afterCmd = norm
      .replace(/^(اضف|اضافه|سجل|تسجيل|ادخل|ادخال)\s+تلميذه?\s*|^(add|register|new)\s+student\s*|^(ajouter|inscrire)\s+eleve\s*/i, '')
      .trim();

    const phoneMatch = latinized.match(/(0[567]\d{8})/);
    const parentPhone = phoneMatch ? phoneMatch[1] : '';
    const gender: StudentGender = /بنت|انثي|تلميذه|fille|girl|female/.test(norm) ? 'أنثى' : 'ذكر';
    const classInfo = parseSpokenClass(latinized);

    const namePart = afterCmd
      .replace(/(قسم|فوج|اولي|ثانيه|ثالثه|رابعه|متوسط|ذكر|انثي|بنت|هاتف|رقم|تلفون|class|section|phone|tel|boy|girl|male|female).*$/i, '')
      .trim();
    const parts = namePart.split(/\s+/).filter(Boolean);
    const lastName = parts[0] || '';
    const firstName = parts.slice(1).join(' ') || '';

    if (lastName && firstName) {
      return {
        kind: 'add_student',
        lastName,
        firstName,
        level: classInfo.level,
        sectionNumber: classInfo.sectionNumber,
        className: classInfo.className,
        gender,
        parentPhone,
        rawText: cleanedRaw,
      };
    }
  }

  const hasLookupVerb = /(اذهب|اروح|افتح|اعرض|اخرج|وريني|اعطني|ما هو|ما هي|كم|ابحث|نتيجه|نتائج|معدل|نقطه|ملف|هاتف|معلومات|go to|open|show|find|what is|grade|average|result|moyenne|note|resultat)/.test(norm);
  const subjectHit = SUBJECT_PATTERNS.find((sp) => sp.regex.test(norm)) || null;
  const term = detectTerm(norm);
  const explicitClass = extractExplicitClass(latinized, availableClasses);

  // 2b. Analytics Queries (highest/lowest average, best/worst class or subject, pass rate, thresholds, etc.)
  // Checked BEFORE student matching so phrases like "أعلى معدل" never falsely match a student name.
  const analyticsHit = detectAnalyticsQuery(cleanedRaw, norm, latinized, availableClasses);
  if (analyticsHit) {
    return analyticsHit;
  }

  // 3. Spoken Attendance RECORD (must not be a lookup question)
  const isAbsenceWord = /\b(غياب|غائب|غائبه|absent|absence)\b/.test(norm);
  const isLateWord = /\b(تاخر|متاخر|متاخره|retard|late)\b/.test(norm);
  const isPresentWord = /\b(حضور|حاضر|حاضره|present|دخول|check.?in)\b/.test(norm);
  const isAttendanceRecordIntent =
    (isAbsenceWord || isLateWord || isPresentWord) &&
    /(سجل|تسجيل|اعلم|حجز|mark|record|set|put)/.test(norm);

  if (isAttendanceRecordIntent) {
    const matchedStudent = findBestMatchingStudent(norm, students);
    if (matchedStudent) {
      const attendanceKind = isAbsenceWord ? 'absence' : isLateWord ? 'late' : 'present';
      const session = detectSession(norm);
      const reasonMatch = cleanedRaw.match(/(?:سبب|بسبب|ملاحظة|reason)\s+(.+)$/i);
      return {
        kind: 'record_attendance',
        student: matchedStudent,
        attendanceKind,
        session,
        reason: reasonMatch ? reasonMatch[1].trim().slice(0, 200) : 'مسجل بالصوت (Vocale)',
        rawText: cleanedRaw,
      };
    }
  }

  // 4. Lookup Student Attendance / Absence history
  if ((isAbsenceWord || isLateWord || /\b(غيابات|تاخرات)\b/.test(norm)) && hasLookupVerb) {
    const matches = findAllMatchingStudents(norm, students);
    if (matches.length > 0) {
      return {
        kind: 'lookup_student_attendance',
        student: matches[0],
        matchedStudents: matches,
        matchedQuery: extractSpokenSearchQuery(cleanedRaw),
        rawText: cleanedRaw,
      };
    }
  }

  // 5. Record Grade / Score / Average (ONLY when a real 0..20 score exists AND not a lookup question about a term number)
  const scoreWithoutTerm = latinized
    .replace(/فصل\s*[123]/g, ' ')
    .replace(/ف\s*[123]/g, ' ')
    .replace(/term\s*[123]/gi, ' ')
    .replace(/trimestre\s*[123]/gi, ' ')
    .replace(/[1-4]\s*(?:م|am)\s*\d{1,2}/gi, ' ');
  const scoreMatch = scoreWithoutTerm.match(/\b(20(?:\.0{1,2})?|[01]?\d(?:\.\d{1,2})?)\b/);
  const hasGradeRecordHint = /(نقطه|معدل|علامه|درجه|سجل|احجز|ضع|ادخل|note|moyenne|grade|score|average|mark|math|arabic|french|english|science|physics|history)/.test(norm);

  if (scoreMatch && hasGradeRecordHint && !/(اذهب|ما هو|ما هي|كم|اعرض|وريني|go to|show me|what is)/.test(norm)) {
    const matchedStudent = findBestMatchingStudent(norm, students);
    if (matchedStudent) {
      const numVal = Number(scoreMatch[1]);
      if (Number.isFinite(numVal) && numVal >= 0 && numVal <= 20) {
        return {
          kind: 'record_grade',
          student: matchedStudent,
          score: numVal.toFixed(2).replace(/\.00$/, ''),
          term,
          subjectKey: subjectHit ? subjectHit.key : null,
          subjectLabel: subjectHit ? subjectHit.label : 'المعدل الفصلي العام',
          rawText: cleanedRaw,
        };
      }
    }
  }

  // 6. Lookup Student Grade / Average / Subject Result
  if (/(معدل|نتيجه|نتائج|نقطه|علامه|grade|average|score|result|moyenne|note|resultat)/.test(norm) || (subjectHit && hasLookupVerb)) {
    const matches = findAllMatchingStudents(norm, students);
    if (matches.length > 0) {
      return {
        kind: 'lookup_student_grade',
        student: matches[0],
        matchedStudents: matches,
        matchedQuery: extractSpokenSearchQuery(cleanedRaw),
        term,
        subjectKey: subjectHit ? subjectHit.key : null,
        subjectLabel: subjectHit ? subjectHit.label : 'المعدل الفصلي العام',
        rawText: cleanedRaw,
      };
    }
  }

  // 7. Lookup Student Profile / Parent Portal
  if (hasLookupVerb) {
    const matches = findAllMatchingStudents(norm, students);
    if (matches.length > 0) {
      const isParents = /(ولي|اولياء|awlyaa|فضاء|هاتف|بريد|سري|parent|phone)/.test(norm);
      return {
        kind: 'lookup_student_profile',
        student: matches[0],
        matchedStudents: matches,
        matchedQuery: extractSpokenSearchQuery(cleanedRaw),
        targetSection: isParents ? 'awlyaa' : 'students',
        rawText: cleanedRaw,
      };
    }
  }

  // 8. Class Analysis Lookup (e.g. "تحليل قسم 4م1", "نتائج أولى 2")
  if (explicitClass && /(تحليل|نتائج|نتيجه|معدل|قسم|احصائيات|analysis|results|class|moyenne)/.test(norm)) {
    return {
      kind: 'lookup_class_analysis',
      className: explicitClass,
      term,
      rawText: cleanedRaw,
    };
  }

  // 9. Subject Analysis Lookup (e.g. "تحليل مادة الرياضيات", "نتائج الإنجليزية")
  if (subjectHit && /(تحليل|نتائج|نتيجه|معدل|احصائيات|ماده|analysis|results|average|moyenne)/.test(norm)) {
    return {
      kind: 'lookup_subject_analysis',
      subjectKey: subjectHit.key,
      subjectLabel: subjectHit.label,
      className: explicitClass || undefined,
      term,
      rawText: cleanedRaw,
    };
  }

  // 10. Plain attendance record fallback (e.g. "غياب عثمان عبد الرحيم")
  if (isAbsenceWord || isLateWord || isPresentWord) {
    const matchedStudent = findBestMatchingStudent(norm, students);
    if (matchedStudent) {
      const attendanceKind = isAbsenceWord ? 'absence' : isLateWord ? 'late' : 'present';
      return {
        kind: 'record_attendance',
        student: matchedStudent,
        attendanceKind,
        session: detectSession(norm),
        reason: 'مسجل بالصوت (Vocale)',
        rawText: cleanedRaw,
      };
    }
  }

  // 11. Direct Navigation Command
  for (const item of NAV_KEYWORDS) {
    if (item.patterns.some((p) => p.test(norm))) {
      return {
        kind: 'navigate',
        target: item.target,
        label: item.label,
        searchQuery: explicitClass || undefined,
        rawText: cleanedRaw,
      };
    }
  }

  // 12. Last chance: bare student name -> show ALL matching students!
  const bareMatches = findAllMatchingStudents(norm, students);
  if (bareMatches.length > 0) {
    return {
      kind: 'lookup_student_grade',
      student: bareMatches[0],
      matchedStudents: bareMatches,
      matchedQuery: extractSpokenSearchQuery(cleanedRaw),
      term,
      subjectKey: subjectHit ? subjectHit.key : null,
      subjectLabel: subjectHit ? subjectHit.label : 'المعدل الفصلي العام',
      rawText: cleanedRaw,
    };
  }

  return { kind: 'unknown', rawText: cleanedRaw };
}

interface ServerAIResponsePayload {
  source?: string;
  result?: {
    intentType: string;
    targetSection: string;
    analysisSubTab: string;
    studentId: string;
    className: string;
    subjectKey: string;
    term: string;
    searchQuery: string;
    score: string;
    analyticsQuery?: string;
    threshold?: string;
    attendanceKind: string;
    session: string;
    spokenSummary: string;
  };
}

/**
 * Calls server-side Gemini (/api/voice/resolve) to intelligently route any Arabic,
 * French, or English voice command. Transparently falls back to local parsing
 * when offline or when the backend AI endpoint is unreachable.
 */
export async function resolveVoiceIntentWithAI(params: {
  rawText: string;
  lang: VoiceLang;
  currentSection: string;
  students: Student[];
  availableClasses: string[];
}): Promise<AIResolveOutput> {
  const { rawText, lang, currentSection, students, availableClasses } = params;
  const localIntent = parseVoiceCommand(rawText, students, availableClasses);

  // Fast path: Excel commands AND exact analytics queries don't need a round-trip
  if (
    localIntent.kind === 'excel_export' ||
    localIntent.kind === 'excel_import' ||
    localIntent.kind === 'lookup_analytics_query'
  ) {
    return { source: 'local', intent: localIntent };
  }

  const candidates = findTopStudentCandidates(rawText, students, 50);

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { source: 'local', intent: localIntent, errorNote: 'وضع بدون إنترنت — تم البحث المحلي الفوري.' };
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5500);

  try {
    const resp = await fetch('/api/voice/resolve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        transcript: rawText,
        lang,
        currentSection,
        classes: availableClasses,
        students: candidates.map((s) => ({
          id: s.id,
          fullName: s.fullName,
          className: s.className,
          level: s.level,
          nationalId: s.nationalId,
          term1Average: s.term1Average,
          term2Average: s.term2Average,
          term3Average: s.term3Average,
        })),
      }),
    });

    if (!resp.ok) {
      return { source: 'local', intent: localIntent };
    }

    const data = (await resp.json()) as ServerAIResponsePayload;
    const r = data.result;
    if (!r) return { source: 'local', intent: localIntent };

    const matchedStudent = r.studentId ? students.find((s) => s.id === r.studentId) || null : null;
    const term: TermKey = r.term === 'term2' ? 'term2' : r.term === 'term3' ? 'term3' : 'term1';
    const subjectDef = r.subjectKey
      ? SUBJECT_PATTERNS.find((s) => s.key === r.subjectKey) || null
      : null;

    if (r.intentType === 'excel_export') {
      return { source: 'gemini', intent: { kind: 'excel_export', rawText } };
    }
    if (r.intentType === 'excel_import') {
      return { source: 'gemini', intent: { kind: 'excel_import', rawText } };
    }
    const normRaw = normalizeArabicKey(convertArabicDigitsToLatin(rawText));
    const allLocalMatches = findAllMatchingStudents(normRaw, students);
    const spokenNameQuery = extractSpokenSearchQuery(rawText);

    if (r.intentType === 'lookup_student_grade' && (matchedStudent || allLocalMatches.length > 0)) {
      const effectiveMatches =
        allLocalMatches.length > 1
          ? allLocalMatches
          : matchedStudent
            ? [matchedStudent]
            : allLocalMatches;
      return {
        source: 'gemini',
        intent: {
          kind: 'lookup_student_grade',
          student: effectiveMatches[0],
          matchedStudents: effectiveMatches,
          matchedQuery: spokenNameQuery,
          term,
          subjectKey: subjectDef ? subjectDef.key : null,
          subjectLabel: subjectDef ? subjectDef.label : 'المعدل الفصلي العام',
          rawText,
          spokenSummary: effectiveMatches.length > 1 ? undefined : r.spokenSummary || undefined,
        },
      };
    }
    if (r.intentType === 'lookup_student_profile' && (matchedStudent || allLocalMatches.length > 0)) {
      const targetSec: AppSectionId = r.targetSection === 'awlyaa' ? 'awlyaa' : 'students';
      const effectiveMatches =
        allLocalMatches.length > 1
          ? allLocalMatches
          : matchedStudent
            ? [matchedStudent]
            : allLocalMatches;
      return {
        source: 'gemini',
        intent: {
          kind: 'lookup_student_profile',
          student: effectiveMatches[0],
          matchedStudents: effectiveMatches,
          matchedQuery: spokenNameQuery,
          targetSection: targetSec,
          rawText,
          spokenSummary: effectiveMatches.length > 1 ? undefined : r.spokenSummary || undefined,
        },
      };
    }
    if (r.intentType === 'lookup_student_attendance' && (matchedStudent || allLocalMatches.length > 0)) {
      const effectiveMatches =
        allLocalMatches.length > 1
          ? allLocalMatches
          : matchedStudent
            ? [matchedStudent]
            : allLocalMatches;
      return {
        source: 'gemini',
        intent: {
          kind: 'lookup_student_attendance',
          student: effectiveMatches[0],
          matchedStudents: effectiveMatches,
          matchedQuery: spokenNameQuery,
          rawText,
          spokenSummary: effectiveMatches.length > 1 ? undefined : r.spokenSummary || undefined,
        },
      };
    }
    if (r.intentType === 'lookup_analytics_query') {
      const aTypeRaw = r.analyticsQuery || '';
      const validTypes: AnalyticsVoiceQueryType[] = [
        'highest', 'lowest', 'top_students', 'struggling_students',
        'best_class', 'worst_class', 'best_subject', 'worst_subject',
        'pass_rate', 'fail_rate', 'honor_students', 'threshold_above',
        'threshold_below', 'most_absent', 'school_summary',
      ];
      const analyticsType: AnalyticsVoiceQueryType = validTypes.includes(aTypeRaw as AnalyticsVoiceQueryType)
        ? (aTypeRaw as AnalyticsVoiceQueryType)
        : 'school_summary';
      const thRaw = Number(r.threshold);
      const threshold = Number.isFinite(thRaw) && thRaw >= 0 && thRaw <= 20 ? thRaw : undefined;
      return {
        source: 'gemini',
        intent: {
          kind: 'lookup_analytics_query',
          analyticsType,
          level: detectAnalyticsLevel(normRaw),
          className: r.className || undefined,
          subjectKey: subjectDef ? subjectDef.key : null,
          subjectLabel: subjectDef ? subjectDef.label : undefined,
          term,
          threshold,
          rawText,
          spokenSummary: r.spokenSummary || undefined,
        },
      };
    }
    if (r.intentType === 'lookup_class_analysis' && r.className) {
      return {
        source: 'gemini',
        intent: {
          kind: 'lookup_class_analysis',
          className: r.className,
          term,
          rawText,
          spokenSummary: r.spokenSummary || undefined,
        },
      };
    }
    if (r.intentType === 'lookup_subject_analysis' && subjectDef) {
      return {
        source: 'gemini',
        intent: {
          kind: 'lookup_subject_analysis',
          subjectKey: subjectDef.key,
          subjectLabel: subjectDef.label,
          className: r.className || undefined,
          term,
          rawText,
          spokenSummary: r.spokenSummary || undefined,
        },
      };
    }
    if (r.intentType === 'record_grade' && matchedStudent && r.score) {
      const num = Number(r.score);
      if (Number.isFinite(num) && num >= 0 && num <= 20) {
        return {
          source: 'gemini',
          intent: {
            kind: 'record_grade',
            student: matchedStudent,
            score: num.toFixed(2).replace(/\.00$/, ''),
            term,
            subjectKey: subjectDef ? subjectDef.key : null,
            subjectLabel: subjectDef ? subjectDef.label : 'المعدل الفصلي العام',
            rawText,
          },
        };
      }
    }
    if (r.intentType === 'record_attendance' && matchedStudent && r.attendanceKind) {
      const att = r.attendanceKind === 'absence' ? 'absence' : r.attendanceKind === 'late' ? 'late' : 'present';
      const sess: AbsenceSession = r.session === 'afternoon' ? 'afternoon' : r.session === 'full_day' ? 'full_day' : 'morning';
      return {
        source: 'gemini',
        intent: {
          kind: 'record_attendance',
          student: matchedStudent,
          attendanceKind: att,
          session: sess,
          reason: 'مسجل بالصوت (Vocale AI)',
          rawText,
        },
      };
    }
    if (r.intentType === 'add_student' && localIntent.kind === 'add_student') {
      return { source: 'gemini', intent: localIntent };
    }
    if (r.intentType === 'navigate') {
      const navMeta = NAV_KEYWORDS.find((n) => n.target === r.targetSection);
      if (navMeta) {
        return {
          source: 'gemini',
          intent: {
            kind: 'navigate',
            target: navMeta.target,
            label: navMeta.label,
            searchQuery: r.searchQuery || undefined,
            rawText,
          },
        };
      }
    }

    // If AI returned unknown or missing student id while local found a strong match, use local
    if (localIntent.kind !== 'unknown') {
      return { source: 'local', intent: localIntent };
    }
    return { source: 'gemini', intent: { kind: 'unknown', rawText } };
  } catch {
    return { source: 'local', intent: localIntent };
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function getVoiceLevelLabel(level: MiddleLevel): string {
  return LEVEL_TO_YEAR_LABEL[level];
}
