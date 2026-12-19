import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const aiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

interface StudentCandidate {
  id: string;
  fullName: string;
  className: string;
  level: string;
  nationalId?: string;
  term1Average?: string;
  term2Average?: string;
  term3Average?: string;
}

interface ResolveRequestBody {
  transcript?: string;
  lang?: string;
  currentSection?: string;
  students?: StudentCandidate[];
  classes?: string[];
}

const VALID_SECTIONS = [
  'dashboard',
  'scanner',
  'fingerprint',
  'face',
  'students',
  'grades',
  'analysis',
  'awlyaa',
  'notifications',
  'years',
  'settings',
  'secret_audit',
];

const VALID_INTENTS = [
  'lookup_student_grade',
  'lookup_student_profile',
  'lookup_student_attendance',
  'lookup_analytics_query',
  'lookup_class_analysis',
  'lookup_subject_analysis',
  'navigate',
  'record_grade',
  'record_attendance',
  'add_student',
  'excel_export',
  'excel_import',
  'unknown',
];

const VALID_SUBJECTS = [
  'arabic',
  'math',
  'french',
  'english',
  'sciences',
  'physics',
  'history_geo',
  'islamic',
  'civic',
  'info',
  'sport',
  'art',
  'music',
  'amazigh',
];

const VOICE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    intentType: {
      type: 'string',
      description: `One of: ${VALID_INTENTS.join(', ')}`,
    },
    targetSection: {
      type: 'string',
      description: `Target tab id. One of: ${VALID_SECTIONS.join(', ')}`,
    },
    analysisSubTab: {
      type: 'string',
      description: 'When targetSection is analysis: classes, subjects, students, or comparison. Otherwise empty string.',
    },
    studentId: {
      type: 'string',
      description: 'Exact id of the best matching student from the provided list, or empty string if none matches.',
    },
    className: {
      type: 'string',
      description: 'Matched class name like 1م1, 2م3, 3م2, 4م1, or empty string.',
    },
    subjectKey: {
      type: 'string',
      description: `Subject key if mentioned (${VALID_SUBJECTS.join(', ')}), or empty string.`,
    },
    term: {
      type: 'string',
      description: 'One of term1, term2, term3. Default term1 if not specified.',
    },
    searchQuery: {
      type: 'string',
      description: 'Short clean text to place inside the target tab search box (e.g. student name or class or keyword).',
    },
    score: {
      type: 'string',
      description: 'Numeric grade 0..20 when intentType is record_grade, otherwise empty string.',
    },
    analyticsQuery: {
      type: 'string',
      description: 'When intentType is lookup_analytics_query: one of highest, lowest, top_students, struggling_students, best_class, worst_class, best_subject, worst_subject, pass_rate, fail_rate, honor_students, threshold_above, threshold_below, most_absent, school_summary. Otherwise empty string.',
    },
    threshold: {
      type: 'string',
      description: 'Numeric threshold 0..20 when analyticsQuery is threshold_above or threshold_below, otherwise empty string.',
    },
    attendanceKind: {
      type: 'string',
      description: 'present, absence, or late when intentType is record_attendance, otherwise empty string.',
    },
    session: {
      type: 'string',
      description: 'morning, afternoon, or full_day when intentType is record_attendance, otherwise empty string.',
    },
    spokenSummary: {
      type: 'string',
      description: 'Short friendly one-sentence confirmation in the user language explaining what was opened.',
    },
  },
  required: [
    'intentType',
    'targetSection',
    'analysisSubTab',
    'studentId',
    'className',
    'subjectKey',
    'term',
    'searchQuery',
    'score',
    'analyticsQuery',
    'threshold',
    'attendanceKind',
    'session',
    'spokenSummary',
  ],
};

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/voice/health', (_req, res) => {
    res.json({ ok: true, aiReady: Boolean(aiClient) });
  });

  app.post('/api/voice/resolve', async (req, res) => {
    try {
      const body = (req.body || {}) as ResolveRequestBody;
      const transcript = sanitizeString(body.transcript, 300);
      if (!transcript) {
        res.status(400).json({ error: 'النص الصوتي فارغ.' });
        return;
      }

      if (!aiClient) {
        res.status(503).json({
          error: 'GEMINI_API_KEY غير مفعّل حالياً على الخادم.',
          aiAvailable: false,
        });
        return;
      }

      const lang = sanitizeString(body.lang, 16) || 'ar-DZ';
      const currentSection = sanitizeString(body.currentSection, 40) || 'dashboard';
      const rawStudents = Array.isArray(body.students) ? body.students.slice(0, 80) : [];
      const rawClasses = Array.isArray(body.classes) ? body.classes.slice(0, 40) : [];

      const compactStudents = rawStudents.map((s) => ({
        id: sanitizeString(s.id, 100),
        name: sanitizeString(s.fullName, 100),
        cls: sanitizeString(s.className, 20),
        t1: sanitizeString(s.term1Average, 10),
        t2: sanitizeString(s.term2Average, 10),
        t3: sanitizeString(s.term3Average, 10),
      }));

      const systemInstruction = [
        'You are a fast, exact Arabic/French/English voice router for an Algerian middle school management app (متوسطة بوخبزة المشري).',
        'Given a spoken or typed command, pick the single best intent, target section, student (ONLY from the provided student candidates list — NEVER invent an id), class, subject, and term.',
        'If the user asks to go to / show / find / check a student average, grade, or result (e.g. "أذهب إلى معدل ...", "نتيجة ...", "ما هو معدل ...", "moyenne de ...", "grade of ..."), set intentType="lookup_student_grade" and targetSection="grades" (or "analysis" with analysisSubTab="students" if a specific subject is asked).',
        'If the user asks for a student profile, parent phone, barcode, or info, set intentType="lookup_student_profile" and targetSection="students" (or "awlyaa" if parents/Awlyaa/password/email is asked).',
        'If the user asks about a student absence/attendance/late, set intentType="lookup_student_attendance" and targetSection="dashboard".',
        'If the user asks for analytics/rankings/stats (e.g. "أعلى معدل", "أقل معدل", "أفضل قسم", "أصعب مادة", "نسبة النجاح", "المتفوقين", "المتعثرين", "أكثر غياباً", "فوق 15", "أقل من 10", "ملخص النتائج"), set intentType="lookup_analytics_query", targetSection="analysis", and fill analyticsQuery (and threshold if applicable).',
        'If the user asks for a class analysis/result (e.g. "تحليل قسم 4م1" or "نتائج أولى 2"), set intentType="lookup_class_analysis", targetSection="analysis", analysisSubTab="classes", and className.',
        'If the user asks for a subject analysis/result (e.g. "نتائج الرياضيات" or "تحليل مادة اللغة العربية"), set intentType="lookup_subject_analysis", targetSection="analysis", analysisSubTab="subjects", and subjectKey.',
        'If the user wants to record/enter a new grade score (with a number 0-20), set intentType="record_grade".',
        'If the user wants to mark a student absent/late/present, set intentType="record_attendance".',
        'If the user wants to add a new student, set intentType="add_student".',
        'If the user wants to export or import Excel, set intentType="excel_export" or "excel_import".',
        'If the spoken name matches MULTIPLE students in studentCandidates (shared surname, first name, or identical full name), leave studentId="" and put the shared spoken name in searchQuery.',
        'Keep searchQuery concise (usually just the student name, class name, or keyword).',
        'Respond with valid JSON matching the requested schema.',
      ].join('\n');

      const prompt = JSON.stringify({
        command: transcript,
        lang,
        currentSection,
        availableClasses: rawClasses,
        studentCandidates: compactStudents,
      });

      const interaction = await aiClient.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VOICE_RESPONSE_SCHEMA,
        },
      });

      const textOut = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(textOut) as Record<string, unknown>;

      const intentTypeRaw = sanitizeString(parsed.intentType, 40);
      const intentType = VALID_INTENTS.includes(intentTypeRaw) ? intentTypeRaw : 'unknown';

      const targetRaw = sanitizeString(parsed.targetSection, 40);
      const targetSection = VALID_SECTIONS.includes(targetRaw) ? targetRaw : 'dashboard';

      const subRaw = sanitizeString(parsed.analysisSubTab, 20);
      const analysisSubTab = ['classes', 'subjects', 'students', 'comparison'].includes(subRaw)
        ? subRaw
        : '';

      const rawStudentId = sanitizeString(parsed.studentId, 100);
      const verifiedStudentId = compactStudents.some((s) => s.id === rawStudentId) ? rawStudentId : '';

      const subjectRaw = sanitizeString(parsed.subjectKey, 30);
      const subjectKey = VALID_SUBJECTS.includes(subjectRaw) ? subjectRaw : '';

      const termRaw = sanitizeString(parsed.term, 10);
      const term = ['term1', 'term2', 'term3'].includes(termRaw) ? termRaw : 'term1';

      const attRaw = sanitizeString(parsed.attendanceKind, 20);
      const attendanceKind = ['present', 'absence', 'late'].includes(attRaw) ? attRaw : '';

      const sessionRaw = sanitizeString(parsed.session, 20);
      const session = ['morning', 'afternoon', 'full_day'].includes(sessionRaw) ? sessionRaw : 'morning';

      const validAnalytics = [
        'highest',
        'lowest',
        'top_students',
        'struggling_students',
        'best_class',
        'worst_class',
        'best_subject',
        'worst_subject',
        'pass_rate',
        'fail_rate',
        'honor_students',
        'threshold_above',
        'threshold_below',
        'most_absent',
        'school_summary',
      ];
      const analyticsRaw = sanitizeString(parsed.analyticsQuery, 30);
      const analyticsQuery = validAnalytics.includes(analyticsRaw) ? analyticsRaw : '';
      const threshold = sanitizeString(parsed.threshold, 10);

      res.json({
        source: 'gemini',
        result: {
          intentType,
          targetSection,
          analysisSubTab,
          studentId: verifiedStudentId,
          className: sanitizeString(parsed.className, 20),
          subjectKey,
          term,
          searchQuery: sanitizeString(parsed.searchQuery, 100),
          score: sanitizeString(parsed.score, 10),
          analyticsQuery,
          threshold,
          attendanceKind,
          session,
          spokenSummary: sanitizeString(parsed.spokenSummary, 220),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحليل الأمر بالذكاء الاصطناعي.';
      console.error('[voice/resolve] error:', msg);
      res.status(500).json({ error: msg });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT} (mode=${IS_PROD ? 'prod' : 'dev'}, ai=${Boolean(aiClient)})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
