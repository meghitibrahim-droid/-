import { useEffect, useMemo, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Download,
  FileSpreadsheet,
  GitCompareArrows,
  Minus,
  PenLine,
  Printer,
  Save,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  GRADE_COLUMN_LABELS,
  LEVEL_LABELS,
  MIDDLE_SCHOOL_SUBJECTS,
  TERM_KEY_LABELS,
  type MiddleLevel,
  type ResultsAnalysisPrintPayload,
  type Student,
  type SubjectGradeRecord,
  type SubjectKey,
  type SubjectScoresMap,
  type TermKey,
} from '../types/school';
import {
  batchUpsertSubjectGrades,
  buildClassesAnalysis,
  buildSubjectsAnalysis,
  classifyAppreciation,
  computeNumericStats,
  computeWeightedSubjectAverage,
  deleteSubjectGradeRecord,
  getSubjectPerformanceLabel,
  parseSubjectGradesSpreadsheetFile,
  parseSubjectGradesTextInput,
  saveStudentSubjectGrades,
  type EvaluationMetricKey,
  type SubjectImportParseResult,
} from '../lib/resultsAnalysisService';
import { normalizeGradeAverage, tryParseGradeAverage } from '../lib/schoolService';
import { StudentAvatar } from './StudentAvatar';

interface ResultsAnalysisViewProps {
  uid: string;
  students: Student[];
  subjectGrades: SubjectGradeRecord[];
  isAdmin: boolean;
  onPrintReport: (payload: ResultsAnalysisPrintPayload) => void;
  onNavigateGrades?: () => void;
}

type AnalysisTab = 'classes' | 'subjects' | 'students' | 'comparison';
type BracketFilter =
  | 'all'
  | 'honor'
  | 'good'
  | 'fair'
  | 'pass'
  | 'near'
  | 'struggling'
  | 'below10'
  | 'missing';

type StudentSortKey = 'score_desc' | 'score_asc' | 'name_asc' | 'absence_desc';

const PAGE_SIZE = 40;

const METRIC_TO_TERM: Partial<Record<EvaluationMetricKey, TermKey>> = {
  term1Average: 'term1',
  term2Average: 'term2',
  term3Average: 'term3',
};

const BRACKET_OPTIONS: Array<{ id: BracketFilter; label: string }> = [
  { id: 'all', label: 'جميع التلاميذ' },
  { id: 'honor', label: 'امتياز (≥16)' },
  { id: 'good', label: 'تهنئة (14–15.99)' },
  { id: 'fair', label: 'تشجيع (12–13.99)' },
  { id: 'pass', label: 'مقبول (10–11.99)' },
  { id: 'near', label: 'استدراك (8–9.99)' },
  { id: 'struggling', label: 'متعثرون (<8)' },
  { id: 'below10', label: 'دون المعدل (<10)' },
  { id: 'missing', label: 'بدون نقطة' },
];

function matchesBracket(score: number | null, bracket: BracketFilter): boolean {
  if (bracket === 'all') return true;
  if (bracket === 'missing') return score === null;
  if (score === null) return false;
  switch (bracket) {
    case 'honor':
      return score >= 16;
    case 'good':
      return score >= 14 && score < 16;
    case 'fair':
      return score >= 12 && score < 14;
    case 'pass':
      return score >= 10 && score < 12;
    case 'near':
      return score >= 8 && score < 10;
    case 'struggling':
      return score < 8;
    case 'below10':
      return score < 10;
    default:
      return true;
  }
}

function getHeatBgClass(avg: number | null): string {
  if (avg === null) return 'bg-slate-50/70 text-slate-400';
  if (avg >= 14) return 'bg-emerald-100/80 text-emerald-950 font-bold';
  if (avg >= 12) return 'bg-teal-100/75 text-teal-950 font-semibold';
  if (avg >= 10) return 'bg-cyan-50 text-cyan-950 font-medium';
  if (avg >= 8) return 'bg-amber-100/75 text-amber-950 font-semibold';
  return 'bg-rose-100/80 text-rose-950 font-bold';
}

export function ResultsAnalysisView({
  uid,
  students,
  subjectGrades,
  isAdmin,
  onPrintReport,
  onNavigateGrades,
}: ResultsAnalysisViewProps) {
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();
  const [activeSubTab, setActiveSubTab] = useState<AnalysisTab>('classes');
  const [metric, setMetric] = useState<EvaluationMetricKey>('term1Average');
  const [levelFilter, setLevelFilter] = useState<'all' | MiddleLevel>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [genderFilter, setGenderFilter] = useState<'all' | 'ذكر' | 'أنثى'>('all');

  // Student list filters
  const [search, setSearch] = useState('');
  const [bracketFilter, setBracketFilter] = useState<BracketFilter>('all');
  const [focusedSubject, setFocusedSubject] = useState<'average' | SubjectKey>('average');
  const [studentSort, setStudentSort] = useState<StudentSortKey>('score_desc');
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'analysis') return;
    if (voiceSearchTarget.analysisSubTab) {
      setActiveSubTab(voiceSearchTarget.analysisSubTab);
    }
    if (voiceSearchTarget.term) {
      setMetric(
        voiceSearchTarget.term === 'term2'
          ? 'term2Average'
          : voiceSearchTarget.term === 'term3'
          ? 'term3Average'
          : 'term1Average',
      );
    }
    if (voiceSearchTarget.className) {
      setLevelFilter('all');
      setClassFilter(voiceSearchTarget.className);
    } else if (voiceSearchTarget.levelFilter) {
      setLevelFilter(voiceSearchTarget.levelFilter);
      setClassFilter('all');
    } else if (voiceSearchTarget.analysisSubTab === 'students') {
      setLevelFilter('all');
      setClassFilter('all');
    }
    if (voiceSearchTarget.subjectKey) {
      setFocusedSubject(voiceSearchTarget.subjectKey);
    }
    if (voiceSearchTarget.studentSort) {
      setStudentSort(voiceSearchTarget.studentSort);
    }
    if (voiceSearchTarget.bracketFilter) {
      setBracketFilter(voiceSearchTarget.bracketFilter);
    }
    if (voiceSearchTarget.analysisSubTab === 'students') {
      setSearch(voiceSearchTarget.query || '');
    }
    setPage(1);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);

  // Term comparison filter
  const [cmpFrom, setCmpFrom] = useState<TermKey>('term1');
  const [cmpTo, setCmpTo] = useState<TermKey>('term2');
  const [cmpFilter, setCmpFilter] = useState<'all' | 'improved' | 'declined' | 'stable'>('all');

  // Subject grades importer
  const [importOpen, setImportOpen] = useState(false);
  const [importTerm, setImportTerm] = useState<TermKey>('term1');
  const [importMode, setImportMode] = useState<'multi' | 'single'>('multi');
  const [singleSubjectKey, setSingleSubjectKey] = useState<SubjectKey>('math');
  const [syncTermAvg, setSyncTermAvg] = useState(false);
  const [importText, setImportText] = useState('');
  const [importPreview, setImportPreview] = useState<SubjectImportParseResult | null>(null);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Per-student subject editor modal
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [editorScores, setEditorScores] = useState<SubjectScoresMap>({});
  const [savingEditor, setSavingEditor] = useState(false);

  const activeSubjectTerm: TermKey = METRIC_TO_TERM[metric] || 'term1';

  const recordsByStudentTerm = useMemo(() => {
    const map = new Map<string, SubjectGradeRecord>();
    for (const r of subjectGrades) {
      map.set(`${r.studentId}__${r.term}`, r);
    }
    return map;
  }, [subjectGrades]);

  const classOptions = useMemo(() => {
    const relevant =
      levelFilter === 'all' ? students : students.filter((s) => s.level === levelFilter);
    const order: Record<MiddleLevel, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
    const map = new Map<string, { className: string; level: MiddleLevel; sec: number }>();
    for (const s of relevant) {
      if (!map.has(s.className)) {
        map.set(s.className, {
          className: s.className,
          level: s.level,
          sec: Number.parseInt(s.sectionNumber || '0', 10) || 0,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => order[a.level] - order[b.level] || a.sec - b.sec)
      .map((x) => x.className);
  }, [students, levelFilter]);

  const scopedStudents = useMemo(() => {
    return students.filter((s) => {
      if (levelFilter !== 'all' && s.level !== levelFilter) return false;
      if (classFilter !== 'all' && s.className !== classFilter) return false;
      if (genderFilter !== 'all' && s.gender !== genderFilter) return false;
      return true;
    });
  }, [students, levelFilter, classFilter, genderFilter]);

  // Overall numeric values for scopedStudents on selected metric
  const scopedValues = useMemo(() => {
    const vals: number[] = [];
    for (const s of scopedStudents) {
      const p = tryParseGradeAverage(s[metric] || '');
      if (p !== null) vals.push(Number(p));
    }
    return vals;
  }, [scopedStudents, metric]);

  const kpis = useMemo(() => computeNumericStats(scopedValues), [scopedValues]);

  // Distribution brackets across scopedStudents
  const brackets = useMemo(() => {
    const items: Array<{
      id: BracketFilter;
      label: string;
      sub: string;
      count: number;
      pct: number;
      barClass: string;
      textClass: string;
    }> = [
      { id: 'honor', label: '16.00 فأكثر', sub: 'امتياز · لوحة شرف', count: 0, pct: 0, barClass: 'bg-emerald-600', textClass: 'text-emerald-800' },
      { id: 'good', label: '14.00 – 15.99', sub: 'جيد جداً · تهنئة', count: 0, pct: 0, barClass: 'bg-teal-600', textClass: 'text-teal-800' },
      { id: 'fair', label: '12.00 – 13.99', sub: 'مستحسن · تشجيع', count: 0, pct: 0, barClass: 'bg-cyan-600', textClass: 'text-cyan-800' },
      { id: 'pass', label: '10.00 – 11.99', sub: 'ناجح · مقبول', count: 0, pct: 0, barClass: 'bg-sky-500', textClass: 'text-sky-800' },
      { id: 'near', label: '8.00 – 9.99', sub: 'قريب من النجاح · استدراك', count: 0, pct: 0, barClass: 'bg-amber-500', textClass: 'text-amber-800' },
      { id: 'struggling', label: 'أقل من 8.00', sub: 'تعثر حاد · دعم فوري', count: 0, pct: 0, barClass: 'bg-rose-500', textClass: 'text-rose-800' },
    ];
    for (const v of scopedValues) {
      if (v >= 16) items[0].count += 1;
      else if (v >= 14) items[1].count += 1;
      else if (v >= 12) items[2].count += 1;
      else if (v >= 10) items[3].count += 1;
      else if (v >= 8) items[4].count += 1;
      else items[5].count += 1;
    }
    const denom = scopedValues.length || 1;
    for (const item of items) {
      item.pct = Math.round((item.count / denom) * 1000) / 10;
    }
    return items;
  }, [scopedValues]);

  // Classes Analysis
  const classesAnalysis = useMemo(
    () => buildClassesAnalysis(scopedStudents, metric),
    [scopedStudents, metric],
  );

  // Subjects Analysis (for activeSubjectTerm)
  const subjectsAnalysis = useMemo(
    () => buildSubjectsAnalysis(scopedStudents, activeSubjectTerm, recordsByStudentTerm),
    [scopedStudents, activeSubjectTerm, recordsByStudentTerm],
  );

  const recordedSubjects = useMemo(
    () => subjectsAnalysis.filter((s) => s.evaluatedCount > 0),
    [subjectsAnalysis],
  );

  const totalSubjectRecordsInScope = useMemo(() => {
    let count = 0;
    for (const stu of scopedStudents) {
      const rec = recordsByStudentTerm.get(`${stu.id}__${activeSubjectTerm}`);
      if (rec && Object.keys(rec.scores).length > 0) count += 1;
    }
    return count;
  }, [scopedStudents, recordsByStudentTerm, activeSubjectTerm]);

  // Cross Matrix: Classes x Subjects
  const crossMatrix = useMemo(() => {
    if (recordedSubjects.length === 0) return [];
    const activeClassNames = classesAnalysis.map((c) => c.className);
    const studentsByClass = new Map<string, Student[]>();
    for (const s of scopedStudents) {
      const arr = studentsByClass.get(s.className) || [];
      arr.push(s);
      studentsByClass.set(s.className, arr);
    }

    return activeClassNames.map((className) => {
      const clsStudents = studentsByClass.get(className) || [];
      const cells: Record<string, number | null> = {};
      for (const sItem of recordedSubjects) {
        const vals: number[] = [];
        for (const stu of clsStudents) {
          const rec = recordsByStudentTerm.get(`${stu.id}__${activeSubjectTerm}`);
          const raw = rec?.scores?.[sItem.subject.key];
          if (!raw) continue;
          const p = tryParseGradeAverage(String(raw));
          if (p !== null) vals.push(Number(p));
        }
        cells[sItem.subject.key] =
          vals.length > 0
            ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100
            : null;
      }
      return { className, count: clsStudents.length, cells };
    });
  }, [classesAnalysis, recordedSubjects, scopedStudents, recordsByStudentTerm, activeSubjectTerm]);

  // Enriched Ranked Student List
  const enrichedStudents = useMemo(() => {
    const rows = scopedStudents.map((stu) => {
      const subjRecord = recordsByStudentTerm.get(`${stu.id}__${activeSubjectTerm}`);
      const weightedSubjAvg = computeWeightedSubjectAverage(subjRecord?.scores, stu.level);
      const rawMetric = tryParseGradeAverage(stu[metric] || '');
      const metricValue = rawMetric !== null ? Number(rawMetric) : null;

      let activeScore: number | null = metricValue;
      if (focusedSubject !== 'average') {
        const sRaw = subjRecord?.scores?.[focusedSubject];
        const sParsed = sRaw ? tryParseGradeAverage(String(sRaw)) : null;
        activeScore = sParsed !== null ? Number(sParsed) : null;
      }

      const enteredSubjectsCount = subjRecord
        ? Object.values(subjRecord.scores).filter((v) => v !== undefined && String(v).trim() !== '').length
        : 0;

      return {
        student: stu,
        subjRecord,
        enteredSubjectsCount,
        weightedSubjAvg,
        metricValue,
        activeScore,
        appreciation: classifyAppreciation(activeScore),
      };
    });

    // Compute rank based on activeScore descending
    const scoredSorted = [...rows]
      .filter((r) => r.activeScore !== null)
      .sort((a, b) => (b.activeScore ?? -1) - (a.activeScore ?? -1));
    const rankMap = new Map<string, number>();
    let currentRank = 0;
    let lastScore: number | null = null;
    scoredSorted.forEach((r, idx) => {
      if (r.activeScore !== lastScore) {
        currentRank = idx + 1;
        lastScore = r.activeScore;
      }
      rankMap.set(r.student.id, currentRank);
    });

    const withRank = rows.map((r) => ({ ...r, rank: rankMap.get(r.student.id) ?? 0 }));
    const q = search.trim().toLowerCase();

    const filtered = withRank.filter((r) => {
      if (!matchesBracket(r.activeScore, bracketFilter)) return false;
      if (q) {
        return (
          r.student.fullName.toLowerCase().includes(q) ||
          r.student.nationalId.toLowerCase().includes(q) ||
          r.student.className.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return filtered.sort((a, b) => {
      if (studentSort === 'name_asc') {
        return a.student.fullName.localeCompare(b.student.fullName, 'ar');
      }
      if (studentSort === 'absence_desc') {
        return b.student.absenceCount - a.student.absenceCount;
      }
      if (studentSort === 'score_asc') {
        if (a.activeScore === null && b.activeScore === null) return 0;
        if (a.activeScore === null) return 1;
        if (b.activeScore === null) return -1;
        return a.activeScore - b.activeScore;
      }
      // score_desc
      if (a.activeScore === null && b.activeScore === null) {
        return a.student.fullName.localeCompare(b.student.fullName, 'ar');
      }
      if (a.activeScore === null) return 1;
      if (b.activeScore === null) return -1;
      return b.activeScore - a.activeScore;
    });
  }, [
    scopedStudents,
    recordsByStudentTerm,
    activeSubjectTerm,
    metric,
    focusedSubject,
    search,
    bracketFilter,
    studentSort,
  ]);

  const totalPages = Math.max(1, Math.ceil(enrichedStudents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return enrichedStudents.slice(start, start + PAGE_SIZE);
  }, [enrichedStudents, safePage]);

  // Term comparison rows
  const comparisonData = useMemo(() => {
    const fieldOf = (t: TermKey): EvaluationMetricKey =>
      t === 'term1' ? 'term1Average' : t === 'term2' ? 'term2Average' : 'term3Average';
    const fFrom = fieldOf(cmpFrom);
    const fTo = fieldOf(cmpTo);

    const fromVals: number[] = [];
    const toVals: number[] = [];
    let improved = 0;
    let declined = 0;
    let stable = 0;

    const rows = scopedStudents
      .map((stu) => {
        const aStr = tryParseGradeAverage(stu[fFrom] || '');
        const bStr = tryParseGradeAverage(stu[fTo] || '');
        const fromVal = aStr !== null ? Number(aStr) : null;
        const toVal = bStr !== null ? Number(bStr) : null;
        if (fromVal !== null) fromVals.push(fromVal);
        if (toVal !== null) toVals.push(toVal);
        const delta =
          fromVal !== null && toVal !== null ? Math.round((toVal - fromVal) * 100) / 100 : null;
        let status: 'improved' | 'declined' | 'stable' | 'incomplete' = 'incomplete';
        if (delta !== null) {
          if (delta >= 0.5) {
            status = 'improved';
            improved += 1;
          } else if (delta <= -0.5) {
            status = 'declined';
            declined += 1;
          } else {
            status = 'stable';
            stable += 1;
          }
        }
        return { student: stu, fromVal, toVal, delta, status };
      })
      .filter((r) => {
        if (cmpFilter === 'all') return r.fromVal !== null || r.toVal !== null;
        return r.status === cmpFilter;
      })
      .sort((a, b) => {
        if (a.delta === null && b.delta === null) return 0;
        if (a.delta === null) return 1;
        if (b.delta === null) return -1;
        return cmpFilter === 'declined' ? a.delta - b.delta : b.delta - a.delta;
      });

    return {
      fromStats: computeNumericStats(fromVals),
      toStats: computeNumericStats(toVals),
      improved,
      declined,
      stable,
      rows,
    };
  }, [scopedStudents, cmpFrom, cmpTo, cmpFilter]);

  const scopeLabel = useMemo(() => {
    const parts: string[] = [];
    if (classFilter !== 'all') parts.push(`القسم: ${classFilter}`);
    else if (levelFilter !== 'all') parts.push(LEVEL_LABELS[levelFilter]);
    else parts.push('جميع أقسام المتوسطة');
    if (genderFilter !== 'all') parts.push(genderFilter === 'ذكر' ? 'ذكور فقط' : 'إناث فقط');
    return parts.join(' · ');
  }, [classFilter, levelFilter, genderFilter]);

  // Handlers
  const drillToClass = (clsName: string) => {
    setClassFilter(clsName);
    setBracketFilter('all');
    setFocusedSubject('average');
    setActiveSubTab('students');
    setPage(1);
  };

  const drillToSubject = (subjKey: SubjectKey) => {
    setFocusedSubject(subjKey);
    setBracketFilter('all');
    setStudentSort('score_desc');
    setActiveSubTab('students');
    setPage(1);
  };

  const drillToBracket = (b: BracketFilter) => {
    setFocusedSubject('average');
    setBracketFilter(b);
    setActiveSubTab('students');
    setPage(1);
  };

  const openStudentEditor = (stu: Student) => {
    const existing = recordsByStudentTerm.get(`${stu.id}__${activeSubjectTerm}`);
    setEditingStudent(stu);
    setEditorScores({ ...(existing?.scores || {}) });
    setErrorMsg(null);
  };

  const handleSaveStudentScores = async () => {
    if (!editingStudent) return;
    setSavingEditor(true);
    setErrorMsg(null);
    try {
      const normalizedMap: SubjectScoresMap = {};
      for (const subj of MIDDLE_SCHOOL_SUBJECTS) {
        const raw = editorScores[subj.key];
        if (raw && String(raw).trim()) {
          normalizedMap[subj.key] = normalizeGradeAverage(String(raw));
        }
      }
      const existing = recordsByStudentTerm.get(`${editingStudent.id}__${activeSubjectTerm}`);
      await saveStudentSubjectGrades(
        uid,
        editingStudent,
        activeSubjectTerm,
        normalizedMap,
        existing,
      );
      setBannerMsg(
        `تم حفظ نقاط المواد للتلميذ (${editingStudent.fullName}) في ${TERM_KEY_LABELS[activeSubjectTerm]}.`,
      );
      setEditingStudent(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ نقاط المواد.');
    } finally {
      setSavingEditor(false);
    }
  };

  const handleDeleteStudentScores = async () => {
    if (!editingStudent) return;
    const existing = recordsByStudentTerm.get(`${editingStudent.id}__${activeSubjectTerm}`);
    if (!existing) return;
    setSavingEditor(true);
    try {
      await deleteSubjectGradeRecord(existing.id);
      setBannerMsg(`تم حذف سجل نقاط المواد للتلميذ (${editingStudent.fullName}).`);
      setEditingStudent(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حذف السجل.');
    } finally {
      setSavingEditor(false);
    }
  };

  const handleUploadSubjectFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBannerMsg(null);
    setBusyMsg('جاري قراءة الملف ومطابقة المواد والتلاميذ...');
    try {
      const res = await parseSubjectGradesSpreadsheetFile(file, students, {
        levelFilter,
        classFilter,
        mode: importMode,
        singleSubjectKey,
      });
      setImportPreview(res);
      if (res.matched.length === 0) {
        setErrorMsg('لم يتم العثور على نقاط مطابقة لأسماء التلاميذ في هذا الملف.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر قراءة ملف Excel.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handlePreviewPastedText = () => {
    setErrorMsg(null);
    if (!importText.trim()) {
      setImportPreview(null);
      return;
    }
    const res = parseSubjectGradesTextInput(importText, students, {
      levelFilter,
      classFilter,
      mode: importMode,
      singleSubjectKey,
    });
    setImportPreview(res);
  };

  const handleCommitSubjectImport = async () => {
    if (!importPreview || importPreview.matched.length === 0) return;
    setErrorMsg(null);
    setBannerMsg(null);
    setBusyMsg(`جاري حفظ نقاط المواد لـ (${importPreview.matched.length}) تلميذ...`);
    try {
      const count = await batchUpsertSubjectGrades(
        uid,
        importTerm,
        importPreview.matched,
        recordsByStudentTerm,
        syncTermAvg,
        (done, total) => setBusyMsg(`تم حفظ ${done} من أصل ${total} تلميذ...`),
      );
      setImportPreview(null);
      setImportText('');
      setImportOpen(false);
      setBannerMsg(
        `تم استيراد وحفظ نقاط المواد لـ (${count}) تلميذ في ${TERM_KEY_LABELS[importTerm]} بنجاح.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ نقاط المواد المستوردة.');
    } finally {
      setBusyMsg(null);
    }
  };

  const unsyncedBundledCount = useMemo(
    () =>
      subjectGrades.filter(
        (r) => r.term === 'term1' && r.createdBy === 'official_pdf_bundle',
      ).length,
    [subjectGrades],
  );

  const handleSyncBundledToCloud = async () => {
    const unsynced = subjectGrades.filter(
      (r) => r.term === 'term1' && r.createdBy === 'official_pdf_bundle',
    );
    if (unsynced.length === 0) return;
    const stuById = new Map(students.map((s) => [s.id, s]));
    const patches = unsynced
      .map((r) => {
        const student = stuById.get(r.studentId);
        return student ? { student, scores: r.scores } : null;
      })
      .filter((x): x is { student: Student; scores: SubjectScoresMap } => x !== null);

    if (patches.length === 0) return;
    setErrorMsg(null);
    setBannerMsg(null);
    setBusyMsg(`جاري مزامنة (${patches.length}) سجل مواد مع السحابة...`);
    try {
      const done = await batchUpsertSubjectGrades(
        uid,
        'term1',
        patches,
        recordsByStudentTerm,
        false,
        (cur, total) => setBusyMsg(`تمت مزامنة ${cur} من أصل ${total} تلميذ إلى السحابة...`),
      );
      setBannerMsg(`تمت مزامنة نقاط المواد لـ (${done}) تلميذ إلى السحابة بنجاح.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذرت مزامنة نقاط المواد مع السحابة.');
    } finally {
      setBusyMsg(null);
    }
  };

  const handleExportCsv = () => {
    let lines: string[] = [];
    let filename = 'تحليل-النتائج.csv';

    if (activeSubTab === 'classes') {
      lines = [
        ['الرتبة', 'القسم', 'المستوى', 'التعداد', 'المقيمون', 'المتوسط', 'أعلى', 'أدنى', 'الناجحون', 'نسبة النجاح %', 'التميز ≥14', 'التعثر <8', 'الانحراف المعياري'].join(';'),
        ...classesAnalysis.map((c, i) =>
          [
            i + 1,
            c.className,
            LEVEL_LABELS[c.level],
            c.totalStudents,
            c.evaluatedCount,
            c.average?.toFixed(2) ?? '',
            c.highest?.toFixed(2) ?? '',
            c.lowest?.toFixed(2) ?? '',
            c.passCount,
            c.passRate?.toFixed(1) ?? '',
            c.excellenceCount,
            c.strugglingCount,
            c.stdDev?.toFixed(2) ?? '',
          ].join(';'),
        ),
      ];
      filename = `تحليل-الاقسام-${GRADE_COLUMN_LABELS[metric]}.csv`;
    } else if (activeSubTab === 'subjects') {
      lines = [
        ['المادة', 'المقيمون', 'المتوسط', 'أعلى نقطة', 'أدنى نقطة', 'الناجحون', 'نسبة النجاح %', 'دون 10', 'التميز ≥14'].join(';'),
        ...recordedSubjects.map((s) =>
          [
            s.subject.label,
            s.evaluatedCount,
            s.average?.toFixed(2) ?? '',
            s.highest?.toFixed(2) ?? '',
            s.lowest?.toFixed(2) ?? '',
            s.passCount,
            s.passRate?.toFixed(1) ?? '',
            s.failCount,
            s.excellenceCount,
          ].join(';'),
        ),
      ];
      filename = `تحليل-المواد-${TERM_KEY_LABELS[activeSubjectTerm]}.csv`;
    } else {
      const scoreHeader =
        focusedSubject === 'average'
          ? GRADE_COLUMN_LABELS[metric]
          : MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === focusedSubject)?.label || 'النقطة';
      lines = [
        ['الرتبة', 'رقم التعريف', 'اللقب والاسم', 'القسم', scoreHeader, 'المعدل المحسوب للمواد', 'الغيابات', 'التقدير'].join(';'),
        ...enrichedStudents.map((r) =>
          [
            r.rank || '',
            r.student.nationalId,
            r.student.fullName,
            r.student.className,
            r.activeScore !== null ? r.activeScore.toFixed(2) : '',
            r.weightedSubjAvg !== null ? r.weightedSubjAvg.toFixed(2) : '',
            r.student.absenceCount,
            r.appreciation.label,
          ].join(';'),
        ),
      ];
      filename = `قائمة-التلاميذ-المصنفة-${classFilter !== 'all' ? classFilter : 'الكل'}.csv`;
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handleTriggerPrint = () => {
    const scoreLabel =
      focusedSubject === 'average'
        ? GRADE_COLUMN_LABELS[metric]
        : MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === focusedSubject)?.label || 'النقطة';

    onPrintReport({
      title: 'تقرير تحليل النتائج البيداغوجية للأقسام والمواد',
      subtitle: 'إحصاءات الأقسام والمواد وقوائم التلاميذ المصنفة',
      termLabel: GRADE_COLUMN_LABELS[metric],
      scopeLabel,
      kpis: {
        totalStudents: scopedStudents.length,
        evaluatedCount: kpis.evaluatedCount,
        overallAverage: kpis.average,
        highest: kpis.highest,
        lowest: kpis.lowest,
        passCount: kpis.passCount,
        passRate: kpis.passRate,
        excellenceCount: kpis.excellenceCount,
        strugglingCount: kpis.strugglingCount,
      },
      classes: classesAnalysis,
      subjects: subjectsAnalysis,
      students: enrichedStudents.map((r) => ({
        rank: r.rank || 0,
        fullName: r.student.fullName,
        className: r.student.className,
        nationalId: r.student.nationalId,
        scoreLabel,
        scoreValue: r.activeScore,
        subjectAverage: r.weightedSubjAvg,
        absenceCount: r.student.absenceCount,
        appreciation: r.appreciation.label,
      })),
    });
  };

  const focusedSubjectObj =
    focusedSubject === 'average'
      ? null
      : MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === focusedSubject) || null;

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section aria-label="ملخص تحليل النتائج" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card-sculpted bg-gradient-to-br from-teal-50/95 via-white to-emerald-50/60 border border-teal-200/90 p-5">
          <div className="text-xs font-semibold text-teal-900 mb-1.5">التلاميذ المقيمون في النطاق</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            {kpis.evaluatedCount}{' '}
            <span className="text-sm font-normal text-slate-500">/ {scopedStudents.length}</span>
          </div>
          <div className="text-xs text-teal-800/80 mt-1 tabular-nums">
            نقاط المواد المسجلة: {totalSubjectRecordsInScope} تلميذ · {scopeLabel}
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-cyan-50/95 via-white to-sky-50/60 border border-cyan-200/90 p-5">
          <div className="text-xs font-semibold text-cyan-900 mb-1.5">المعدل العام للنطاق</div>
          <div className="text-2xl font-bold text-cyan-950 font-mono tabular-nums" dir="ltr">
            {kpis.average !== null ? `${kpis.average.toFixed(2)} / 20` : '—'}
          </div>
          <div className="text-xs text-cyan-800/80 mt-1 tabular-nums">
            الأعلى: {kpis.highest?.toFixed(2) ?? '—'} · الأدنى: {kpis.lowest?.toFixed(2) ?? '—'}
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/60 border border-emerald-200/90 p-5">
          <div className="text-xs font-semibold text-emerald-900 mb-1.5">نسبة النجاح (≥ 10.00)</div>
          <div className="text-2xl font-bold text-emerald-800 font-mono tabular-nums" dir="ltr">
            {kpis.passRate !== null ? `${kpis.passRate.toFixed(1)}%` : '—'}
          </div>
          <div className="text-xs text-emerald-800/80 mt-1 tabular-nums">
            ناجحون: {kpis.passCount} · دون المعدل: {kpis.failCount}
          </div>
        </div>

        <div className="card-sculpted bg-gradient-to-br from-amber-50/95 via-white to-rose-50/50 border border-amber-200/90 p-5">
          <div className="text-xs font-semibold text-amber-900 mb-1.5">مؤشر التميز والتعثر</div>
          <div className="text-2xl font-bold text-slate-900 tabular-nums">
            <span className="text-emerald-700">{kpis.excellenceCount}</span>
            <span className="text-slate-300 mx-1.5">/</span>
            <span className="text-rose-700">{kpis.strugglingCount}</span>
          </div>
          <div className="text-xs text-amber-900/80 mt-1 tabular-nums">
            امتياز وتهنئة (≥14) مقابل تعثر (&lt;8)
          </div>
        </div>
      </section>

      {/* Main Toolbar & Global Filters */}
      <section className="card-sculpted bg-white/95 border border-teal-200/80 p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              تحليل النتائج للأقسام والمواد مع قوائم التلاميذ
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              إحصاءات دقيقة للمعدلات ونسب النجاح لكل قسم ومادة، مع ترتيب التلاميذ ومقارنة الفصول وطباعة تقارير مجالس الأقسام
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {unsyncedBundledCount > 0 && (
              <button
                type="button"
                onClick={() => void handleSyncBundledToCloud()}
                disabled={Boolean(busyMsg)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-teal-300 bg-teal-50 text-teal-950 text-xs font-semibold hover:bg-teal-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
              >
                <CloudUpload className="w-4 h-4 text-teal-700" />
                <span>مزامنة للسحابة ({unsyncedBundledCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setImportTerm(activeSubjectTerm);
                setImportOpen((prev) => !prev);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>استيراد نقاط المواد</span>
            </button>

            <button
              type="button"
              onClick={handleTriggerPrint}
              disabled={scopedStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-cyan-300 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Printer className="w-4 h-4 text-cyan-700" />
              <span>طباعة التقرير (A4)</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={scopedStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl border border-teal-200 bg-teal-50/60 text-teal-950 text-xs font-semibold hover:bg-teal-100 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <Download className="w-4 h-4 text-teal-700" />
              <span>تصدير Excel (CSV)</span>
            </button>
          </div>
        </div>

        {/* Status Feedback */}
        {busyMsg && (
          <div className="p-3 rounded-xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-950 font-medium">
            {busyMsg}
          </div>
        )}
        {bannerMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-2 text-xs text-emerald-900 font-medium">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              {bannerMsg}
            </span>
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="text-emerald-700 hover:text-emerald-950"
              aria-label="إخفاء الرسالة"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-2 text-xs text-rose-800">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-rose-700"
              aria-label="إخفاء الخطأ"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Global Filters Row */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-teal-100 text-xs">
          <select
            value={metric}
            onChange={(e) => {
              setMetric(e.target.value as EvaluationMetricKey);
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua font-semibold text-teal-950"
            aria-label="اختر الفصل أو التقييم"
          >
            <option value="term1Average">{GRADE_COLUMN_LABELS.term1Average}</option>
            <option value="term2Average">{GRADE_COLUMN_LABELS.term2Average}</option>
            <option value="term3Average">{GRADE_COLUMN_LABELS.term3Average}</option>
            <option value="annualAverage">{GRADE_COLUMN_LABELS.annualAverage}</option>
            <option value="bemAverage">{GRADE_COLUMN_LABELS.bemAverage}</option>
          </select>

          <select
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value as 'all' | MiddleLevel);
              setClassFilter('all');
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب السنة"
          >
            <option value="all">كل السنوات ({students.length})</option>
            {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>

          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب القسم"
          >
            <option value="all">كل الأقسام ({classOptions.length})</option>
            {classOptions.map((cls) => (
              <option key={cls} value={cls}>
                {cls}
              </option>
            ))}
          </select>

          <select
            value={genderFilter}
            onChange={(e) => {
              setGenderFilter(e.target.value as 'all' | 'ذكر' | 'أنثى');
              setPage(1);
            }}
            className="px-3 py-2 border field-aqua"
            aria-label="تصفية حسب الجنس"
          >
            <option value="all">ذكور وإناث</option>
            <option value="ذكر">ذكور فقط</option>
            <option value="أنثى">إناث فقط</option>
          </select>

          {/* Sub-Tabs Segmented Bar */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-teal-50/90 border border-teal-200/80 rounded-xl mr-auto">
            {(
              [
                { id: 'classes', label: 'تحليل الأقسام', icon: BarChart3 },
                { id: 'subjects', label: 'تحليل المواد', icon: BookOpen },
                { id: 'students', label: 'قوائم التلاميذ', icon: Users },
                { id: 'comparison', label: 'مقارنة الفصول', icon: GitCompareArrows },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = activeSubTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveSubTab(t.id);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'text-teal-900 hover:bg-white/80'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Subject Grades Importer */}
        {importOpen && (
          <div className="pt-4 mt-2 border-t border-teal-200 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">
                  استيراد نقاط المواد من Excel أو CSV أو لصق مباشر
                </div>
                <p className="text-slate-600 mt-0.5">
                  يدعم الاستيراد المتعدد (كل المواد في جدول واحد مثل ملفات الرقمنة) أو استيراد مادة واحدة منفصلة مع المطابقة الذكية باللقب والاسم أو رقم التعريف.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="إغلاق الاستيراد"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">الفصل الدراسي</label>
                <select
                  value={importTerm}
                  onChange={(e) => setImportTerm(e.target.value as TermKey)}
                  className="w-full px-3 py-2 border field-aqua"
                >
                  <option value="term1">{TERM_KEY_LABELS.term1}</option>
                  <option value="term2">{TERM_KEY_LABELS.term2}</option>
                  <option value="term3">{TERM_KEY_LABELS.term3}</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">طريقة الاستيراد</label>
                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'multi' | 'single')}
                  className="w-full px-3 py-2 border field-aqua"
                >
                  <option value="multi">عدة مواد دفعة واحدة (أعمدة المواد)</option>
                  <option value="single">مادة واحدة فقط</option>
                </select>
              </div>

              {importMode === 'single' ? (
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">اختر المادة</label>
                  <select
                    value={singleSubjectKey}
                    onChange={(e) => setSingleSubjectKey(e.target.value as SubjectKey)}
                    className="w-full px-3 py-2 border field-aqua"
                  >
                    {MIDDLE_SCHOOL_SUBJECTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex items-end pb-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-700 font-medium">
                    <input
                      type="checkbox"
                      checked={syncTermAvg}
                      onChange={(e) => setSyncTermAvg(e.target.checked)}
                      className="rounded border-teal-300 text-teal-700 focus:ring-teal-500"
                    />
                    <span>تحديث معدل الفصل للتلميذ أيضاً</span>
                  </label>
                </div>
              )}

              <div className="flex flex-wrap items-end gap-2">
                <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-700 text-white font-semibold hover:bg-teal-800 cursor-pointer whitespace-nowrap min-h-[38px]">
                  <Upload className="w-4 h-4" />
                  <span>رفع Excel / CSV</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv,.tsv,.txt,.html,.htm"
                    disabled={Boolean(busyMsg)}
                    onChange={(e) => void handleUploadSubjectFile(e)}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={handlePreviewPastedText}
                  className="px-3.5 py-2 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 font-semibold hover:bg-cyan-100 whitespace-nowrap min-h-[38px]"
                >
                  معاينة النص
                </button>
              </div>
            </div>

            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={
                importMode === 'multi'
                  ? 'الصق جدول نقاط المواد من Excel (مثال):\nاللقب والاسم\tاللغة العربية\tالرياضيات\tالفرنسية\tالإنجليزية\nبن علي أحمد\t14.50\t12.00\t13.25\t15.00'
                  : 'الصق قائمة نقط المادة هنا:\nبن علي أحمد\t14.50\nمغيت سارة\t16.00'
              }
              className="w-full p-3 border field-aqua font-sans"
            />

            {importPreview && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-700 tabular-nums">
                    <span className="font-semibold text-slate-900">
                      المصدر: {importPreview.sourceLabel}
                    </span>
                    <span>
                      التلاميذ المطابقون:{' '}
                      <strong className="text-emerald-700">{importPreview.matched.length}</strong>
                    </span>
                    <span>
                      المواد المكتشفة:{' '}
                      <strong className="text-teal-800">
                        {importPreview.detectedSubjects.map((s) => s.shortLabel).join('، ') || '—'}
                      </strong>
                    </span>
                    {importPreview.unmatchedLines.length > 0 && (
                      <span className="text-amber-700">
                        غير مطابق: {importPreview.unmatchedLines.length}
                      </span>
                    )}
                  </div>

                  {importPreview.matched.length > 0 && (
                    <button
                      type="button"
                      disabled={Boolean(busyMsg)}
                      onClick={() => void handleCommitSubjectImport()}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
                    >
                      <Save className="w-4 h-4" />
                      <span>اعتماد وحفظ ({importPreview.matched.length}) تلميذ</span>
                    </button>
                  )}
                </div>

                {importPreview.matched.length > 0 && (
                  <div className="max-h-48 overflow-y-auto border border-teal-200 rounded-xl bg-white divide-y divide-slate-100">
                    {importPreview.matched.slice(0, 40).map((m) => (
                      <div
                        key={m.student.id}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="font-medium text-slate-900">
                          {m.student.fullName}{' '}
                          <span className="text-slate-500">({m.student.className})</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono tabular-nums text-teal-900">
                          {Object.entries(m.scores).map(([k, v]) => {
                            const lbl = MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === k)?.shortLabel || k;
                            return (
                              <span key={k}>
                                {lbl}: <strong>{v}</strong>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {importPreview.unmatchedLines.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                    <div className="font-semibold mb-1">أسطر تعذر ربطها تلقائياً:</div>
                    <div className="max-h-20 overflow-y-auto space-y-0.5 text-[11px]">
                      {importPreview.unmatchedLines.slice(0, 12).map((l, i) => (
                        <div key={`${l}-${i}`}>{l}</div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Sub-Tab 1: Classes Analysis */}
      {activeSubTab === 'classes' && (
        <div className="space-y-6">
          {/* Distribution Brackets */}
          <section className="card-sculpted bg-white/95 border border-teal-200/80 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  توزيع التلاميذ حسب فئات المعدلات ({GRADE_COLUMN_LABELS[metric]})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  اضغط على أي فئة لعرض قائمة التلاميذ التابعين لها مباشرة
                </p>
              </div>
              {kpis.evaluatedCount === 0 && onNavigateGrades && (
                <button
                  type="button"
                  onClick={onNavigateGrades}
                  className="text-xs font-semibold text-teal-700 hover:underline whitespace-nowrap"
                >
                  الانتقال لإدخال المعدلات الفصلية
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 pt-2 border-t border-teal-100">
              {brackets.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => drillToBracket(b.id)}
                  className="text-right group space-y-1.5 hover:opacity-90 transition-opacity"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-slate-900 group-hover:text-teal-800 transition-colors">
                      {b.label}
                    </span>
                    <span className={`font-mono tabular-nums font-bold ${b.textClass}`}>
                      {b.count} تلميذ · {b.pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${b.barClass}`}
                      style={{ width: `${Math.min(100, b.pct)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500">{b.sub}</div>
                </button>
              ))}
            </div>
          </section>

          {/* Classes Visual Chart + Table */}
          <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
            <div className="p-5 border-b border-teal-100 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  ترتيب ومقارنة الأقسام ({classesAnalysis.length} قسم)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  اضغط على اسم القسم أو زر العرض للانتقال إلى قائمة تلاميذه المصنفة
                </p>
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                مرتبة من الأعلى متوسطاً إلى الأدنى
              </div>
            </div>

            {classesAnalysis.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                لا توجد أقسام ضمن التصفية الحالية.
              </div>
            ) : (
              <>
                {/* Compact Horizontal Bar Chart */}
                {classesAnalysis.some((c) => c.average !== null) && (
                  <div className="p-5 border-b border-teal-100 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
                    {classesAnalysis.map((cls) => {
                      const avg = cls.average ?? 0;
                      const pct = Math.min(100, (avg / 20) * 100);
                      const barTone =
                        cls.average === null
                          ? 'bg-slate-200'
                          : avg >= 12
                            ? 'bg-emerald-600'
                            : avg >= 10
                              ? 'bg-teal-600'
                              : avg >= 8.5
                                ? 'bg-amber-500'
                                : 'bg-rose-500';
                      return (
                        <button
                          key={cls.className}
                          type="button"
                          onClick={() => drillToClass(cls.className)}
                          className="flex items-center gap-3 text-right hover:bg-teal-50/50 rounded-lg px-2 py-1 transition-colors"
                        >
                          <span className="w-12 text-xs font-bold text-slate-900 shrink-0">
                            {cls.className}
                          </span>
                          <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${barTone}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-14 text-left font-mono text-xs tabular-nums font-bold text-slate-800 shrink-0" dir="ltr">
                            {cls.average !== null ? cls.average.toFixed(2) : '—'}
                          </span>
                          <span className="w-12 text-left font-mono text-[11px] tabular-nums text-slate-500 shrink-0" dir="ltr">
                            {cls.passRate !== null ? `${cls.passRate.toFixed(0)}%` : '—'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Detailed Classes Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse whitespace-nowrap text-xs">
                    <thead>
                      <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 font-bold text-teal-950">
                        <th className="py-3 px-3">#</th>
                        <th className="py-3 px-4">القسم</th>
                        <th className="py-3 px-3">التعداد / المقيمون</th>
                        <th className="py-3 px-3">متوسط القسم</th>
                        <th className="py-3 px-3">أعلى</th>
                        <th className="py-3 px-3">أدنى</th>
                        <th className="py-3 px-3">الناجحون (≥10)</th>
                        <th className="py-3 px-3">نسبة النجاح</th>
                        <th className="py-3 px-3">دون 10</th>
                        <th className="py-3 px-3">التميز ≥14</th>
                        <th className="py-3 px-3">التعثر &lt;8</th>
                        <th className="py-3 px-3">الانحراف</th>
                        <th className="py-3 px-3">إجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {classesAnalysis.map((cls, idx) => {
                        const rateTone =
                          cls.passRate === null
                            ? 'text-slate-400'
                            : cls.passRate >= 70
                              ? 'text-emerald-700 font-bold'
                              : cls.passRate >= 50
                                ? 'text-teal-700 font-semibold'
                                : 'text-rose-700 font-bold';
                        return (
                          <tr key={cls.className} className="hover:bg-teal-50/45 transition-colors">
                            <td className="py-2.5 px-3 font-mono text-slate-400 tabular-nums">
                              {idx + 1}
                            </td>
                            <td className="py-2.5 px-4">
                              <button
                                type="button"
                                onClick={() => drillToClass(cls.className)}
                                className="font-bold text-teal-900 hover:underline"
                              >
                                {cls.className}
                              </button>
                              <div className="text-[11px] text-slate-500">
                                {LEVEL_LABELS[cls.level]}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-700">
                              {cls.evaluatedCount} / {cls.totalStudents}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-900" dir="ltr">
                              {cls.average !== null ? cls.average.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-700" dir="ltr">
                              {cls.highest !== null ? cls.highest.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-rose-700" dir="ltr">
                              {cls.lowest !== null ? cls.lowest.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-emerald-800 font-medium">
                              {cls.passCount}
                            </td>
                            <td className={`py-2.5 px-3 font-mono tabular-nums ${rateTone}`} dir="ltr">
                              {cls.passRate !== null ? `${cls.passRate.toFixed(1)}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-amber-800">
                              {cls.failCount}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-emerald-700 font-medium">
                              {cls.excellenceCount}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-rose-700 font-medium">
                              {cls.strugglingCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-500" dir="ltr">
                              {cls.stdDev !== null ? cls.stdDev.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                onClick={() => drillToClass(cls.className)}
                                className="text-xs font-semibold text-teal-700 hover:text-teal-950 hover:underline whitespace-nowrap"
                              >
                                قائمة التلاميذ
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* Sub-Tab 2: Subjects Analysis */}
      {activeSubTab === 'subjects' && (
        <div className="space-y-6">
          {recordedSubjects.length === 0 ? (
            <section className="card-sculpted bg-white/95 border border-teal-200/80 p-10 text-center space-y-4">
              <BookOpen className="w-10 h-10 mx-auto text-teal-400" />
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900">
                  لا توجد نقاط مواد مسجلة بعد لـ {TERM_KEY_LABELS[activeSubjectTerm]}
                </h3>
                <p className="text-xs text-slate-600 max-w-lg mx-auto">
                  لاستعراض تحليل المواد (المتوسط، نسبة النجاح، أعلى وأدنى علامة، ومصفوفة الأقسام × المواد)، قم باستيراد ملف Excel/CSV الخاص بنقاط المواد أو أدخل النقاط يدوياً من قائمة التلاميذ.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setImportTerm(activeSubjectTerm);
                    setImportOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>استيراد نقاط المواد من Excel / CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('students')}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-teal-300 bg-teal-50 text-teal-950 text-xs font-semibold hover:bg-teal-100"
                >
                  <PenLine className="w-4 h-4" />
                  <span>إدخال النقاط يدوياً للتلاميذ</span>
                </button>
              </div>
            </section>
          ) : (
            <>
              {/* Subjects Chart + Summary Table */}
              <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
                <div className="p-5 border-b border-teal-100 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      تحليل النتائج حسب المواد ({TERM_KEY_LABELS[activeSubjectTerm]})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      اضغط على أي مادة لعرض قائمة التلاميذ مرتّبين فيها ومعرفة المتفوقين والمحتاجين للدعم
                    </p>
                  </div>
                  <div className="text-xs text-teal-800 font-semibold tabular-nums">
                    {recordedSubjects.length} مادة مقيّمة · {totalSubjectRecordsInScope} تلميذ
                  </div>
                </div>

                {/* Horizontal Bar Chart */}
                <div className="p-5 border-b border-teal-100 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2.5">
                  {recordedSubjects.map((item) => {
                    const avg = item.average ?? 0;
                    const pct = Math.min(100, (avg / 20) * 100);
                    const barTone =
                      avg >= 13
                        ? 'bg-emerald-600'
                        : avg >= 11
                          ? 'bg-teal-600'
                          : avg >= 9.5
                            ? 'bg-amber-500'
                            : 'bg-rose-500';
                    return (
                      <button
                        key={item.subject.key}
                        type="button"
                        onClick={() => drillToSubject(item.subject.key)}
                        className="flex items-center gap-3 text-right hover:bg-teal-50/50 rounded-lg px-2 py-1 transition-colors"
                      >
                        <span className="w-28 text-xs font-bold text-slate-900 truncate shrink-0">
                          {item.subject.label}
                        </span>
                        <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${barTone}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-12 text-left font-mono text-xs tabular-nums font-bold text-slate-800 shrink-0" dir="ltr">
                          {item.average?.toFixed(2) ?? '—'}
                        </span>
                        <span className="w-11 text-left font-mono text-[11px] tabular-nums text-slate-500 shrink-0" dir="ltr">
                          {item.passRate !== null ? `${item.passRate.toFixed(0)}%` : '—'}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Subjects Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-right border-collapse whitespace-nowrap text-xs">
                    <thead>
                      <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 font-bold text-teal-950">
                        <th className="py-3 px-4">المادة</th>
                        <th className="py-3 px-3">المعامل</th>
                        <th className="py-3 px-3">المقيمون</th>
                        <th className="py-3 px-3">متوسط المادة</th>
                        <th className="py-3 px-3">أعلى</th>
                        <th className="py-3 px-3">أدنى</th>
                        <th className="py-3 px-3">الناجحون</th>
                        <th className="py-3 px-3">نسبة النجاح</th>
                        <th className="py-3 px-3">دون 10</th>
                        <th className="py-3 px-3">تقييم الأداء</th>
                        <th className="py-3 px-3">إجراء</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {subjectsAnalysis.map((s) => {
                        const perf = getSubjectPerformanceLabel(s.average, s.passRate);
                        const coefDisplay =
                          levelFilter !== 'all'
                            ? String(s.subject.coefficients[levelFilter])
                            : `${s.subject.coefficients['1AM']}–${s.subject.coefficients['4AM']}`;
                        return (
                          <tr key={s.subject.key} className="hover:bg-teal-50/45 transition-colors">
                            <td className="py-2.5 px-4 font-bold text-slate-900">
                              {s.subject.label}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                              {coefDisplay}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-700">
                              {s.evaluatedCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-900" dir="ltr">
                              {s.average !== null ? s.average.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-700" dir="ltr">
                              {s.highest !== null ? s.highest.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-rose-700" dir="ltr">
                              {s.lowest !== null ? s.lowest.toFixed(2) : '—'}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-emerald-800">
                              {s.passCount}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums font-semibold" dir="ltr">
                              {s.passRate !== null ? `${s.passRate.toFixed(1)}%` : '—'}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-amber-800">
                              {s.failCount}
                            </td>
                            <td className={`py-2.5 px-3 ${perf.colorClass}`}>{perf.label}</td>
                            <td className="py-2.5 px-3">
                              <button
                                type="button"
                                disabled={s.evaluatedCount === 0}
                                onClick={() => drillToSubject(s.subject.key)}
                                className="text-xs font-semibold text-teal-700 hover:underline disabled:opacity-40 whitespace-nowrap"
                              >
                                قائمة التلاميذ
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Cross-Matrix: Classes x Subjects */}
              {crossMatrix.length > 1 && (
                <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
                  <div className="p-5 border-b border-teal-100">
                    <h3 className="text-sm font-bold text-slate-900">
                      مصفوفة مقارنة الأقسام × المواد ({TERM_KEY_LABELS[activeSubjectTerm]})
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      نظرة شاملة لرصد نقاط القوة والضعف في كل مادة داخل كل قسم (الأخضر ≥ 12 · السماوي 10–11.99 · الأصفر 8–9.99 · الأحمر &lt; 8)
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-center border-collapse whitespace-nowrap text-xs">
                      <thead>
                        <tr className="bg-teal-50/80 border-b border-teal-200 text-teal-950 font-bold">
                          <th className="py-2.5 px-3 text-right sticky right-0 bg-teal-50">
                            القسم
                          </th>
                          {recordedSubjects.map((s) => (
                            <th key={s.subject.key} className="py-2.5 px-2.5">
                              {s.subject.shortLabel}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {crossMatrix.map((row) => (
                          <tr key={row.className}>
                            <td className="py-2 px-3 text-right font-bold text-slate-900 sticky right-0 bg-white border-l border-teal-100">
                              <button
                                type="button"
                                onClick={() => drillToClass(row.className)}
                                className="hover:text-teal-700 hover:underline"
                              >
                                {row.className}
                              </button>
                            </td>
                            {recordedSubjects.map((s) => {
                              const val = row.cells[s.subject.key];
                              return (
                                <td
                                  key={s.subject.key}
                                  className={`py-2 px-2.5 font-mono tabular-nums border-l border-white/60 ${getHeatBgClass(val)}`}
                                  dir="ltr"
                                >
                                  {val !== null ? val.toFixed(2) : '—'}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* Sub-Tab 3: Student Lists & Rankings */}
      {activeSubTab === 'students' && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
          <div className="p-5 border-b border-teal-100 space-y-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="بحث باسم التلميذ، اللقب، رقم التعريف..."
                  className="w-full pr-9 pl-9 py-2 border field-aqua"
                />
                <VoiceSearchButton
                  onTranscript={(txt) => {
                    setSearch(txt);
                    setPage(1);
                  }}
                />
              </div>

              <select
                value={focusedSubject}
                onChange={(e) => {
                  setFocusedSubject(e.target.value as 'average' | SubjectKey);
                  setPage(1);
                }}
                className="px-3 py-2 border field-aqua font-semibold text-teal-950"
                aria-label="الترتيب حسب المعدل أو المادة"
              >
                <option value="average">المعيار: {GRADE_COLUMN_LABELS[metric]}</option>
                {MIDDLE_SCHOOL_SUBJECTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    المادة: {s.label} ({TERM_KEY_LABELS[activeSubjectTerm]})
                  </option>
                ))}
              </select>

              <select
                value={studentSort}
                onChange={(e) => {
                  setStudentSort(e.target.value as StudentSortKey);
                  setPage(1);
                }}
                className="px-3 py-2 border field-aqua"
                aria-label="ترتيب القائمة"
              >
                <option value="score_desc">الأعلى نقطةً أولاً</option>
                <option value="score_asc">الأدنى نقطةً أولاً</option>
                <option value="name_asc">ترتيب أبجدي (أ - ي)</option>
                <option value="absence_desc">الأكثر غياباً أولاً</option>
              </select>

              <span className="text-teal-900 font-semibold mr-auto tabular-nums">
                المعروض: {enrichedStudents.length} تلميذ
              </span>
            </div>

            {/* Interactive Classification Filter Buttons */}
            <div className="flex flex-wrap items-center gap-1.5">
              {BRACKET_OPTIONS.map((opt) => {
                const active = bracketFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setBracketFilter(opt.id);
                      setPage(1);
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-teal-50/50 border-teal-200/80 text-teal-900 hover:bg-teal-100/70'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {enrichedStudents.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              لا يوجد تلاميذ مطابقون للتصفية الحالية.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse whitespace-nowrap text-xs">
                  <thead>
                    <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 font-bold text-teal-950">
                      <th className="py-3 px-3">الرتبة</th>
                      <th className="py-3 px-4">التلميذ والقسم</th>
                      <th className="py-3 px-3">
                        {focusedSubjectObj
                          ? focusedSubjectObj.shortLabel
                          : GRADE_COLUMN_LABELS[metric]}
                      </th>
                      <th className="py-3 px-3">المعدل المحسوب للمواد</th>
                      <th className="py-3 px-3">مواد مسجلة</th>
                      <th className="py-3 px-3">الغيابات</th>
                      <th className="py-3 px-3">التقدير والقرار المقترح</th>
                      <th className="py-3 px-3">نقاط المواد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {paginatedStudents.map((r) => (
                      <tr
                        key={r.student.id}
                        className={`hover:bg-teal-50/50 transition-colors ${r.appreciation.rowTint}`}
                      >
                        <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-600">
                          {r.rank > 0 ? r.rank : '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-3">
                            <StudentAvatar
                              name={r.student.fullName}
                              photoUrl={r.student.photoUrl}
                              gender={r.student.gender}
                              size="sm"
                            />
                            <div>
                              <div className="font-bold text-slate-900">{r.student.fullName}</div>
                              <div className="text-[11px] text-slate-500">
                                <span className="font-semibold text-teal-800">
                                  {r.student.className}
                                </span>
                                <span className="mx-1.5" aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums" dir="ltr">
                                  {r.student.nationalId}
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-sm font-bold" dir="ltr">
                          <span className={r.appreciation.toneClass}>
                            {r.activeScore !== null ? r.activeScore.toFixed(2) : '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700" dir="ltr">
                          {r.weightedSubjAvg !== null ? r.weightedSubjAvg.toFixed(2) : '—'}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums text-slate-600">
                          {r.enteredSubjectsCount > 0 ? `${r.enteredSubjectsCount} مادة` : '—'}
                        </td>
                        <td className="py-2.5 px-3 tabular-nums">
                          <span
                            className={
                              r.student.absenceCount >= 5
                                ? 'text-rose-700 font-bold'
                                : r.student.absenceCount > 0
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-slate-500'
                            }
                          >
                            {r.student.absenceCount}
                          </span>
                        </td>
                        <td className={`py-2.5 px-3 ${r.appreciation.toneClass}`}>
                          {r.appreciation.label}
                        </td>
                        <td className="py-2.5 px-3">
                          <button
                            type="button"
                            onClick={() => openStudentEditor(r.student)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-950 hover:underline whitespace-nowrap"
                          >
                            <PenLine className="w-3.5 h-3.5" />
                            <span>{r.enteredSubjectsCount > 0 ? 'تعديل النقاط' : 'إدخال النقاط'}</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="p-4 border-t border-teal-100 flex items-center justify-between text-xs">
                  <span className="text-slate-600 tabular-nums">
                    صفحة {safePage} من {totalPages}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-900 font-medium hover:bg-teal-50 disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                      <span>السابق</span>
                    </button>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-900 font-medium hover:bg-teal-50 disabled:opacity-40"
                    >
                      <span>التالي</span>
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Sub-Tab 4: Term Comparison */}
      {activeSubTab === 'comparison' && (
        <section className="card-sculpted bg-white/95 border border-teal-200/80 overflow-hidden">
          <div className="p-5 border-b border-teal-100 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  مقارنة تطور النتائج بين الفصول الدراسية
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  متابعة التلاميذ المتحسّنين والمتراجعين بين فصلين للتدخل البيداغوجي المبكر (عتبة التغير ±0.50 نقطة)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={cmpFrom}
                  onChange={(e) => setCmpFrom(e.target.value as TermKey)}
                  className="px-3 py-1.5 border field-aqua font-semibold"
                >
                  <option value="term1">من: {TERM_KEY_LABELS.term1}</option>
                  <option value="term2">من: {TERM_KEY_LABELS.term2}</option>
                </select>
                <select
                  value={cmpTo}
                  onChange={(e) => setCmpTo(e.target.value as TermKey)}
                  className="px-3 py-1.5 border field-aqua font-semibold"
                >
                  <option value="term2">إلى: {TERM_KEY_LABELS.term2}</option>
                  <option value="term3">إلى: {TERM_KEY_LABELS.term3}</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-teal-100 text-xs">
              <div className="p-3 rounded-xl bg-teal-50/70">
                <div className="text-slate-600 mb-1">متوسط النطاق ({TERM_KEY_LABELS[cmpFrom]} ← {TERM_KEY_LABELS[cmpTo]})</div>
                <div className="font-mono text-base font-bold tabular-nums text-slate-900" dir="ltr">
                  {comparisonData.fromStats.average?.toFixed(2) ?? '—'} → {comparisonData.toStats.average?.toFixed(2) ?? '—'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70">
                <div className="text-emerald-800 mb-1">تحسّن (+0.50 فأكثر)</div>
                <div className="font-mono text-base font-bold tabular-nums text-emerald-800">
                  {comparisonData.improved} تلميذ
                </div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50/70">
                <div className="text-rose-800 mb-1">تراجع (-0.50 فأكثر)</div>
                <div className="font-mono text-base font-bold tabular-nums text-rose-800">
                  {comparisonData.declined} تلميذ
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'improved', label: `متحسّنون (${comparisonData.improved})` },
                  { id: 'declined', label: `متراجعون (${comparisonData.declined})` },
                  { id: 'stable', label: `مستقرّون (${comparisonData.stable})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setCmpFilter(item.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    cmpFilter === item.id
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-teal-50/50 border-teal-200 text-teal-900 hover:bg-teal-100/70'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {comparisonData.rows.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              لا توجد بيانات كافية للمقارنة بين {TERM_KEY_LABELS[cmpFrom]} و{TERM_KEY_LABELS[cmpTo]} بعد.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right border-collapse whitespace-nowrap text-xs">
                <thead>
                  <tr className="bg-teal-50/80 border-b border-teal-200 font-bold text-teal-950">
                    <th className="py-3 px-4">التلميذ والقسم</th>
                    <th className="py-3 px-3">{TERM_KEY_LABELS[cmpFrom]}</th>
                    <th className="py-3 px-3">{TERM_KEY_LABELS[cmpTo]}</th>
                    <th className="py-3 px-3">الفارق</th>
                    <th className="py-3 px-3">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {comparisonData.rows.slice(0, 120).map((r) => (
                    <tr key={r.student.id} className="hover:bg-teal-50/40">
                      <td className="py-2.5 px-4">
                        <span className="font-bold text-slate-900">{r.student.fullName}</span>
                        <span className="text-slate-500 mr-2">({r.student.className})</span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums" dir="ltr">
                        {r.fromVal?.toFixed(2) ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums font-bold" dir="ltr">
                        {r.toVal?.toFixed(2) ?? '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums font-bold" dir="ltr">
                        {r.delta !== null ? (
                          <span
                            className={
                              r.delta >= 0.5
                                ? 'text-emerald-700'
                                : r.delta <= -0.5
                                  ? 'text-rose-700'
                                  : 'text-slate-500'
                            }
                          >
                            {r.delta > 0 ? `+${r.delta.toFixed(2)}` : r.delta.toFixed(2)}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {r.status === 'improved' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <ArrowUpRight className="w-3.5 h-3.5" />
                            <span>تحسّن ملحوظ</span>
                          </span>
                        )}
                        {r.status === 'declined' && (
                          <span className="inline-flex items-center gap-1 text-rose-700 font-semibold">
                            <ArrowDownRight className="w-3.5 h-3.5" />
                            <span>تراجع يستوجب المتابعة</span>
                          </span>
                        )}
                        {r.status === 'stable' && (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <Minus className="w-3.5 h-3.5" />
                            <span>مستوى مستقر</span>
                          </span>
                        )}
                        {r.status === 'incomplete' && (
                          <span className="text-slate-400">بيانات غير مكتملة</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Student Subject Scores Editor Modal */}
      {editingStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-teal-950/40 backdrop-blur-[1px]">
          <div className="bg-white card-sculpted border border-teal-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="p-5 border-b border-teal-100 bg-gradient-to-l from-teal-50/80 to-cyan-50/50 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  بطاقة نقاط المواد — {editingStudent.fullName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {editingStudent.className} · {LEVEL_LABELS[editingStudent.level]} · {TERM_KEY_LABELS[activeSubjectTerm]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                aria-label="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {MIDDLE_SCHOOL_SUBJECTS.map((subj) => (
                <div key={subj.key} className="flex items-center justify-between gap-2">
                  <label className="font-medium text-slate-800 truncate">
                    {subj.label}{' '}
                    <span className="text-[11px] text-slate-400">
                      (م{subj.coefficients[editingStudent.level]})
                    </span>
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={6}
                    dir="ltr"
                    value={editorScores[subj.key] ?? ''}
                    onChange={(e) =>
                      setEditorScores((prev) => ({
                        ...prev,
                        [subj.key]: e.target.value,
                      }))
                    }
                    placeholder="—"
                    className="w-20 px-2.5 py-1.5 border field-aqua font-mono text-center tabular-nums"
                  />
                </div>
              ))}
            </div>

            <div className="p-4 border-t border-teal-100 bg-teal-50/40 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="font-semibold text-teal-950 tabular-nums">
                المعدل المحسوب بالمعاملات:{' '}
                <span className="font-mono text-sm" dir="ltr">
                  {(() => {
                    const avg = computeWeightedSubjectAverage(editorScores, editingStudent.level);
                    return avg !== null ? `${avg.toFixed(2)} / 20` : '—';
                  })()}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {isAdmin && recordsByStudentTerm.has(`${editingStudent.id}__${activeSubjectTerm}`) && (
                  <button
                    type="button"
                    disabled={savingEditor}
                    onClick={() => void handleDeleteStudentScores()}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 font-semibold hover:bg-rose-100 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  disabled={savingEditor}
                  onClick={() => void handleSaveStudentScores()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingEditor ? 'جاري الحفظ...' : 'حفظ النقاط'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
