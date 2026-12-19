import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HelpCircle,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  LEVEL_TO_YEAR_LABEL,
  MIDDLE_SCHOOL_SUBJECTS,
  TERM_KEY_LABELS,
  type AbsenceSession,
  type AbsenceType,
  type MiddleLevel,
  type StudentGender,
  type SubjectGradeRecord,
  type SubjectKey,
  type TermKey,
} from '../types/school';

const SESSION_LABELS: Record<AbsenceSession, string> = {
  morning: 'الفترة الصباحية',
  afternoon: 'الفترة المسائية',
  full_day: 'يوم كامل',
};
import {
  SECTION_EXCEL_META,
  downloadSectionExcelTemplate,
  exportSectionToExcel,
  importExcelIntoSection,
  type AppSectionId,
  type SectionExcelContext,
} from '../lib/universalExcelService';
import {
  getSpeechRecognitionCtor,
  isVoiceSupported,
  speakArabicFeedback,
  type ParsedVoiceIntent,
  type VoiceLang,
} from '../lib/voiceAssistant';
import { useVoice } from '../contexts/VoiceContext';
import {
  batchUpdateStudentGrades,
  createStudent,
  generateBarcodeCode,
  recordAbsence,
  recordPresentCheckin,
} from '../lib/schoolService';
import { getLocalDateKey } from '../lib/activityLogService';
import { saveStudentSubjectGrades } from '../lib/resultsAnalysisService';

interface VoiceAndExcelDockProps {
  ctx: SectionExcelContext;
  isViewingArchive: boolean;
  onNavigate: (target: AppSectionId | 'secret_audit') => void;
  onTrackAction: (
    action:
      | 'student_action'
      | 'attendance_scan'
      | 'absence_action'
      | 'grades_save'
      | 'grades_import'
      | 'awlyaa_action'
      | 'print_export',
    section: string,
    details: string,
  ) => void;
}

export function VoiceAndExcelDock({
  ctx,
  isViewingArchive,
  onNavigate,
  onTrackAction,
}: VoiceAndExcelDockProps) {
  const meta = SECTION_EXCEL_META[ctx.section];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null);

  const {
    voiceLang,
    setVoiceLang,
    speechReply,
    setSpeechReply,
    isResolvingAI,
    runSmartVoiceCommand,
  } = useVoice();
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [typedCommand, setTypedCommand] = useState('');
  const [showTextBar, setShowTextBar] = useState(false);
  const [showMicHelp, setShowMicHelp] = useState(false);
  const [micChecking, setMicChecking] = useState(false);
  const [micStateMsg, setMicStateMsg] = useState<string | null>(null);

  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pendingIntent, setPendingIntent] = useState<ParsedVoiceIntent | null>(null);

  // Editable draft fields inside the confirmation modal
  const [draftLast, setDraftLast] = useState('');
  const [draftFirst, setDraftFirst] = useState('');
  const [draftLevel, setDraftLevel] = useState<MiddleLevel>('1AM');
  const [draftSection, setDraftSection] = useState('1');
  const [draftGender, setDraftGender] = useState<StudentGender>('ذكر');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftScore, setDraftScore] = useState('');
  const [draftTerm, setDraftTerm] = useState<TermKey>('term1');
  const [draftSubject, setDraftSubject] = useState<SubjectKey | 'average'>('average');
  const [draftSession, setDraftSession] = useState<AbsenceSession>('morning');
  const [draftReason, setDraftReason] = useState('مسجل بالصوت (Vocale)');
  const [savingIntent, setSavingIntent] = useState(false);

  const notify = (kind: 'ok' | 'err', text: string, speak?: boolean) => {
    setStatusMsg({ kind, text });
    if (speak && speechReply) {
      speakArabicFeedback(text, voiceLang);
    }
  };

  const handleRequestMicPermission = async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicStateMsg('هذا المتصفح لا يدعم طلب إذن الميكروفون مباشرة. استخدم زر "أمر كتابي" مؤقتًا.');
      setShowTextBar(true);
      return;
    }
    setMicChecking(true);
    setMicStateMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      setMicStateMsg('تم تفعيل إذن الميكروفون بنجاح! يمكنك الآن الضغط على "تحدث (Vocale)" والتكلم مباشرة.');
    } catch {
      setMicStateMsg(
        'الميكروفون ما زال مرفوضًا من الجهاز أو المتصفح. اتبع الخطوات الثلاث أدناه لتفعيله، أو استعمل "أمر كتابي".',
      );
      setShowTextBar(true);
    } finally {
      setMicChecking(false);
    }
  };

  const handleExport = () => {
    try {
      const res = exportSectionToExcel(ctx);
      onTrackAction('print_export', meta.title, `تصدير ملف Excel (${res.fileName}) بعدد ${res.rowCount} سجل.`);
      notify('ok', `تم تصدير (${res.rowCount}) سجل إلى ملف Excel: ${res.fileName}`, true);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'تعذر تصدير ملف Excel.');
    }
  };

  const handleDownloadTemplate = () => {
    try {
      const fileName = downloadSectionExcelTemplate(ctx.section);
      notify('ok', `تم تحميل نموذج Excel الجاهز: ${fileName}`);
    } catch {
      notify('err', 'تعذر تحميل النموذج.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isViewingArchive) {
      notify('err', 'لا يمكن استيراد بيانات جديدة أثناء عرض أرشيف سنة سابقة. عد للسنة الحالية أولاً.');
      return;
    }

    setStatusMsg(null);
    setBusyMsg('جاري قراءة ملف Excel...');
    try {
      const res = await importExcelIntoSection(file, ctx, setBusyMsg);
      const act =
        ctx.section === 'students'
          ? 'student_action'
          : ctx.section === 'awlyaa'
          ? 'awlyaa_action'
          : ctx.section === 'grades' || ctx.section === 'analysis'
          ? 'grades_import'
          : 'attendance_scan';
      onTrackAction(act, meta.title, `${res.summary} (ملف: ${file.name})`);
      notify(
        'ok',
        `${res.summary}${res.skippedCount > 0 ? ` · تم تخطي ${res.skippedCount} صف غير مطابق.` : ''}`,
        true,
      );
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'تعذر استيراد ملف Excel.');
    } finally {
      setBusyMsg(null);
    }
  };

  const processTranscript = (text: string) => {
    void runSmartVoiceCommand(text, {
      onExcelExport: () => handleExport(),
      onExcelImport: () => {
        if (meta.supportsImport && fileInputRef.current) {
          fileInputRef.current.click();
          notify('ok', `تم فتح اختيار ملف Excel لقسم ${meta.title}`, true);
        } else {
          notify('err', 'هذا القسم يدعم التصدير فقط إلى Excel.');
        }
      },
      onPendingWriteIntent: (intent) => {
        if (intent.kind === 'add_student') {
          setDraftLast(intent.lastName);
          setDraftFirst(intent.firstName);
          setDraftLevel(intent.level);
          setDraftSection(intent.sectionNumber);
          setDraftGender(intent.gender);
          setDraftPhone(intent.parentPhone);
          setPendingIntent(intent);
        } else if (intent.kind === 'record_grade') {
          setDraftScore(intent.score);
          setDraftTerm(intent.term);
          setDraftSubject(intent.subjectKey || 'average');
          setPendingIntent(intent);
        } else if (intent.kind === 'record_attendance') {
          setDraftSession(intent.session);
          setDraftReason(intent.reason);
          setPendingIntent(intent);
        }
      },
    });
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setListening(false);
    setInterimText('');
  };

  const toggleVoice = () => {
    if (listening) {
      stopListening();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setShowTextBar(true);
      notify(
        'err',
        'المتصفح الحالي لا يدعم الالتقاط الصوتي المباشر، يمكنك كتابة الأمر السريع في الخانة المجاورة.',
      );
      return;
    }

    setStatusMsg(null);
    const recognition = new Ctor();
    recognition.lang = voiceLang;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    let finalCaptured = '';

    recognition.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const txt = res[0]?.transcript || '';
        if (res.isFinal) {
          finalCaptured += ` ${txt}`;
        } else {
          interim += txt;
        }
      }
      setInterimText((finalCaptured + ' ' + interim).trim());
    };

    recognition.onerror = (ev) => {
      setListening(false);
      recognitionRef.current = null;
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        setShowMicHelp(true);
        setShowTextBar(true);
        notify(
          'err',
          'الجهاز أو المتصفح لم يسمح بعد باستخدام الميكروفون. راجع شرح التفعيل البسيط أدناه، أو استعمل "أمر كتابي" مباشرة.',
        );
      } else if (ev.error !== 'aborted') {
        notify('err', 'تعذر التقاط الصوت. حاول التحدث بوضوح أو أعد المحاولة.');
      }
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
      const toRun = finalCaptured.trim();
      setInterimText('');
      if (toRun) {
        processTranscript(toRun);
      }
    };

    try {
      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      notify('err', 'تعذر تشغيل الميكروفون حالياً.');
    }
  };

  const handleConfirmPendingIntent = async () => {
    if (!pendingIntent || savingIntent) return;
    if (isViewingArchive) {
      notify('err', 'لا يمكن الحفظ أثناء وضع عرض الأرشيف. عد للسنة الحالية أولاً.');
      return;
    }

    setSavingIntent(true);
    try {
      if (pendingIntent.kind === 'add_student') {
        const cleanLast = draftLast.trim();
        const cleanFirst = draftFirst.trim();
        if (!cleanLast || !cleanFirst) {
          throw new Error('يرجى إدخال اللقب والاسم.');
        }
        const classPrefix =
          draftLevel === '4AM' ? '4م' : draftLevel === '3AM' ? '3م' : draftLevel === '2AM' ? '2م' : '1م';
        const sec = draftSection.replace(/[^\d]/g, '') || '1';
        const barcode = generateBarcodeCode(draftLevel, ctx.students.length + 1);
        await createStudent(ctx.uid, {
          nationalId: barcode,
          lastName: cleanLast,
          firstName: cleanFirst,
          fullName: `${cleanLast} ${cleanFirst}`.trim(),
          gender: draftGender,
          birthDate: '',
          bornByJudgment: 'لا',
          birthCertType: 'أصلي',
          birthRegYear: '',
          birthCertNumber: '',
          birthPlace: '',
          yearLabel: LEVEL_TO_YEAR_LABEL[draftLevel],
          sectionNumber: sec,
          level: draftLevel,
          className: `${classPrefix}${sec}`,
          schoolingSystem: 'خارجي',
          enrollmentNumber: '',
          registrationDate: getLocalDateKey(),
          barcode,
          parentName: `ولي ${cleanLast} ${cleanFirst}`,
          parentPhone: draftPhone.trim(),
          notes: 'مسجل بالأمر الصوتي (Vocale)',
        });
        onTrackAction(
          'student_action',
          'إضافة تلميذ بالصوت',
          `تسجيل ${cleanLast} ${cleanFirst} في القسم ${classPrefix}${sec}.`,
        );
        notify('ok', `تم حجز التلميذ ${cleanLast} ${cleanFirst} (${classPrefix}${sec}) بنجاح.`, true);
      } else if (pendingIntent.kind === 'record_grade') {
        const num = Number(draftScore);
        if (!Number.isFinite(num) || num < 0 || num > 20) {
          throw new Error('يرجى إدخال نقطة صالحة بين 0 و 20.');
        }
        const scoreStr = num.toFixed(2).replace(/\.00$/, '');
        const stu = pendingIntent.student;

        if (draftSubject === 'average') {
          const patch =
            draftTerm === 'term1'
              ? { student: stu, patch: { term1Average: scoreStr } }
              : draftTerm === 'term2'
              ? { student: stu, patch: { term2Average: scoreStr } }
              : { student: stu, patch: { term3Average: scoreStr } };
          await batchUpdateStudentGrades(ctx.uid, [patch]);
          onTrackAction(
            'grades_save',
            'حجز معدل بالصوت',
            `تسجيل معدل ${TERM_KEY_LABELS[draftTerm]} (${scoreStr}) للتلميذ ${stu.fullName}.`,
          );
          notify('ok', `تم حفظ معدل ${stu.fullName} (${scoreStr}/20 — ${TERM_KEY_LABELS[draftTerm]}).`, true);
        } else {
          const existing = ctx.subjectGrades.find(
            (r: SubjectGradeRecord) => r.studentId === stu.id && r.term === draftTerm,
          );
          await saveStudentSubjectGrades(
            ctx.uid,
            stu,
            draftTerm,
            { ...(existing?.scores || {}), [draftSubject]: scoreStr },
            existing,
          );
          const subLabel =
            MIDDLE_SCHOOL_SUBJECTS.find((s) => s.key === draftSubject)?.label || draftSubject;
          onTrackAction(
            'grades_save',
            'حجز نقطة مادة بالصوت',
            `تسجيل ${scoreStr} في ${subLabel} (${TERM_KEY_LABELS[draftTerm]}) للتلميذ ${stu.fullName}.`,
          );
          notify('ok', `تم حفظ نقطة ${subLabel} (${scoreStr}/20) للتلميذ ${stu.fullName}.`, true);
        }
      } else if (pendingIntent.kind === 'record_attendance') {
        const today = getLocalDateKey();
        const stu = pendingIntent.student;
        if (pendingIntent.attendanceKind === 'present') {
          await recordPresentCheckin(ctx.uid, stu, {
            date: today,
            session: draftSession,
            method: 'manual',
          });
          onTrackAction('attendance_scan', 'تسجيل حضور بالصوت', `حضور ${stu.fullName} (${SESSION_LABELS[draftSession]}).`);
          notify('ok', `تم تسجيل حضور التلميذ ${stu.fullName} بنجاح.`, true);
        } else {
          await recordAbsence(ctx.uid, stu, {
            date: today,
            session: draftSession,
            type: pendingIntent.attendanceKind as AbsenceType,
            status: 'unjustified',
            reason: draftReason.trim() || 'مسجل بالصوت (Vocale)',
          });
          onTrackAction(
            'absence_action',
            'تسجيل غياب/تأخر بالصوت',
            `${pendingIntent.attendanceKind === 'absence' ? 'غياب' : 'تأخر'} ${stu.fullName} (${SESSION_LABELS[draftSession]}).`,
          );
          notify(
            'ok',
            `تم تسجيل ${pendingIntent.attendanceKind === 'absence' ? 'غياب' : 'تأخر'} التلميذ ${stu.fullName} بنجاح.`,
            true,
          );
        }
      }
      setPendingIntent(null);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'تعذر حفظ العملية.');
    } finally {
      setSavingIntent(false);
    }
  };

  return (
    <div className="mb-5 space-y-2.5">
      {/* Compact Sculpted Voice + Excel Universal Bar */}
      <div className="card-sculpted bg-gradient-to-l from-teal-900/[0.04] via-white to-cyan-50/80 border border-teal-200/90 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        {/* Voice Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleVoice}
            disabled={isResolvingAI}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl rounded-tr-2xl text-xs font-bold transition-colors disabled:opacity-70 ${
              listening
                ? 'bg-rose-600 text-white animate-pulse'
                : 'bg-gradient-to-l from-teal-700 to-emerald-600 text-white hover:from-teal-800 hover:to-emerald-700'
            }`}
          >
            {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            <span>
              {listening
                ? 'جاري الاستماع... اضغط للإيقاف'
                : isResolvingAI
                ? 'جاري التحليل بالذكاء...'
                : 'تحدث (Vocale AI)'}
            </span>
          </button>

          <select
            value={voiceLang}
            onChange={(e) => setVoiceLang(e.target.value as VoiceLang)}
            className="px-2 py-1.5 border field-aqua text-[11px] font-semibold"
            aria-label="لغة التحدث"
          >
            <option value="ar-DZ">العربية (الجزائر)</option>
            <option value="ar-SA">العربية (الفصحى)</option>
            <option value="fr-FR">Français</option>
            <option value="en-US">English (US)</option>
          </select>

          <button
            type="button"
            onClick={() => setSpeechReply((v) => !v)}
            className={`p-1.5 rounded-lg border text-xs ${
              speechReply
                ? 'border-teal-300 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-400'
            }`}
            title={speechReply ? 'الرد الصوتي مفعّل' : 'الرد الصوتي مكتوم'}
            aria-label="تفعيل أو كتم الرد الصوتي"
          >
            {speechReply ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowTextBar((v) => !v)}
            className="px-2.5 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-900 text-[11px] font-semibold hover:bg-teal-50"
          >
            {isVoiceSupported() ? 'أمر كتابي' : 'أمر سريع'}
          </button>

          <button
            type="button"
            onClick={() => setShowMicHelp((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-950 text-[11px] font-semibold hover:bg-amber-100"
            title="شرح إذن الميكروفون وأمثلة الأوامر"
          >
            <HelpCircle className="w-3.5 h-3.5 text-amber-700" />
            <span>مساعدة الصوت</span>
          </button>
        </div>

        {/* Context-Aware Excel Import/Export Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {meta.supportsImport && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.xlsm,.csv,.tsv"
                onChange={(e) => void handleImportFile(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(busyMsg) || isViewingArchive}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-950 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-50"
                title={meta.importHint}
              >
                <Upload className="w-3.5 h-3.5 text-emerald-700" />
                <span>جلب Excel</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50"
                title="تحميل نموذج Excel جاهز لهذا القسم"
              >
                <Download className="w-3 h-3 text-slate-500" />
                <span>نموذج</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-cyan-300 bg-cyan-50 text-cyan-950 text-xs font-semibold hover:bg-cyan-100"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-cyan-700" />
            <span>{meta.exportLabel}</span>
          </button>
        </div>
      </div>

      {/* Live Interim Transcript */}
      {listening && (
        <div className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-center gap-2">
          <Mic className="w-3.5 h-3.5 text-rose-600 animate-pulse shrink-0" />
          <span className="truncate">
            {interimText ||
              'تحدث الآن... مثال: "أذهب إلى معدل مغيت محمد أيمن" أو "تحليل قسم 4م1" أو "نتائج الرياضيات" أو "صدر إكسل"'}
          </span>
        </div>
      )}

      {/* Simple Arabic Microphone Permission & Multilingual Guide */}
      {showMicHelp && (
        <div className="card-sculpted bg-amber-50/90 border border-amber-300 p-4 space-y-3 text-xs text-amber-950">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-bold text-sm text-amber-950">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>لماذا يطلب الجهاز &quot;السماح بالميكروفون&quot;؟ وكيف تفعّله؟</span>
            </div>
            <button
              type="button"
              onClick={() => setShowMicHelp(false)}
              className="p-1 rounded-lg text-amber-800 hover:bg-amber-100"
              aria-label="إغلاق الشرح"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="leading-relaxed">
            لكي يسمع التطبيق صوتك فقط عند الضغط على زر <strong>تحدث (Vocale)</strong>، يطلب منك الهاتف أو الكمبيوتر موافقة أمان بسيطة لمرة واحدة. <strong>التطبيق لا يسجل أي صوت في الخلفية أبدًا.</strong>
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <div className="p-3 rounded-xl bg-white/90 border border-amber-200 space-y-1">
              <div className="font-bold text-teal-900">على الكمبيوتر (Chrome / Edge):</div>
              <div>1. اضغط على أيقونة القفل أو الإعدادات بجانب رابط الموقع في الأعلى.</div>
              <div>2. اختر <strong>الميكروفون (Microphone)</strong> ← <strong>سماح (Allow)</strong>.</div>
              <div>3. أعد تحديث الصفحة واضغط <strong>تحدث (Vocale)</strong>.</div>
            </div>
            <div className="p-3 rounded-xl bg-white/90 border border-amber-200 space-y-1">
              <div className="font-bold text-teal-900">على الهاتف (Android / APK):</div>
              <div>1. افتح <strong>الإعدادات</strong> ← <strong>التطبيقات</strong> ← التطبيق أو المتصفح.</div>
              <div>2. ادخل إلى <strong>الأذونات (Permissions)</strong> ← <strong>الميكروفون</strong>.</div>
              <div>3. اختر <strong>السماح أثناء استخدام التطبيق فقط</strong>.</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={micChecking}
              onClick={() => void handleRequestMicPermission()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-semibold hover:bg-emerald-800 disabled:opacity-50"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{micChecking ? 'جاري الفحص...' : 'طلب / تجربة إذن الميكروفون الآن'}</span>
            </button>
            {micStateMsg && <span className="font-semibold text-teal-900">{micStateMsg}</span>}
          </div>
          <div className="pt-2 border-t border-amber-200/80 text-[11px] text-amber-900 space-y-1">
            <div className="font-bold">أمثلة أوامر صوتية أو كتابية (عربي · فرنسي · إنجليزي):</div>
            <div>• العربية: &laquo;افتح تحليل النتائج&raquo; · &laquo;معدل مغيت محمد أيمن 17 رياضيات&raquo; · &laquo;غياب عثمان عبد الرحيم&raquo; · &laquo;صدر إكسل&raquo;</div>
            <div dir="ltr" className="text-right">• Français: &laquo;analyse&raquo; · &laquo;export excel&raquo; · &laquo;absent ...&raquo;</div>
            <div dir="ltr" className="text-right">• English: &laquo;open analysis&raquo; · &laquo;export excel&raquo; · &laquo;add student Benouda Ahmed class 1AM2&raquo; · &laquo;grade ... 16.5 math term 1&raquo;</div>
          </div>
        </div>
      )}

      {/* Optional Quick Typed Command Bar */}
      {showTextBar && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!typedCommand.trim()) return;
            processTranscript(typedCommand);
            setTypedCommand('');
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={typedCommand}
            onChange={(e) => setTypedCommand(e.target.value)}
            placeholder='مثال: "أضف تلميذ بن عودة أحمد قسم 1م2" أو "معدل مغيت محمد أيمن 17 رياضيات" أو "صدر إكسل"'
            className="flex-1 px-3 py-2 border field-aqua text-xs"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-teal-700 text-white text-xs font-semibold hover:bg-teal-800"
          >
            <Send className="w-3.5 h-3.5" />
            <span>تنفيذ</span>
          </button>
        </form>
      )}

      {/* Busy / Result Banner */}
      {busyMsg && (
        <div className="px-3.5 py-2 rounded-xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-950 font-medium">
          {busyMsg}
        </div>
      )}
      {statusMsg && (
        <div
          className={`px-3.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            statusMsg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            {statusMsg.kind === 'ok' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />}
            <span>{statusMsg.text}</span>
          </span>
          <button type="button" onClick={() => setStatusMsg(null)} aria-label="إغلاق">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Editable Confirmation Modal for Spoken Data Entry */}
      {pendingIntent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-teal-950/45 backdrop-blur-[1px]">
          <div className="w-full max-w-md card-sculpted bg-white border border-teal-200 shadow-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                {pendingIntent.kind === 'add_student'
                  ? 'تأكيد تسجيل تلميذ جديد (بالصوت)'
                  : pendingIntent.kind === 'record_grade'
                  ? 'تأكيد حجز نقطة / معدل (بالصوت)'
                  : 'تأكيد تسجيل حضور / غياب (بالصوت)'}
              </h3>
              <button
                type="button"
                onClick={() => setPendingIntent(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-xl bg-teal-50 border border-teal-100 text-[11px] text-teal-900">
              النص الملتقط: &laquo;{pendingIntent.rawText}&raquo;
            </div>

            {pendingIntent.kind === 'add_student' && (
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">اللقب</label>
                  <input
                    value={draftLast}
                    onChange={(e) => setDraftLast(e.target.value)}
                    className="w-full px-3 py-2 border field-aqua"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">الاسم</label>
                  <input
                    value={draftFirst}
                    onChange={(e) => setDraftFirst(e.target.value)}
                    className="w-full px-3 py-2 border field-aqua"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">المستوى</label>
                  <select
                    value={draftLevel}
                    onChange={(e) => setDraftLevel(e.target.value as MiddleLevel)}
                    className="w-full px-3 py-2 border field-aqua"
                  >
                    <option value="1AM">أولى متوسط</option>
                    <option value="2AM">ثانية متوسط</option>
                    <option value="3AM">ثالثة متوسط</option>
                    <option value="4AM">رابعة متوسط</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">رقم القسم</label>
                  <input
                    value={draftSection}
                    onChange={(e) => setDraftSection(e.target.value)}
                    className="w-full px-3 py-2 border field-aqua font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">الجنس</label>
                  <select
                    value={draftGender}
                    onChange={(e) => setDraftGender(e.target.value as StudentGender)}
                    className="w-full px-3 py-2 border field-aqua"
                  >
                    <option value="ذكر">ذكر</option>
                    <option value="أنثى">أنثى</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">هاتف الولي</label>
                  <input
                    dir="ltr"
                    value={draftPhone}
                    onChange={(e) => setDraftPhone(e.target.value)}
                    placeholder="06..."
                    className="w-full px-3 py-2 border field-aqua font-mono"
                  />
                </div>
              </div>
            )}

            {pendingIntent.kind === 'record_grade' && (
              <div className="space-y-3 text-xs">
                <div className="font-bold text-slate-900">
                  التلميذ: {pendingIntent.student.fullName} ({pendingIntent.student.className})
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">النقطة / المعدل (0 - 20)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="20"
                      dir="ltr"
                      value={draftScore}
                      onChange={(e) => setDraftScore(e.target.value)}
                      className="w-full px-3 py-2 border field-aqua font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">الفصل</label>
                    <select
                      value={draftTerm}
                      onChange={(e) => setDraftTerm(e.target.value as TermKey)}
                      className="w-full px-3 py-2 border field-aqua"
                    >
                      <option value="term1">الفصل الأول</option>
                      <option value="term2">الفصل الثاني</option>
                      <option value="term3">الفصل الثالث</option>
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">الخانة المستهدفة</label>
                    <select
                      value={draftSubject}
                      onChange={(e) => setDraftSubject(e.target.value as SubjectKey | 'average')}
                      className="w-full px-3 py-2 border field-aqua"
                    >
                      <option value="average">المعدل الفصلي العام</option>
                      {MIDDLE_SCHOOL_SUBJECTS.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {pendingIntent.kind === 'record_attendance' && (
              <div className="space-y-3 text-xs">
                <div className="font-bold text-slate-900">
                  التلميذ: {pendingIntent.student.fullName} ({pendingIntent.student.className}) —{' '}
                  {pendingIntent.attendanceKind === 'present'
                    ? 'تسجيل حضور'
                    : pendingIntent.attendanceKind === 'absence'
                    ? 'تسجيل غياب'
                    : 'تسجيل تأخر'}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2">
                    <label className="block font-semibold text-slate-700 mb-1">الفترة</label>
                    <select
                      value={draftSession}
                      onChange={(e) => setDraftSession(e.target.value as AbsenceSession)}
                      className="w-full px-3 py-2 border field-aqua"
                    >
                      <option value="morning">الفترة الصباحية</option>
                      <option value="afternoon">الفترة المسائية</option>
                      <option value="full_day">يوم كامل</option>
                    </select>
                  </div>
                  {pendingIntent.attendanceKind !== 'present' && (
                    <div className="col-span-2">
                      <label className="block font-semibold text-slate-700 mb-1">السبب / الملاحظة</label>
                      <input
                        value={draftReason}
                        onChange={(e) => setDraftReason(e.target.value)}
                        className="w-full px-3 py-2 border field-aqua"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingIntent(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={savingIntent}
                onClick={() => void handleConfirmPendingIntent()}
                className="px-4 py-2 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-bold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50"
              >
                {savingIntent ? 'جاري الحجز...' : 'تأكيد وحجز الآن'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
