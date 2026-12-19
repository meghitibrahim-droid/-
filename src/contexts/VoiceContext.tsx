import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  type AbsenceRecord,
  type AttendanceCheckin,
  type MiddleLevel,
  type Student,
  type SubjectGradeRecord,
  type SubjectKey,
  type TermKey,
} from '../types/school';
import {
  resolveVoiceIntentWithAI,
  speakArabicFeedback,
  type ParsedVoiceIntent,
  type VoiceLang,
} from '../lib/voiceAssistant';
import {
  buildAnalyticsQueryCloud,
  buildClassAnalysisCloud,
  buildMultiStudentMatchCloud,
  buildStudentAttendanceCloud,
  buildStudentGradeCloud,
  buildStudentProfileCloud,
  buildSubjectAnalysisCloud,
  type FloatingCloudPayload,
} from '../lib/voiceCloudBuilder';
import type { AppSectionId } from '../lib/universalExcelService';

export interface VoiceSearchTarget {
  id: number;
  tab: AppSectionId | 'secret_audit';
  query: string;
  analysisSubTab?: 'classes' | 'subjects' | 'students' | 'comparison';
  levelFilter?: 'all' | MiddleLevel;
  className?: string;
  subjectKey?: SubjectKey | 'average';
  term?: TermKey;
  studentSort?: 'score_desc' | 'score_asc' | 'name_asc' | 'absence_desc';
  bracketFilter?: 'all' | 'honor' | 'good' | 'fair' | 'pass' | 'near' | 'struggling' | 'below10';
}

export interface VoiceCommandCallbacks {
  onExcelExport?: () => void;
  onExcelImport?: () => void;
  onPendingWriteIntent?: (intent: ParsedVoiceIntent) => void;
}

interface VoiceContextValue {
  voiceLang: VoiceLang;
  setVoiceLang: (lang: VoiceLang) => void;
  speechReply: boolean;
  setSpeechReply: (val: boolean | ((prev: boolean) => boolean)) => void;
  voiceSearchTarget: VoiceSearchTarget | null;
  clearVoiceSearchTarget: (id: number) => void;
  cloudResult: FloatingCloudPayload | null;
  showCloudResult: (payload: FloatingCloudPayload) => void;
  clearCloudResult: () => void;
  isResolvingAI: boolean;
  globalNotice: { kind: 'ok' | 'err'; text: string } | null;
  clearGlobalNotice: () => void;
  runSmartVoiceCommand: (
    rawText: string,
    callbacks?: VoiceCommandCallbacks,
  ) => Promise<void>;
  navigateFromCloud: (target: AppSectionId | 'secret_audit', query?: string) => void;
  inspectStudentFromCloud: (
    studentId: string,
    kind?: 'grade' | 'profile' | 'attendance',
    opts?: { term?: TermKey; subjectKey?: SubjectKey | null; targetSection?: AppSectionId | 'secret_audit' },
  ) => void;
}

const VoiceContext = createContext<VoiceContextValue | null>(null);

const LANG_STORAGE_KEY = 'bm_voice_lang_v1';

interface VoiceProviderProps {
  children: ReactNode;
  activeSection: string;
  students: Student[];
  subjectGrades: SubjectGradeRecord[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  onNavigate: (target: AppSectionId | 'secret_audit') => void;
}

export function VoiceProvider({
  children,
  activeSection,
  students,
  subjectGrades,
  checkins,
  absences,
  onNavigate,
}: VoiceProviderProps) {
  const [voiceLang, setVoiceLangState] = useState<VoiceLang>(() => {
    try {
      const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'ar-DZ' || saved === 'ar-SA' || saved === 'fr-FR' || saved === 'en-US') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'ar-DZ';
  });

  const [speechReply, setSpeechReply] = useState(true);
  const [voiceSearchTarget, setVoiceSearchTarget] = useState<VoiceSearchTarget | null>(null);
  const [cloudResult, setCloudResult] = useState<FloatingCloudPayload | null>(null);
  const [isResolvingAI, setIsResolvingAI] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const setVoiceLang = useCallback((lang: VoiceLang) => {
    setVoiceLangState(lang);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }, []);

  const availableClasses = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) {
      if (s.className) set.add(s.className);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [students]);

  const showCloudResult = useCallback(
    (payload: FloatingCloudPayload) => {
      setCloudResult(payload);
      if (speechReply && payload.spokenSummary) {
        speakArabicFeedback(payload.spokenSummary, voiceLang);
      }
    },
    [speechReply, voiceLang],
  );

  const clearCloudResult = useCallback(() => {
    setCloudResult(null);
  }, []);

  const clearVoiceSearchTarget = useCallback((id: number) => {
    setVoiceSearchTarget((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const clearGlobalNotice = useCallback(() => {
    setGlobalNotice(null);
  }, []);

  const pushSearchTarget = useCallback(
    (target: Omit<VoiceSearchTarget, 'id'>) => {
      setVoiceSearchTarget({
        ...target,
        id: Date.now() + Math.floor(Math.random() * 1000),
      });
    },
    [],
  );

  const navigateFromCloud = useCallback(
    (target: AppSectionId | 'secret_audit', query?: string) => {
      onNavigate(target);
      if (query) {
        pushSearchTarget({
          tab: target,
          query,
          analysisSubTab: target === 'analysis' ? 'students' : undefined,
        });
      }
    },
    [onNavigate, pushSearchTarget],
  );

  const inspectStudentFromCloud = useCallback(
    (
      studentId: string,
      kind: 'grade' | 'profile' | 'attendance' = 'grade',
      opts?: { term?: TermKey; subjectKey?: SubjectKey | null; targetSection?: AppSectionId | 'secret_audit' },
    ) => {
      const stu = students.find((s) => s.id === studentId);
      if (!stu) return;

      if (kind === 'attendance') {
        onNavigate('dashboard');
        pushSearchTarget({ tab: 'dashboard', query: stu.fullName });
        showCloudResult(
          buildStudentAttendanceCloud({
            student: stu,
            checkins,
            absences,
            source: 'local',
            spokenQuery: stu.fullName,
          }),
        );
        return;
      }

      if (kind === 'profile') {
        const targetSec: AppSectionId =
          opts?.targetSection === 'awlyaa' ? 'awlyaa' : 'students';
        onNavigate(targetSec);
        pushSearchTarget({ tab: targetSec, query: stu.fullName, className: stu.className });
        showCloudResult(
          buildStudentProfileCloud({
            student: stu,
            source: 'local',
            spokenQuery: stu.fullName,
            targetSection: targetSec,
          }),
        );
        return;
      }

      const term: TermKey = opts?.term || 'term1';
      const subjectKey = opts?.subjectKey || null;
      const targetTab: AppSectionId = subjectKey ? 'analysis' : 'grades';
      onNavigate(targetTab);
      pushSearchTarget({
        tab: targetTab,
        query: stu.fullName,
        analysisSubTab: subjectKey ? 'students' : undefined,
        subjectKey: subjectKey || 'average',
        term,
        className: stu.className,
      });
      showCloudResult(
        buildStudentGradeCloud({
          student: stu,
          students,
          subjectGrades,
          term,
          subjectKey,
          source: 'local',
          spokenQuery: stu.fullName,
          targetSection: targetTab,
        }),
      );
    },
    [absences, checkins, onNavigate, pushSearchTarget, showCloudResult, students, subjectGrades],
  );

  const runSmartVoiceCommand = useCallback(
    async (rawText: string, callbacks?: VoiceCommandCallbacks) => {
      const cleaned = rawText.trim();
      if (!cleaned) return;

      setGlobalNotice(null);
      setIsResolvingAI(true);
      try {
        const { source, intent } = await resolveVoiceIntentWithAI({
          rawText: cleaned,
          lang: voiceLang,
          currentSection: activeSection,
          students,
          availableClasses,
        });

        if (intent.kind === 'lookup_student_grade') {
          const matches = intent.matchedStudents && intent.matchedStudents.length > 0
            ? intent.matchedStudents
            : [intent.student];
          const targetTab: AppSectionId = intent.subjectKey ? 'analysis' : 'grades';
          const displayQuery = matches.length > 1
            ? intent.matchedQuery || cleaned
            : intent.student.fullName;

          onNavigate(targetTab);
          pushSearchTarget({
            tab: targetTab,
            query: displayQuery,
            analysisSubTab: intent.subjectKey ? 'students' : undefined,
            subjectKey: intent.subjectKey || 'average',
            term: intent.term,
            className: matches.length === 1 ? intent.student.className : undefined,
          });

          const payload =
            matches.length > 1
              ? buildMultiStudentMatchCloud({
                  matchedStudents: matches,
                  actionKind: 'grade',
                  subjectGrades,
                  term: intent.term,
                  subjectKey: intent.subjectKey,
                  source,
                  spokenQuery: cleaned,
                  displayQuery,
                  targetSection: targetTab,
                  targetLabel: intent.subjectKey ? 'تحليل النتائج والمواد' : 'المعدلات والنتائج الفصلية',
                })
              : buildStudentGradeCloud({
                  student: intent.student,
                  students,
                  subjectGrades,
                  term: intent.term,
                  subjectKey: intent.subjectKey,
                  source,
                  spokenQuery: cleaned,
                  targetSection: targetTab,
                  spokenSummary: intent.spokenSummary,
                });
          showCloudResult(payload);
          setGlobalNotice({ kind: 'ok', text: payload.spokenSummary });
          return;
        }

        if (intent.kind === 'lookup_student_profile') {
          const matches = intent.matchedStudents && intent.matchedStudents.length > 0
            ? intent.matchedStudents
            : [intent.student];
          const displayQuery = matches.length > 1
            ? intent.matchedQuery || cleaned
            : intent.student.fullName;

          onNavigate(intent.targetSection);
          pushSearchTarget({
            tab: intent.targetSection,
            query: displayQuery,
            className: matches.length === 1 ? intent.student.className : undefined,
          });
          const payload =
            matches.length > 1
              ? buildMultiStudentMatchCloud({
                  matchedStudents: matches,
                  actionKind: 'profile',
                  subjectGrades,
                  term: 'term1',
                  source,
                  spokenQuery: cleaned,
                  displayQuery,
                  targetSection: intent.targetSection,
                  targetLabel:
                    intent.targetSection === 'awlyaa'
                      ? 'فضاء الأولياء (Awlyaa)'
                      : 'التلاميذ ودفتر المراسلة',
                })
              : buildStudentProfileCloud({
                  student: intent.student,
                  source,
                  spokenQuery: cleaned,
                  targetSection: intent.targetSection,
                  spokenSummary: intent.spokenSummary,
                });
          showCloudResult(payload);
          setGlobalNotice({ kind: 'ok', text: payload.spokenSummary });
          return;
        }

        if (intent.kind === 'lookup_student_attendance') {
          const matches = intent.matchedStudents && intent.matchedStudents.length > 0
            ? intent.matchedStudents
            : [intent.student];
          const displayQuery = matches.length > 1
            ? intent.matchedQuery || cleaned
            : intent.student.fullName;

          onNavigate('dashboard');
          pushSearchTarget({
            tab: 'dashboard',
            query: displayQuery,
          });
          const payload =
            matches.length > 1
              ? buildMultiStudentMatchCloud({
                  matchedStudents: matches,
                  actionKind: 'attendance',
                  subjectGrades,
                  term: 'term1',
                  source,
                  spokenQuery: cleaned,
                  displayQuery,
                  targetSection: 'dashboard',
                  targetLabel: 'لوحة المتابعة اليومية',
                })
              : buildStudentAttendanceCloud({
                  student: intent.student,
                  checkins,
                  absences,
                  source,
                  spokenQuery: cleaned,
                  spokenSummary: intent.spokenSummary,
                });
          showCloudResult(payload);
          setGlobalNotice({ kind: 'ok', text: payload.spokenSummary });
          return;
        }

        if (intent.kind === 'lookup_analytics_query') {
          const payload = buildAnalyticsQueryCloud({
            analyticsType: intent.analyticsType,
            level: intent.level,
            className: intent.className,
            subjectKey: intent.subjectKey,
            subjectLabel: intent.subjectLabel,
            term: intent.term,
            threshold: intent.threshold,
            students,
            subjectGrades,
            source,
            spokenQuery: cleaned,
            spokenSummary: intent.spokenSummary,
          });

          const targetTab: AppSectionId =
            intent.analyticsType === 'most_absent' ? 'notifications' : 'analysis';
          onNavigate(targetTab);

          if (targetTab === 'analysis') {
            const subTab =
              intent.analyticsType === 'best_class' || intent.analyticsType === 'worst_class'
                ? 'classes'
                : intent.analyticsType === 'best_subject' || intent.analyticsType === 'worst_subject'
                  ? 'subjects'
                  : 'students';
            const sortKey =
              intent.analyticsType === 'lowest' ||
              intent.analyticsType === 'struggling_students' ||
              intent.analyticsType === 'fail_rate' ||
              intent.analyticsType === 'threshold_below'
                ? 'score_asc'
                : 'score_desc';
            const bracketKey =
              intent.analyticsType === 'honor_students'
                ? 'honor'
                : intent.analyticsType === 'struggling_students'
                  ? 'struggling'
                  : intent.analyticsType === 'fail_rate'
                    ? 'below10'
                    : 'all';

            pushSearchTarget({
              tab: 'analysis',
              query: '',
              analysisSubTab: subTab,
              levelFilter: intent.className ? 'all' : intent.level || 'all',
              className: intent.className,
              subjectKey: intent.subjectKey || 'average',
              term: intent.term,
              studentSort: sortKey,
              bracketFilter: bracketKey,
            });
          }

          showCloudResult(payload);
          setGlobalNotice({ kind: 'ok', text: payload.spokenSummary });
          return;
        }

        if (intent.kind === 'lookup_class_analysis') {
          onNavigate('analysis');
          pushSearchTarget({
            tab: 'analysis',
            query: intent.className,
            analysisSubTab: 'classes',
            className: intent.className,
            term: intent.term,
          });
          const payload = buildClassAnalysisCloud({
            className: intent.className,
            students,
            term: intent.term,
            source,
            spokenQuery: cleaned,
            spokenSummary: intent.spokenSummary,
          });
          if (payload) {
            showCloudResult(payload);
            setGlobalNotice({ kind: 'ok', text: payload.spokenSummary });
          } else {
            const msg = `تم فتح تحليل النتائج لقسم ${intent.className}.`;
            setGlobalNotice({ kind: 'ok', text: msg });
            if (speechReply) speakArabicFeedback(msg, voiceLang);
          }
          return;
        }

        if (intent.kind === 'lookup_subject_analysis') {
          onNavigate('analysis');
          pushSearchTarget({
            tab: 'analysis',
            query: intent.subjectLabel,
            analysisSubTab: 'subjects',
            subjectKey: intent.subjectKey,
            className: intent.className,
            term: intent.term,
          });
          const payload = buildSubjectAnalysisCloud({
            subjectKey: intent.subjectKey,
            className: intent.className,
            students,
            subjectGrades,
            term: intent.term,
            source,
            spokenQuery: cleaned,
            spokenSummary: intent.spokenSummary,
          });
          if (payload) {
            showCloudResult(payload);
            setGlobalNotice({ kind: 'ok', text: payload.spokenSummary });
          } else {
            const msg = `تم فتح تحليل مادة ${intent.subjectLabel}.`;
            setGlobalNotice({ kind: 'ok', text: msg });
            if (speechReply) speakArabicFeedback(msg, voiceLang);
          }
          return;
        }

        if (intent.kind === 'navigate') {
          onNavigate(intent.target);
          if (intent.searchQuery) {
            pushSearchTarget({
              tab: intent.target,
              query: intent.searchQuery,
            });
          }
          const msg = `تم الانتقال إلى ${intent.label}`;
          setGlobalNotice({ kind: 'ok', text: msg });
          showCloudResult({
            id: Date.now() + Math.floor(Math.random() * 1000),
            kind: 'navigation',
            source,
            spokenQuery: cleaned,
            title: intent.label,
            subtitle: intent.searchQuery ? `بحث تلقائي: ${intent.searchQuery}` : 'تم الانتقال مباشرة بالأمر الصوتي',
            badgeText: source === 'gemini' ? 'ذكاء اصطناعي' : 'انتقال فوري',
            primaryMetricLabel: 'القسم المفتوح',
            primaryMetricValue: intent.label,
            primaryMetricTone: 'neutral',
            details: [],
            targetSection: intent.target,
            targetLabel: intent.label,
            searchQuery: intent.searchQuery,
            spokenSummary: msg,
          });
          return;
        }

        if (intent.kind === 'excel_export') {
          callbacks?.onExcelExport?.();
          return;
        }
        if (intent.kind === 'excel_import') {
          callbacks?.onExcelImport?.();
          return;
        }

        if (
          intent.kind === 'add_student' ||
          intent.kind === 'record_grade' ||
          intent.kind === 'record_attendance'
        ) {
          if (callbacks?.onPendingWriteIntent) {
            callbacks.onPendingWriteIntent(intent);
          } else {
            setGlobalNotice({
              kind: 'err',
              text: 'لتأكيد الحجز الصوتي، استعمل زر "تحدث (Vocale)" في الشريط العلوي.',
            });
          }
          return;
        }

        const errText = `لم أعثر على نتيجة مطابقة لـ "${cleaned}". جرّب: "أذهب إلى معدل اسم التلميذ" أو "نتيجة قسم 4م1" أو "تحليل الرياضيات".`;
        setGlobalNotice({ kind: 'err', text: errText });
        showCloudResult({
          id: Date.now() + Math.floor(Math.random() * 1000),
          kind: 'notice',
          source,
          spokenQuery: cleaned,
          title: 'لم أجد نتيجة مطابقة',
          subtitle: 'جرّب نطق اللقب والاسم أو القسم بوضوح أكثر',
          badgeText: 'تنبيه',
          primaryMetricLabel: 'العبارة الملتقطة',
          primaryMetricValue: cleaned,
          primaryMetricTone: 'warn',
          details: [
            { label: 'مثال معدل تلميذ', value: 'أذهب إلى معدل مغيت محمد أيمن' },
            { label: 'مثال تحليل قسم', value: 'تحليل قسم 4م1' },
            { label: 'مثال تحليل مادة', value: 'نتائج الرياضيات' },
          ],
          spokenSummary: 'لم أجد نتيجة مطابقة، حاول نطق الاسم واللقب بوضوح.',
        });
      } finally {
        setIsResolvingAI(false);
      }
    },
    [
      absences,
      activeSection,
      availableClasses,
      checkins,
      onNavigate,
      pushSearchTarget,
      showCloudResult,
      speechReply,
      students,
      subjectGrades,
      voiceLang,
    ],
  );

  const value = useMemo<VoiceContextValue>(
    () => ({
      voiceLang,
      setVoiceLang,
      speechReply,
      setSpeechReply,
      voiceSearchTarget,
      clearVoiceSearchTarget,
      cloudResult,
      showCloudResult,
      clearCloudResult,
      isResolvingAI,
      globalNotice,
      clearGlobalNotice,
      runSmartVoiceCommand,
      navigateFromCloud,
      inspectStudentFromCloud,
    }),
    [
      voiceLang,
      setVoiceLang,
      speechReply,
      voiceSearchTarget,
      clearVoiceSearchTarget,
      cloudResult,
      showCloudResult,
      clearCloudResult,
      isResolvingAI,
      globalNotice,
      clearGlobalNotice,
      runSmartVoiceCommand,
      navigateFromCloud,
      inspectStudentFromCloud,
    ],
  );

  return <VoiceContext.Provider value={value}>{children}</VoiceContext.Provider>;
}

export function useVoice(): VoiceContextValue {
  const ctx = useContext(VoiceContext);
  if (!ctx) {
    throw new Error('useVoice must be used inside VoiceProvider');
  }
  return ctx;
}
