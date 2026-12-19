import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VoiceSearchButton } from './VoiceSearchButton';
import { useVoice } from '../contexts/VoiceContext';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  RefreshCw,
  ScanFace,
  Search,
  Sparkles,
  SwitchCamera,
  Trash2,
  Undo2,
  UserCheck,
  UserMinus,
  Users,
  VideoOff,
} from 'lucide-react';
import {
  CHECKIN_METHOD_LABELS,
  LEVEL_LABELS,
  SESSION_LABELS,
  STATUS_LABELS,
  type AbsenceRecord,
  type AbsenceSession,
  type AttendanceCheckin,
  type MiddleLevel,
  type Student,
} from '../types/school';
import {
  compressStudentPhotoFile,
  getTodayDateString,
  quickUpdateStudentMediaAndPhone,
  recordAbsence,
  recordBatchAbsences,
  recordPresentCheckin,
  removePresentCheckin,
} from '../lib/schoolService';
import {
  areFaceModelsLoaded,
  buildEnrolledFaceIndex,
  captureVideoFaceThumbnail,
  detectAllFaceFeatures,
  detectSingleFaceFeature,
  extractFaceDescriptorFromImageUrl,
  findBestMatchingStudent,
  loadFaceModels,
  serializeFaceDescriptor,
} from '../lib/faceRecognition';
import { StudentAvatar } from './StudentAvatar';
import {
  applyAlphaSort,
  TableSortSelect,
  type AlphaSortDirection,
} from './TableSortSelect';
import {
  applyTableColumnControls,
  ColumnTh,
  EMPTY_TABLE_COLUMN_STATE,
  TableActiveControlsBar,
  type TableColumnDef,
  type TableColumnState,
} from './ColumnFilterHeader';

interface FaceAttendanceViewProps {
  uid: string;
  students: Student[];
  checkins: AttendanceCheckin[];
  absences: AbsenceRecord[];
  initialStudentToEnroll?: Student | null;
  onClearInitialStudent?: () => void;
  onNotifyAbsence: (absence: AbsenceRecord) => void;
}

const PAGE_SIZE = 40;
const CHECKIN_COOLDOWN_MS = 4500;

export function FaceAttendanceView({
  uid,
  students,
  checkins,
  absences,
  initialStudentToEnroll,
  onClearInitialStudent,
  onNotifyAbsence,
}: FaceAttendanceViewProps) {
  const [subTab, setSubTab] = useState<'checkin' | 'enroll'>(
    initialStudentToEnroll ? 'enroll' : 'checkin',
  );
  const [date, setDate] = useState(getTodayDateString());
  const [session, setSession] = useState<AbsenceSession>('morning');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');

  // Shared model / feedback states
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsReady, setModelsReady] = useState(areFaceModelsLoaded());
  const [busy, setBusy] = useState(false);
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{ text: string; student?: Student } | null>(null);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);

  // Check-in camera state
  const [checkinCamActive, setCheckinCamActive] = useState(false);
  const [lastMatch, setLastMatch] = useState<{
    student: Student;
    confidencePct: number;
  } | null>(null);
  const checkinVideoRef = useRef<HTMLVideoElement | null>(null);
  const checkinCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const checkinStreamRef = useRef<MediaStream | null>(null);
  const cooldownMapRef = useRef<Map<string, number>>(new Map());
  const processingCheckinFrameRef = useRef(false);

  // Comparison table state
  const [scopeLevel, setScopeLevel] = useState<'all' | MiddleLevel>('all');
  const [scopeClass, setScopeClass] = useState<string>('all');
  const [compareTab, setCompareTab] = useState<'missing' | 'present'>('missing');
  const [compareSearch, setCompareSearch] = useState('');
  const [comparePage, setComparePage] = useState(1);
  const [compareSort, setCompareSort] = useState<AlphaSortDirection>('default');
  const [compareColState, setCompareColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );
  const [confirmAutoAbsent, setConfirmAutoAbsent] = useState(false);

  // Enrollment ("خانة تسجيل ملامح التلميذ") state
  const [selectedEnrollStudent, setSelectedEnrollStudent] = useState<Student | null>(
    initialStudentToEnroll || null,
  );
  const [enrollCamActive, setEnrollCamActive] = useState(false);
  const [enrollFaceDetected, setEnrollFaceDetected] = useState(false);
  const [alsoUpdatePhoto, setAlsoUpdatePhoto] = useState(true);
  const [quickPickQuery, setQuickPickQuery] = useState('');
  const enrollVideoRef = useRef<HTMLVideoElement | null>(null);
  const enrollCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const enrollStreamRef = useRef<MediaStream | null>(null);
  const enrollSectionRef = useRef<HTMLDivElement | null>(null);

  // Enrollment table filters
  const [enrollSearch, setEnrollSearch] = useState('');
  const { voiceSearchTarget, clearVoiceSearchTarget } = useVoice();

  useEffect(() => {
    if (!voiceSearchTarget || voiceSearchTarget.tab !== 'face') return;
    setCompareSearch(voiceSearchTarget.query);
    setEnrollSearch(voiceSearchTarget.query);
    clearVoiceSearchTarget(voiceSearchTarget.id);
  }, [voiceSearchTarget, clearVoiceSearchTarget]);
  const [enrollLevel, setEnrollLevel] = useState<'all' | MiddleLevel>('all');
  const [enrollClass, setEnrollClass] = useState<string>('all');
  const [enrollFilter, setEnrollFilter] = useState<'all' | 'enrolled' | 'unenrolled'>('all');
  const [enrollPage, setEnrollPage] = useState(1);
  const [enrollSort, setEnrollSort] = useState<AlphaSortDirection>('default');
  const [enrollColState, setEnrollColState] = useState<TableColumnState>(
    EMPTY_TABLE_COLUMN_STATE,
  );

  const enrolledIndex = useMemo(() => buildEnrolledFaceIndex(students), [students]);

  const studentsWithPhotoNoFace = useMemo(
    () => students.filter((s) => Boolean(s.photoUrl) && !s.faceDescriptor),
    [students],
  );

  // Sync incoming initialStudentToEnroll
  useEffect(() => {
    if (initialStudentToEnroll) {
      setSubTab('enroll');
      setSelectedEnrollStudent(initialStudentToEnroll);
      setAlsoUpdatePhoto(!initialStudentToEnroll.photoUrl);
      onClearInitialStudent?.();
    }
  }, [initialStudentToEnroll, onClearInitialStudent]);

  // Keep selectedEnrollStudent refreshed when Firestore updates
  useEffect(() => {
    if (!selectedEnrollStudent) return;
    const updated = students.find((s) => s.id === selectedEnrollStudent.id);
    if (updated && updated !== selectedEnrollStudent) {
      setSelectedEnrollStudent(updated);
    }
  }, [students, selectedEnrollStudent]);

  const stopStream = useCallback((streamRef: React.MutableRefObject<MediaStream | null>) => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const stopCheckinCamera = useCallback(() => {
    stopStream(checkinStreamRef);
    if (checkinVideoRef.current) {
      checkinVideoRef.current.srcObject = null;
    }
    setCheckinCamActive(false);
  }, [stopStream]);

  const stopEnrollCamera = useCallback(() => {
    stopStream(enrollStreamRef);
    if (enrollVideoRef.current) {
      enrollVideoRef.current.srcObject = null;
    }
    setEnrollCamActive(false);
    setEnrollFaceDetected(false);
  }, [stopStream]);

  useEffect(() => {
    return () => {
      stopCheckinCamera();
      stopEnrollCamera();
    };
  }, [stopCheckinCamera, stopEnrollCamera]);

  const ensureModelsReady = useCallback(async () => {
    if (areFaceModelsLoaded()) {
      setModelsReady(true);
      return;
    }
    setModelsLoading(true);
    try {
      await loadFaceModels();
      setModelsReady(true);
    } finally {
      setModelsLoading(false);
    }
  }, []);

  const startCameraInto = useCallback(
    async (
      videoEl: HTMLVideoElement | null,
      streamRef: React.MutableRefObject<MediaStream | null>,
      mode: 'user' | 'environment',
    ) => {
      await ensureModelsReady();
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('متصفحك لا يدعم الوصول إلى الكاميرا.');
      }
      stopStream(streamRef);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: mode },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play();
      }
    },
    [ensureModelsReady, stopStream],
  );

  // Check-in records for selected date & session
  const sessionCheckinsMap = useMemo(() => {
    const map = new Map<string, AttendanceCheckin>();
    for (const c of checkins) {
      if (c.date === date && c.session === session) {
        map.set(c.studentId, c);
      }
    }
    return map;
  }, [checkins, date, session]);

  const sessionAbsencesByStudent = useMemo(() => {
    const map = new Map<string, AbsenceRecord>();
    for (const a of absences) {
      if (a.date === date && a.session === session) {
        map.set(a.studentId, a);
      }
    }
    return map;
  }, [absences, date, session]);

  const recordFaceCheckin = useCallback(
    async (student: Student, confidencePct: number) => {
      const now = Date.now();
      const lastTs = cooldownMapRef.current.get(student.id) || 0;
      if (now - lastTs < CHECKIN_COOLDOWN_MS) return;
      cooldownMapRef.current.set(student.id, now);

      setLastMatch({ student, confidencePct });
      if (sessionCheckinsMap.has(student.id)) {
        setBannerMsg({
          text: `تم تسجيل حضور التلميذ(ة) ${student.fullName} (${student.className}) مسبقاً في هذه الفترة.`,
          student,
        });
        return;
      }

      try {
        const res = await recordPresentCheckin(uid, student, {
          date,
          session,
          method: 'face_recognition',
        });
        setBannerMsg({
          text: res.alreadyCheckedIn
            ? `التلميذ(ة) ${student.fullName} (${student.className}) مسجل مسبقاً.`
            : `تم تسجيل حضور ${student.fullName} (${student.className}) بالوجه (تطابق ${confidencePct}%).`,
          student,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ تسجيل الحضور.');
      }
    },
    [uid, date, session, sessionCheckinsMap],
  );

  // Live recognition loop for Check-in Camera
  useEffect(() => {
    if (!checkinCamActive || subTab !== 'checkin') return;
    let cancelled = false;

    const timer = window.setInterval(async () => {
      if (cancelled || processingCheckinFrameRef.current) return;
      const video = checkinVideoRef.current;
      const canvas = checkinCanvasRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      processingCheckinFrameRef.current = true;
      try {
        const detections = await detectAllFaceFeatures(video, 320);
        if (cancelled) return;

        if (canvas) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            for (const det of detections) {
              const match = findBestMatchingStudent(det.descriptor, enrolledIndex, 0.5);
              ctx.lineWidth = 3;
              ctx.strokeStyle = match ? '#059669' : '#d97706';
              ctx.strokeRect(det.box.x, det.box.y, det.box.width, det.box.height);

              const label = match
                ? `${match.student.fullName} (${match.confidencePct}%)`
                : 'وجه غير مسجل في القاعدة';
              ctx.font = 'bold 14px Cairo, sans-serif';
              const textWidth = ctx.measureText(label).width;
              const tagY = Math.max(24, det.box.y - 8);
              ctx.fillStyle = match ? '#059669' : '#d97706';
              ctx.fillRect(det.box.x, tagY - 20, textWidth + 16, 24);
              ctx.fillStyle = '#ffffff';
              ctx.fillText(label, det.box.x + 8, tagY - 3);

              if (match) {
                void recordFaceCheckin(match.student, match.confidencePct);
              }
            }
          }
        }
      } catch {
        // Ignore single frame errors
      } finally {
        processingCheckinFrameRef.current = false;
      }
    }, 550);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [checkinCamActive, subTab, enrolledIndex, recordFaceCheckin]);

  // Live face-guide loop for Enrollment Camera ("خانة تسجيل ملامح التلميذ")
  useEffect(() => {
    if (!enrollCamActive || subTab !== 'enroll') return;
    let cancelled = false;
    let busyFrame = false;

    const timer = window.setInterval(async () => {
      if (cancelled || busyFrame) return;
      const video = enrollVideoRef.current;
      const canvas = enrollCanvasRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      busyFrame = true;
      try {
        const det = await detectSingleFaceFeature(video, 320);
        if (cancelled) return;
        setEnrollFaceDetected(Boolean(det));
        if (canvas) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            if (det) {
              ctx.lineWidth = 3;
              ctx.strokeStyle = '#1e40af';
              ctx.strokeRect(det.box.x, det.box.y, det.box.width, det.box.height);
            }
          }
        }
      } catch {
        // Ignore transient frame failure
      } finally {
        busyFrame = false;
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enrollCamActive, subTab]);

  const handleToggleCheckinCamera = async () => {
    setErrorMsg(null);
    if (checkinCamActive) {
      stopCheckinCamera();
      return;
    }
    stopEnrollCamera();
    try {
      setCheckinCamActive(true);
      await startCameraInto(checkinVideoRef.current, checkinStreamRef, facingMode);
    } catch (err) {
      stopCheckinCamera();
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تشغيل الكاميرا للتعرف على الوجه.');
    }
  };

  const handleToggleEnrollCamera = async () => {
    setErrorMsg(null);
    if (enrollCamActive) {
      stopEnrollCamera();
      return;
    }
    stopCheckinCamera();
    try {
      setEnrollCamActive(true);
      await startCameraInto(enrollVideoRef.current, enrollStreamRef, facingMode);
    } catch (err) {
      stopEnrollCamera();
      setErrorMsg(err instanceof Error ? err.message : 'تعذر تشغيل كاميرا تسجيل الملامح.');
    }
  };

  const handleFlipCamera = async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    setErrorMsg(null);
    if (checkinCamActive) {
      try {
        await startCameraInto(checkinVideoRef.current, checkinStreamRef, nextMode);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر تبديل الكاميرا.');
      }
    } else if (enrollCamActive) {
      try {
        await startCameraInto(enrollVideoRef.current, enrollStreamRef, nextMode);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'تعذر تبديل الكاميرا.');
      }
    }
  };

  const handleCaptureAndSaveFace = async () => {
    if (!selectedEnrollStudent) {
      setErrorMsg('يرجى اختيار التلميذ أولاً من القائمة قبل التقاط الملامح.');
      return;
    }
    const video = enrollVideoRef.current;
    if (!video || !enrollCamActive || video.readyState < 2) {
      setErrorMsg('يرجى تشغيل كاميرا التسجيل أولاً وتوجيه وجه التلميذ نحوها.');
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const detected = await detectSingleFaceFeature(video, 320);
      if (!detected) {
        throw new Error('لم يتم رصد وجه واضح في الكاميرا؛ يرجى الاقتراب وتحسين الإضاءة ثم المحاولة مجدداً.');
      }

      const serialized = serializeFaceDescriptor(detected.descriptor);
      const photoPatch =
        alsoUpdatePhoto || !selectedEnrollStudent.photoUrl
          ? captureVideoFaceThumbnail(video, detected.box)
          : undefined;

      await quickUpdateStudentMediaAndPhone(uid, selectedEnrollStudent, {
        faceDescriptor: serialized,
        ...(photoPatch ? { photoUrl: photoPatch } : {}),
      });

      setBannerMsg({
        text: `تم تسجيل وحفظ ملامح وجه التلميذ(ة) ${selectedEnrollStudent.fullName} بنجاح.`,
        student: photoPatch
          ? { ...selectedEnrollStudent, photoUrl: photoPatch, faceDescriptor: serialized }
          : selectedEnrollStudent,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استخراج وحفظ ملامح الوجه.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollFromExistingPhoto = async (stu: Student) => {
    if (!stu.photoUrl) {
      setErrorMsg(`التلميذ(ة) ${stu.fullName} لا يملك صورة محفوظة بعد.`);
      return;
    }
    setRowBusyId(stu.id);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const detected = await extractFaceDescriptorFromImageUrl(stu.photoUrl);
      if (!detected) {
        throw new Error(`تعذر رصد ملامح وجه واضحة في صورة ${stu.fullName}؛ يُنصح بالتسجيل مباشرة بالكاميرا.`);
      }
      const serialized = serializeFaceDescriptor(detected.descriptor);
      await quickUpdateStudentMediaAndPhone(uid, stu, { faceDescriptor: serialized });
      setBannerMsg({
        text: `تم استخراج وحفظ ملامح وجه ${stu.fullName} من صورته الشخصية بنجاح.`,
        student: stu,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استخراج الملامح من الصورة.');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleEnrollFromUploadedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedEnrollStudent) return;
    setBusy(true);
    setErrorMsg(null);
    setBannerMsg(null);
    try {
      const compressedPhoto = await compressStudentPhotoFile(file);
      const rawUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الصورة.'));
        reader.readAsDataURL(file);
      });
      const detected = await extractFaceDescriptorFromImageUrl(rawUrl);
      if (!detected) {
        throw new Error('لم يتم التعرف على وجه واضح داخل الصورة المختارة.');
      }
      const serialized = serializeFaceDescriptor(detected.descriptor);
      await quickUpdateStudentMediaAndPhone(uid, selectedEnrollStudent, {
        faceDescriptor: serialized,
        ...(alsoUpdatePhoto || !selectedEnrollStudent.photoUrl
          ? { photoUrl: compressedPhoto }
          : {}),
      });
      setBannerMsg({
        text: `تم استخراج وحفظ ملامح وجه ${selectedEnrollStudent.fullName} من الصورة المرفوعة بنجاح.`,
        student: { ...selectedEnrollStudent, photoUrl: compressedPhoto },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر استخراج الملامح من الملف.');
    } finally {
      setBusy(false);
    }
  };

  const handleBatchExtractFromPhotos = async () => {
    if (studentsWithPhotoNoFace.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setBannerMsg(null);
    let succeeded = 0;
    let failed = 0;
    try {
      await ensureModelsReady();
      for (let i = 0; i < studentsWithPhotoNoFace.length; i += 1) {
        const stu = studentsWithPhotoNoFace[i];
        setBatchProgress(
          `جاري تحليل الصورة (${i + 1} من ${studentsWithPhotoNoFace.length}): ${stu.fullName}...`,
        );
        try {
          const det = await extractFaceDescriptorFromImageUrl(stu.photoUrl);
          if (det) {
            await quickUpdateStudentMediaAndPhone(uid, stu, {
              faceDescriptor: serializeFaceDescriptor(det.descriptor),
            });
            succeeded += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }
      setBatchProgress(null);
      setBannerMsg({
        text: `تم استخراج ملامح الوجه لـ (${succeeded}) تلميذ من صورهم المحفوظة${failed > 0 ? ` (تعذر رصد وجه واضح في ${failed} صورة)` : ''}.`,
      });
    } catch (err) {
      setBatchProgress(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر إتمام التحليل الجماعي للصور.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearFaceDescriptor = async (stu: Student) => {
    setRowBusyId(stu.id);
    setErrorMsg(null);
    try {
      await quickUpdateStudentMediaAndPhone(uid, stu, { faceDescriptor: '' });
      setBannerMsg({ text: `تم مسح بيانات ملامح الوجه لـ ${stu.fullName}.` });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر مسح ملامح الوجه.');
    } finally {
      setRowBusyId(null);
    }
  };

  const handleSelectStudentForCapture = async (stu: Student) => {
    setSubTab('enroll');
    setSelectedEnrollStudent(stu);
    setAlsoUpdatePhoto(!stu.photoUrl);
    setErrorMsg(null);
    enrollSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (!enrollCamActive) {
      stopCheckinCamera();
      try {
        setEnrollCamActive(true);
        await startCameraInto(enrollVideoRef.current, enrollStreamRef, facingMode);
      } catch (err) {
        stopEnrollCamera();
        setErrorMsg(err instanceof Error ? err.message : 'تعذر تشغيل الكاميرا.');
      }
    }
  };

  // Class options derived from active scope
  const classOptions = useMemo(() => {
    const levelChosen = subTab === 'checkin' ? scopeLevel : enrollLevel;
    const relevant =
      levelChosen === 'all' ? students : students.filter((s) => s.level === levelChosen);
    const order: Record<string, number> = { '1AM': 1, '2AM': 2, '3AM': 3, '4AM': 4 };
    const map = new Map<string, { className: string; level: string; sec: number }>();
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
      .sort((a, b) => (order[a.level] || 9) - (order[b.level] || 9) || a.sec - b.sec)
      .map((x) => x.className);
  }, [students, subTab, scopeLevel, enrollLevel]);

  // Target comparison scope
  const targetStudents = useMemo(() => {
    return students.filter((s) => {
      if (scopeLevel !== 'all' && s.level !== scopeLevel) return false;
      if (scopeClass !== 'all' && s.className !== scopeClass) return false;
      return true;
    });
  }, [students, scopeLevel, scopeClass]);

  const presentStudents = useMemo(
    () => targetStudents.filter((s) => sessionCheckinsMap.has(s.id)),
    [targetStudents, sessionCheckinsMap],
  );

  const missingStudents = useMemo(
    () => targetStudents.filter((s) => !sessionCheckinsMap.has(s.id)),
    [targetStudents, sessionCheckinsMap],
  );

  const pendingMissingNotAbsent = useMemo(
    () => missingStudents.filter((s) => !sessionAbsencesByStudent.has(s.id)),
    [missingStudents, sessionAbsencesByStudent],
  );

  const attendancePct =
    targetStudents.length > 0
      ? Math.round((presentStudents.length / targetStudents.length) * 100)
      : 0;

  const handleCommitMissingAbsent = async () => {
    if (pendingMissingNotAbsent.length === 0) return;
    setBusy(true);
    setErrorMsg(null);
    setConfirmAutoAbsent(false);
    setBatchProgress(`جاري تسجيل ${pendingMissingNotAbsent.length} تلميذ غائب...`);
    try {
      const count = await recordBatchAbsences(
        uid,
        pendingMissingNotAbsent,
        {
          date,
          session,
          type: 'absence',
          status: 'unjustified',
          reason: 'غياب مسجل آلياً بعد مقارنة الحضور بالوجه بالقائمة الكلية',
        },
        (done, total) => {
          setBatchProgress(`تم تسجيل ${done} من أصل ${total} تلميذ غائب...`);
        },
      );
      setBatchProgress(null);
      setBannerMsg({
        text: `تم تسجيل (${count}) تلميذ غير حاضر كغائبين في قائمة المتابعة.`,
      });
    } catch (err) {
      setBatchProgress(null);
      setErrorMsg(err instanceof Error ? err.message : 'تعذر اعتماد الغائبين.');
    } finally {
      setBusy(false);
    }
  };

  // Comparison list pagination
  const baseCompareList = useMemo(() => {
    const base = compareTab === 'present' ? presentStudents : missingStudents;
    const q = compareSearch.trim().toLowerCase();
    const list = !q
      ? base
      : base.filter(
          (s) =>
            s.fullName.toLowerCase().includes(q) ||
            s.className.toLowerCase().includes(q) ||
            s.nationalId.toLowerCase().includes(q) ||
            s.parentPhone.includes(q),
        );
    return applyAlphaSort(list, compareSort, (s) => s.fullName);
  }, [compareTab, presentStudents, missingStudents, compareSearch, compareSort]);

  const compareColumns = useMemo<TableColumnDef<Student>[]>(
    () => [
      {
        id: 'fullName',
        label: 'التلميذ',
        kind: 'text',
        getValue: (s) => s.fullName,
      },
      {
        id: 'className',
        label: 'القسم',
        kind: 'category',
        getValue: (s) => s.className,
      },
      {
        id: 'parentPhone',
        label: 'هاتف ولي الأمر',
        kind: 'color_status',
        getValue: (s) => s.parentPhone || '',
        getColorTone: (s) => (s.parentPhone ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجل)', amber: 'برتقالي (غير مسجل)' },
      },
      {
        id: 'faceStatus',
        label: 'حالة الملامح',
        kind: 'color_status',
        getValue: (s) => (s.faceDescriptor ? 'مسجلة' : 'غير مسجلة'),
        getColorTone: (s) => (s.faceDescriptor ? 'green' : 'blue'),
        colorLabels: { green: 'أخضر (مسجلة)', blue: 'أزرق (تحتاج تسجيل)' },
      },
      {
        id: 'todayStatus',
        label: 'الحالة اليوم',
        kind: 'color_status',
        getValue: (s) => {
          const checkinRec = sessionCheckinsMap.get(s.id);
          if (checkinRec) {
            return `حاضر (${
              checkinRec.method ? CHECKIN_METHOD_LABELS[checkinRec.method] : 'التعرف على الوجه'
            })`;
          }
          const absenceRec = sessionAbsencesByStudent.get(s.id);
          if (absenceRec) return `غائب مسجل (${STATUS_LABELS[absenceRec.status]})`;
          return 'غير مسجل حضوره';
        },
        getColorTone: (s) =>
          sessionCheckinsMap.has(s.id)
            ? 'green'
            : sessionAbsencesByStudent.has(s.id)
              ? 'red'
              : 'amber',
        colorLabels: {
          green: 'أخضر (حاضر)',
          red: 'أحمر (غائب مسجل)',
          amber: 'برتقالي (غير مسجل حضوره)',
        },
      },
    ],
    [sessionCheckinsMap, sessionAbsencesByStudent],
  );

  const filteredCompareList = useMemo(
    () => applyTableColumnControls(baseCompareList, compareColumns, compareColState),
    [baseCompareList, compareColumns, compareColState],
  );

  const totalComparePages = Math.max(1, Math.ceil(filteredCompareList.length / PAGE_SIZE));
  const safeComparePage = Math.min(comparePage, totalComparePages);
  const paginatedCompareList = useMemo(() => {
    const start = (safeComparePage - 1) * PAGE_SIZE;
    return filteredCompareList.slice(start, start + PAGE_SIZE);
  }, [filteredCompareList, safeComparePage]);

  // Quick picker suggestions inside enrollment box
  const quickPickSuggestions = useMemo(() => {
    const q = quickPickQuery.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter(
        (s) =>
          s.fullName.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [quickPickQuery, students]);

  // Enrollment table filtering & pagination
  const baseEnrollStudents = useMemo(() => {
    const q = enrollSearch.trim().toLowerCase();
    const list = students.filter((s) => {
      if (enrollLevel !== 'all' && s.level !== enrollLevel) return false;
      if (enrollClass !== 'all' && s.className !== enrollClass) return false;
      const hasFace = Boolean(s.faceDescriptor);
      if (enrollFilter === 'enrolled' && !hasFace) return false;
      if (enrollFilter === 'unenrolled' && hasFace) return false;
      if (q) {
        return (
          s.fullName.toLowerCase().includes(q) ||
          s.nationalId.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.enrollmentNumber.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return applyAlphaSort(list, enrollSort, (s) => s.fullName);
  }, [students, enrollLevel, enrollClass, enrollFilter, enrollSearch, enrollSort]);

  const enrollColumns = useMemo<TableColumnDef<Student>[]>(
    () => [
      {
        id: 'fullName',
        label: 'التلميذ',
        kind: 'text',
        getValue: (s) => s.fullName,
      },
      {
        id: 'className',
        label: 'القسم',
        kind: 'category',
        getValue: (s) => s.className,
      },
      {
        id: 'nationalId',
        label: 'رقم التعريف',
        kind: 'text',
        getValue: (s) => s.nationalId,
      },
      {
        id: 'faceStatus',
        label: 'حالة ملامح الوجه',
        kind: 'color_status',
        getValue: (s) => (s.faceDescriptor ? 'ملامح الوجه مسجلة' : 'غير مسجل'),
        getColorTone: (s) => (s.faceDescriptor ? 'green' : 'amber'),
        colorLabels: { green: 'أخضر (مسجلة)', amber: 'برتقالي (غير مسجل)' },
      },
    ],
    [],
  );

  const enrollFilteredStudents = useMemo(
    () => applyTableColumnControls(baseEnrollStudents, enrollColumns, enrollColState),
    [baseEnrollStudents, enrollColumns, enrollColState],
  );

  const totalEnrollPages = Math.max(1, Math.ceil(enrollFilteredStudents.length / PAGE_SIZE));
  const safeEnrollPage = Math.min(enrollPage, totalEnrollPages);
  const paginatedEnrollStudents = useMemo(() => {
    const start = (safeEnrollPage - 1) * PAGE_SIZE;
    return enrollFilteredStudents.slice(start, start + PAGE_SIZE);
  }, [enrollFilteredStudents, safeEnrollPage]);

  return (
    <div className="space-y-6">
      {/* Top Sub-Navigation & Session Controls */}
      <section className="bg-white/95 border border-teal-200/80 card-sculpted p-5 space-y-4 shadow-sm shadow-teal-900/5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 pb-4 border-b border-teal-100">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl w-fit">
            <button
              type="button"
              onClick={() => {
                stopEnrollCamera();
                setSubTab('checkin');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                subTab === 'checkin'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <ScanFace className={`w-4 h-4 ${subTab === 'checkin' ? 'text-white' : 'text-teal-700'}`} />
              <span>تسجيل الحضور بالوجه والمقارنة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCheckinCamera();
                setSubTab('enroll');
                setErrorMsg(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap min-h-[40px] ${
                subTab === 'enroll'
                  ? 'bg-teal-700 text-white shadow-sm'
                  : 'text-teal-900/75 hover:text-teal-950'
              }`}
            >
              <Users className={`w-4 h-4 ${subTab === 'enroll' ? 'text-white' : 'text-teal-700'}`} />
              <span className="tabular-nums">
                خانة تسجيل ملامح التلميذ ({enrolledIndex.length} / {students.length})
              </span>
            </button>
          </div>

          {subTab === 'checkin' && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-2">
                <span className="text-teal-800/80 font-medium">التاريخ:</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="px-2.5 py-2 border field-aqua text-teal-950 font-mono tabular-nums"
                />
              </label>

              <label className="flex items-center gap-2">
                <span className="text-teal-800/80 font-medium">الفترة:</span>
                <select
                  value={session}
                  onChange={(e) => setSession(e.target.value as AbsenceSession)}
                  className="px-2.5 py-2 border field-aqua text-teal-950"
                >
                  {Object.entries(SESSION_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>

        {/* Status Banners */}
        {modelsLoading && (
          <div className="p-3.5 rounded-2xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-900 font-medium flex items-center gap-2">
            <RefreshCw className="w-4 h-4 animate-spin shrink-0 text-teal-700" />
            <span>جاري تحميل نماذج الذكاء الاصطناعي للتعرف على ملامح الوجه...</span>
          </div>
        )}

        {bannerMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3 text-xs font-medium text-emerald-900">
            {bannerMsg.student ? (
              <StudentAvatar
                name={bannerMsg.student.fullName}
                photoUrl={bannerMsg.student.photoUrl}
                gender={bannerMsg.student.gender}
                size="sm"
              />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            )}
            <span>{bannerMsg.text}</span>
          </div>
        )}

        {batchProgress && (
          <div className="p-3 rounded-2xl bg-cyan-50 border border-cyan-200 text-xs text-cyan-900 font-medium">
            {batchProgress}
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        {subTab === 'checkin' ? (
          /* TAB 1: Live Face Recognition Check-In */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-teal-950">
                    كاميرا التعرف الآلي على الوجه
                  </h2>
                  <p className="text-xs text-teal-700/80 mt-0.5 tabular-nums">
                    ملامح مسجلة جاهزة للمطابقة: {enrolledIndex.length} من أصل {students.length} تلميذ
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleCheckinCamera()}
                    disabled={modelsLoading}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl text-xs font-semibold transition-all whitespace-nowrap min-h-[44px] shadow-sm ${
                      checkinCamActive
                        ? 'bg-red-700 text-white hover:bg-red-800'
                        : 'bg-gradient-to-l from-teal-700 to-emerald-600 text-white hover:from-teal-800 hover:to-emerald-700'
                    }`}
                  >
                    {checkinCamActive ? (
                      <>
                        <VideoOff className="w-4 h-4" />
                        <span>إيقاف الكاميرا</span>
                      </>
                    ) : (
                      <>
                        <Camera className="w-4 h-4" />
                        <span>تشغيل كاميرا الحضور بالوجه</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleFlipCamera()}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50 whitespace-nowrap min-h-[44px]"
                  >
                    <SwitchCamera className="w-4 h-4 text-teal-700" />
                    <span>{facingMode === 'user' ? 'كاميرا أمامية' : 'كاميرا خلفية'}</span>
                  </button>
                </div>
              </div>

              {enrolledIndex.length === 0 && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900">
                  <div>
                    <div className="font-bold">لم يتم تسجيل ملامح أي تلميذ بعد</div>
                    <p className="text-amber-800 mt-0.5">
                      انتقل أولاً إلى خانة تسجيل ملامح التلميذ لالتقاط ملامح التلاميذ أو استخراجها من صورهم.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      stopCheckinCamera();
                      setSubTab('enroll');
                    }}
                    className="px-3.5 py-2 rounded-xl bg-amber-800 text-white font-semibold hover:bg-amber-900 whitespace-nowrap"
                  >
                    فتح خانة تسجيل الملامح
                  </button>
                </div>
              )}

              {/* Live Camera Viewport + Face Detection Overlay */}
              <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[4/3] max-h-[420px] flex items-center justify-center border border-slate-200">
                <video
                  ref={checkinVideoRef}
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${checkinCamActive ? 'block' : 'hidden'}`}
                />
                <canvas
                  ref={checkinCanvasRef}
                  className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                    checkinCamActive ? 'block' : 'hidden'
                  }`}
                />
                {!checkinCamActive && (
                  <div className="p-8 text-center text-slate-300 space-y-2">
                    <ScanFace className="w-12 h-12 mx-auto text-slate-400" />
                    <div className="text-sm font-semibold text-white">
                      اضغط «تشغيل كاميرا الحضور بالوجه» لبدء التعرف الفوري
                    </div>
                    <p className="text-xs text-slate-400 max-w-md mx-auto">
                      بمجرد ظهور التلميذ أمام كاميرا الهاتف أو الحاسوب، يتم التعرف على ملامحه وتسجيل حضوره تلقائياً مع تحديث قائمة الغائبين.
                    </p>
                    {modelsReady && (
                      <div className="text-[11px] text-emerald-400 font-medium">
                        نماذج التعرف على الوجه جاهزة على هذا الجهاز
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Spotlight Card */}
            <div className="lg:col-span-5">
              {lastMatch ? (
                <div className="border border-teal-200/90 card-sculpted p-5 bg-gradient-to-bl from-teal-50/85 via-white to-cyan-50/60 space-y-4 shadow-sm">
                  <div className="flex items-center gap-3.5">
                    <StudentAvatar
                      name={lastMatch.student.fullName}
                      photoUrl={lastMatch.student.photoUrl}
                      gender={lastMatch.student.gender}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <div className="text-xs text-teal-700 font-medium">آخر تلميذ تم التعرف على وجهه</div>
                      <h3 className="text-base font-bold text-slate-900 truncate">
                        {lastMatch.student.fullName}
                      </h3>
                      <div className="text-xs text-slate-600 mt-0.5">
                        <span>{lastMatch.student.className}</span>
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {lastMatch.student.nationalId}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-0.5">
                        <span>الولي: {lastMatch.student.parentName}</span>
                        {lastMatch.student.parentPhone && (
                          <>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums" dir="ltr">
                              {lastMatch.student.parentPhone}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="bg-white/90 border border-teal-200/80 rounded-2xl p-3">
                      <div className="text-teal-700 mb-0.5">نسبة تطابق الملامح</div>
                      <div className="text-base font-bold text-emerald-700 tabular-nums">
                        {lastMatch.confidencePct}%
                      </div>
                    </div>
                    <div className="bg-white/90 border border-cyan-200/80 rounded-2xl p-3">
                      <div className="text-cyan-700 mb-0.5">مجموع الغيابات</div>
                      <div className="text-base font-bold text-slate-900 tabular-nums">
                        {lastMatch.student.absenceCount}
                      </div>
                    </div>
                  </div>

                  {sessionCheckinsMap.has(lastMatch.student.id) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await removePresentCheckin(date, session, lastMatch.student.id);
                        setBannerMsg({
                          text: `تم إلغاء تسجيل حضور ${lastMatch.student.fullName}.`,
                        });
                      }}
                      className="w-full py-2.5 px-3 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50"
                    >
                      إلغاء تسجيل الحضور
                    </button>
                  )}
                </div>
              ) : (
                <div className="border border-dashed border-teal-300 card-sculpted p-8 text-center text-teal-700 bg-teal-50/40">
                  <ScanFace className="w-9 h-9 mx-auto mb-2 text-teal-500" />
                  <p className="text-sm font-semibold text-teal-950 mb-1">
                    في انتظار رصد وجه التلميذ
                  </p>
                  <p className="text-xs text-teal-700/80">
                    تظهر صورة التلميذ ونسبة التطابق وبيانات ولي الأمر فور التعرف على ملامح الوجه.
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* TAB 2: خانة تسجيل ملامح التلميذ */
          <div ref={enrollSectionRef} className="space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  خانة تسجيل ملامح التلميذ
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  ملامح مسجلة: {enrolledIndex.length} من أصل {students.length} تلميذ · يمكن التقاط الملامح بالكاميرا أو استخراجها من صور التلاميذ
                </p>
              </div>

              {studentsWithPhotoNoFace.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleBatchExtractFromPhotos()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span className="tabular-nums">
                    استخراج الملامح من الصور الحالية ({studentsWithPhotoNoFace.length})
                  </span>
                </button>
              )}
            </div>

            {/* Dedicated Capture & Feature Enrollment Box */}
            <div className="p-5 card-sculpted bg-gradient-to-br from-teal-50/80 via-white to-cyan-50/60 border border-teal-200/90 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Student Picker & Controls */}
              <div className="lg:col-span-6 space-y-4">
                <div>
                  <label className="block text-xs font-bold text-teal-950 mb-1.5">
                    1. اختر التلميذ لتسجيل ملامحه
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={quickPickQuery}
                      onChange={(e) => setQuickPickQuery(e.target.value)}
                      placeholder="ابحث بالاسم، اللقب، رقم التعريف أو القسم..."
                      className="w-full pr-9 pl-3 py-2.5 text-xs border field-aqua text-teal-950"
                    />
                  </div>
                  {quickPickSuggestions.length > 0 && (
                    <div className="mt-2 border border-teal-200 rounded-2xl bg-white divide-y divide-teal-100 overflow-hidden shadow-sm">
                      {quickPickSuggestions.map((stu) => (
                        <button
                          key={stu.id}
                          type="button"
                          onClick={() => {
                            setSelectedEnrollStudent(stu);
                            setAlsoUpdatePhoto(!stu.photoUrl);
                            setQuickPickQuery('');
                          }}
                          className="w-full px-3 py-2 flex items-center justify-between gap-3 text-right hover:bg-teal-50/70 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <StudentAvatar
                              name={stu.fullName}
                              photoUrl={stu.photoUrl}
                              gender={stu.gender}
                              size="xs"
                            />
                            <span className="font-semibold text-slate-900 truncate">
                              {stu.fullName}
                            </span>
                            <span className="text-slate-500">{stu.className}</span>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              stu.faceDescriptor ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {stu.faceDescriptor ? 'ملامح مسجلة' : 'غير مسجل'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {selectedEnrollStudent ? (
                  <div className="p-4 rounded-2xl bg-white/95 border border-teal-200/80 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <StudentAvatar
                          name={selectedEnrollStudent.fullName}
                          photoUrl={selectedEnrollStudent.photoUrl}
                          gender={selectedEnrollStudent.gender}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-900 truncate">
                            {selectedEnrollStudent.fullName}
                          </div>
                          <div className="text-xs text-slate-600">
                            <span>{selectedEnrollStudent.className}</span>
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {selectedEnrollStudent.nationalId}
                            </span>
                          </div>
                          <div className="text-xs mt-0.5 font-semibold">
                            {selectedEnrollStudent.faceDescriptor ? (
                              <span className="text-emerald-700">ملامح الوجه مسجلة مسبقاً (يمكن التحديث)</span>
                            ) : (
                              <span className="text-amber-700">لم تُسجل ملامح الوجه بعد</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-teal-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={alsoUpdatePhoto}
                        onChange={(e) => setAlsoUpdatePhoto(e.target.checked)}
                        className="rounded border-teal-300 text-teal-700 focus:ring-teal-600"
                      />
                      <span>حفظ لقطة الوجه كصورة شخصية للتلميذ في القائمة أيضاً</span>
                    </label>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCaptureAndSaveFace()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50 whitespace-nowrap min-h-[42px] shadow-sm"
                      >
                        <ScanFace className="w-4 h-4" />
                        <span>التقاط وحفظ ملامح الوجه الآن</span>
                      </button>

                      <label className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50 cursor-pointer whitespace-nowrap min-h-[42px]">
                        <ImagePlus className="w-4 h-4 text-teal-700" />
                        <span>استخراج من صورة من الجهاز</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={busy}
                          onChange={(e) => void handleEnrollFromUploadedFile(e)}
                          className="hidden"
                        />
                      </label>

                      {selectedEnrollStudent.photoUrl && (
                        <button
                          type="button"
                          disabled={busy || rowBusyId === selectedEnrollStudent.id}
                          onClick={() => void handleEnrollFromExistingPhoto(selectedEnrollStudent)}
                          className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 whitespace-nowrap min-h-[42px]"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>استخراج من الصورة المحفوظة</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-white/80 border border-dashed border-teal-300 text-xs text-teal-700">
                    اختر تلميذاً عبر مربع البحث أعلاه أو اضغط «تسجيل الملامح» أمام اسمه في الجدول بالأسفل.
                  </div>
                )}
              </div>

              {/* Camera Box for Enrollment */}
              <div className="lg:col-span-6 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-teal-950">
                    2. كاميرا خانة تسجيل ملامح التلميذ
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleEnrollCamera()}
                      disabled={modelsLoading}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl rounded-tr-2xl text-xs font-semibold transition-all whitespace-nowrap ${
                        enrollCamActive
                          ? 'bg-red-700 text-white hover:bg-red-800'
                          : 'bg-teal-950 text-white hover:bg-teal-900'
                      }`}
                    >
                      {enrollCamActive ? (
                        <>
                          <VideoOff className="w-3.5 h-3.5" />
                          <span>إيقاف الكاميرا</span>
                        </>
                      ) : (
                        <>
                          <Camera className="w-3.5 h-3.5" />
                          <span>تشغيل الكاميرا للتسجيل</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFlipCamera()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 text-xs font-medium hover:bg-teal-50"
                    >
                      <SwitchCamera className="w-3.5 h-3.5 text-teal-700" />
                      <span>{facingMode === 'user' ? 'أمامية' : 'خلفية'}</span>
                    </button>
                  </div>
                </div>

                <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-[4/3] max-h-[300px] flex items-center justify-center border border-slate-300">
                  <video
                    ref={enrollVideoRef}
                    muted
                    playsInline
                    className={`w-full h-full object-cover ${enrollCamActive ? 'block' : 'hidden'}`}
                  />
                  <canvas
                    ref={enrollCanvasRef}
                    className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                      enrollCamActive ? 'block' : 'hidden'
                    }`}
                  />
                  {enrollCamActive && (
                    <div
                      className={`absolute bottom-3 right-3 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        enrollFaceDetected
                          ? 'bg-emerald-700/90 text-white'
                          : 'bg-amber-700/90 text-white'
                      }`}
                    >
                      {enrollFaceDetected
                        ? 'تم رصد الوجه — اضغط «التقاط وحفظ ملامح الوجه الآن»'
                        : 'وجّه وجه التلميذ بشكل مباشر وإضاءة جيدة'}
                    </div>
                  )}
                  {!enrollCamActive && (
                    <div className="p-6 text-center text-slate-300 space-y-1.5">
                      <Camera className="w-9 h-9 mx-auto text-slate-400" />
                      <div className="text-xs font-semibold text-white">
                        كاميرا تسجيل الملامح متوقفة
                      </div>
                      <p className="text-[11px] text-slate-400">
                        اضغط «تشغيل الكاميرا للتسجيل» لأخذ بصمة الوجه للتلميذ المختار.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Bottom Section: Comparison Table OR Enrollment Roster */}
      {subTab === 'checkin' ? (
        <section className="bg-white/95 border border-teal-200/80 card-sculpted overflow-hidden shadow-sm shadow-teal-900/5">
          <div className="p-5 border-b border-teal-100 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-teal-950">
                  مقارنة حضور الوجه بالقائمة الكلية للتلاميذ
                </h2>
                <p className="text-xs text-teal-700/80 mt-0.5">
                  تاريخ {date} · {SESSION_LABELS[session]} · التلاميذ غير المسجل حضورهم يظهرون في قائمة الغائبين المحتملين
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={scopeLevel}
                  onChange={(e) => {
                    setScopeLevel(e.target.value as 'all' | MiddleLevel);
                    setScopeClass('all');
                    setComparePage(1);
                    setConfirmAutoAbsent(false);
                  }}
                  className="px-3 py-2 border field-aqua text-teal-950"
                >
                  <option value="all">كل السنوات</option>
                  {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>

                <select
                  value={scopeClass}
                  onChange={(e) => {
                    setScopeClass(e.target.value);
                    setComparePage(1);
                    setConfirmAutoAbsent(false);
                  }}
                  className="px-3 py-2 border field-aqua text-teal-950"
                >
                  <option value="all">كل الأقسام ({classOptions.length})</option>
                  {classOptions.map((cls) => (
                    <option key={cls} value={cls}>
                      {cls}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
              <div className="p-3.5 card-sculpted bg-gradient-to-br from-teal-50/95 via-white to-emerald-50/60 border border-teal-200/90 shadow-sm">
                <div className="text-teal-800 font-medium">القائمة الكلية (النطاق)</div>
                <div className="text-xl font-bold text-teal-950 mt-0.5 tabular-nums">
                  {targetStudents.length}
                </div>
              </div>
              <div className="p-3.5 card-sculpted bg-gradient-to-br from-emerald-50/95 via-white to-teal-50/60 border border-emerald-200/90 shadow-sm">
                <div className="text-emerald-800 font-medium">الحاضرون (الوجه / الماسح)</div>
                <div className="text-xl font-bold text-emerald-950 mt-0.5 tabular-nums">
                  {presentStudents.length}
                </div>
              </div>
              <div className="p-3.5 card-sculpted bg-gradient-to-br from-rose-50/95 via-white to-amber-50/50 border border-rose-200/90 shadow-sm">
                <div className="text-rose-800 font-medium">غير مسجلين (غائبون)</div>
                <div className="text-xl font-bold text-rose-950 mt-0.5 tabular-nums">
                  {missingStudents.length}
                </div>
              </div>
              <div className="p-3.5 card-sculpted bg-gradient-to-br from-cyan-50/95 via-white to-sky-50/60 border border-cyan-200/90 shadow-sm">
                <div className="text-cyan-800 font-medium">نسبة الحضور</div>
                <div className="text-xl font-bold text-cyan-950 mt-0.5 tabular-nums">
                  {attendancePct}%
                </div>
              </div>
            </div>

            {/* Reconciliation Controls */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-teal-50/80 border border-teal-200/70 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setCompareTab('missing');
                      setComparePage(1);
                    }}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                      compareTab === 'missing'
                        ? 'bg-teal-700 text-white shadow-sm'
                        : 'text-teal-900/75 hover:text-teal-950'
                    }`}
                  >
                    غير الحاضرين ({missingStudents.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCompareTab('present');
                      setComparePage(1);
                    }}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
                      compareTab === 'present'
                        ? 'bg-teal-700 text-white shadow-sm'
                        : 'text-teal-900/75 hover:text-teal-950'
                    }`}
                  >
                    الحاضرون ({presentStudents.length})
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={compareSearch}
                    onChange={(e) => {
                      setCompareSearch(e.target.value);
                      setComparePage(1);
                    }}
                    placeholder="تصفية في الجدول..."
                    className="pr-8 pl-9 py-1.5 text-xs border field-aqua text-teal-950 w-56"
                  />
                  <VoiceSearchButton
                    onTranscript={(txt) => {
                      setCompareSearch(txt);
                      setComparePage(1);
                    }}
                  />
                </div>

                <TableSortSelect
                  value={compareSort}
                  onChange={(next) => {
                    setCompareSort(next);
                    setComparePage(1);
                  }}
                />
              </div>

              {pendingMissingNotAbsent.length > 0 && (
                <div>
                  {!confirmAutoAbsent ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmAutoAbsent(true)}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 text-white text-xs font-semibold hover:bg-red-800 transition-colors whitespace-nowrap"
                    >
                      <UserMinus className="w-4 h-4" />
                      <span className="tabular-nums">
                        تسجيل غير الحاضرين غائبين ({pendingMissingNotAbsent.length})
                      </span>
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs">
                      <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                      <span className="text-red-900 font-medium tabular-nums">
                        اعتماد ({pendingMissingNotAbsent.length}) تلميذ غائبين في {SESSION_LABELS[session]}؟
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCommitMissingAbsent()}
                        className="px-3 py-1 rounded-lg bg-red-700 text-white font-semibold hover:bg-red-800"
                      >
                        تأكيد الاعتماد
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmAutoAbsent(false)}
                        className="px-2 py-1 text-slate-600 hover:text-slate-900"
                      >
                        إلغاء
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <TableActiveControlsBar
            columns={compareColumns}
            state={compareColState}
            onResetAll={() => {
              setCompareColState(EMPTY_TABLE_COLUMN_STATE);
              setComparePage(1);
            }}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                  <ColumnTh
                    column={compareColumns[0]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[1]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[2]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[3]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={compareColumns[4]}
                    allRows={baseCompareList}
                    state={compareColState}
                    onChangeState={(next) => {
                      setCompareColState(next);
                      setComparePage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <th className="py-3 px-4 text-left whitespace-nowrap">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedCompareList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      لا يوجد تلاميذ في هذه القائمة.
                    </td>
                  </tr>
                ) : (
                  paginatedCompareList.map((stu) => {
                    const checkinRec = sessionCheckinsMap.get(stu.id);
                    const absenceRec = sessionAbsencesByStudent.get(stu.id);
                    return (
                      <tr key={stu.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-3">
                            <StudentAvatar
                              name={stu.fullName}
                              photoUrl={stu.photoUrl}
                              gender={stu.gender}
                              size="sm"
                            />
                            <div>
                              <div className="font-semibold text-slate-900">{stu.fullName}</div>
                              <div className="text-[11px] text-slate-500 font-mono tabular-nums" dir="ltr">
                                {stu.nationalId}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800">{stu.className}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700" dir="ltr">
                          {stu.parentPhone || '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          {stu.faceDescriptor ? (
                            <span className="text-emerald-700 font-semibold">مسجلة</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleSelectStudentForCapture(stu)}
                              className="text-teal-700 hover:underline font-semibold"
                            >
                              تسجيل الملامح
                            </button>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          {checkinRec ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>
                                حاضر (
                                {checkinRec.method
                                  ? CHECKIN_METHOD_LABELS[checkinRec.method]
                                  : 'التعرف على الوجه'}
                                )
                              </span>
                            </span>
                          ) : absenceRec ? (
                            <span className="text-red-700 font-semibold">
                              غائب مسجل ({STATUS_LABELS[absenceRec.status]})
                            </span>
                          ) : (
                            <span className="text-amber-700 font-medium">
                              غير مسجل حضوره
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-left">
                          <div className="inline-flex items-center gap-1.5">
                            {checkinRec ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void removePresentCheckin(date, session, stu.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                              >
                                <Undo2 className="w-3.5 h-3.5" />
                                <span>إلغاء</span>
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void recordFaceCheckin(stu, 100)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                                >
                                  تسجيل حاضر
                                </button>
                                {!absenceRec ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                      setBusy(true);
                                      try {
                                        await recordAbsence(uid, stu, {
                                          date,
                                          session,
                                          type: 'absence',
                                          status: 'unjustified',
                                          reason: 'غياب بعد مقارنة الحضور بالوجه',
                                        });
                                      } finally {
                                        setBusy(false);
                                      }
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-800 font-semibold hover:bg-red-100"
                                  >
                                    غائب
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onNotifyAbsence(absenceRec)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 font-medium"
                                  >
                                    <Bell className="w-3.5 h-3.5 text-teal-700" />
                                    <span>إشعار الولي</span>
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {totalComparePages > 1 && (
            <div className="px-4 py-3 border-t border-teal-200/70 bg-teal-50/60 flex items-center justify-between text-xs text-teal-900">
              <span className="tabular-nums">
                صفحة {safeComparePage} / {totalComparePages} ({filteredCompareList.length} تلميذ)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeComparePage <= 1}
                  onClick={() => setComparePage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابق</span>
                </button>
                <button
                  type="button"
                  disabled={safeComparePage >= totalComparePages}
                  onClick={() => setComparePage((p) => Math.min(totalComparePages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      ) : (
        /* Enrollment Roster Table inside Tab 2 */
        <section className="bg-white/95 border border-teal-200/80 card-sculpted overflow-hidden shadow-sm shadow-teal-900/5">
          <div className="p-4 border-b border-teal-100 flex flex-wrap items-center gap-2.5 text-xs">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-teal-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={enrollSearch}
                onChange={(e) => {
                  setEnrollSearch(e.target.value);
                  setEnrollPage(1);
                }}
                placeholder="بحث بالاسم، رقم التعريف أو رقم القيد..."
                className="w-full pr-8 pl-9 py-2 border field-aqua text-teal-950"
              />
              <VoiceSearchButton
                onTranscript={(txt) => {
                  setEnrollSearch(txt);
                  setEnrollPage(1);
                }}
              />
            </div>

            <select
              value={enrollLevel}
              onChange={(e) => {
                setEnrollLevel(e.target.value as 'all' | MiddleLevel);
                setEnrollClass('all');
                setEnrollPage(1);
              }}
              className="px-3 py-2 border field-aqua text-teal-950"
            >
              <option value="all">كل السنوات</option>
              {Object.entries(LEVEL_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>
                  {lbl}
                </option>
              ))}
            </select>

            <select
              value={enrollClass}
              onChange={(e) => {
                setEnrollClass(e.target.value);
                setEnrollPage(1);
              }}
              className="px-3 py-2 border field-aqua text-teal-950"
            >
              <option value="all">كل الأقسام</option>
              {classOptions.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>

            <select
              value={enrollFilter}
              onChange={(e) => {
                setEnrollFilter(e.target.value as 'all' | 'enrolled' | 'unenrolled');
                setEnrollPage(1);
              }}
              className="px-3 py-2 border field-aqua text-teal-950"
            >
              <option value="all">الكل ({students.length})</option>
              <option value="enrolled">ملامح مسجلة ({enrolledIndex.length})</option>
              <option value="unenrolled">بدون ملامح ({students.length - enrolledIndex.length})</option>
            </select>

            <TableSortSelect
              value={enrollSort}
              onChange={(next) => {
                setEnrollSort(next);
                setEnrollPage(1);
              }}
            />
          </div>

          <TableActiveControlsBar
            columns={enrollColumns}
            state={enrollColState}
            onResetAll={() => {
              setEnrollColState(EMPTY_TABLE_COLUMN_STATE);
              setEnrollPage(1);
            }}
          />

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-gradient-to-l from-teal-50/90 to-cyan-50/70 border-b border-teal-200/80 text-xs font-semibold text-teal-950">
                  <ColumnTh
                    column={enrollColumns[0]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={enrollColumns[1]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={enrollColumns[2]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <ColumnTh
                    column={enrollColumns[3]}
                    allRows={baseEnrollStudents}
                    state={enrollColState}
                    onChangeState={(next) => {
                      setEnrollColState(next);
                      setEnrollPage(1);
                    }}
                    className="py-3 px-4"
                  />
                  <th className="py-3 px-4 text-left whitespace-nowrap">تسجيل الملامح</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {paginatedEnrollStudents.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      لا يوجد تلاميذ مطابقون للبحث أو فلاتر الأعمدة.
                    </td>
                  </tr>
                )}
                {paginatedEnrollStudents.map((stu) => {
                  const hasFace = Boolean(stu.faceDescriptor);
                  const isRowBusy = rowBusyId === stu.id;
                  const isSelected = selectedEnrollStudent?.id === stu.id;
                  return (
                    <tr
                      key={stu.id}
                      className={`hover:bg-teal-50/45 ${isSelected ? 'bg-teal-50/70' : ''}`}
                    >
                      <td className="py-2.5 px-4">
                        <div className="flex items-center gap-3">
                          <StudentAvatar
                            name={stu.fullName}
                            photoUrl={stu.photoUrl}
                            gender={stu.gender}
                            size="sm"
                          />
                          <div>
                            <div className="font-semibold text-slate-900">{stu.fullName}</div>
                            <div className="text-[11px] text-slate-500">
                              الولي: {stu.parentName}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-slate-800">{stu.className}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700" dir="ltr">
                        {stu.nationalId}
                      </td>
                      <td className="py-2.5 px-4">
                        {hasFace ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>ملامح الوجه مسجلة</span>
                          </span>
                        ) : (
                          <span className="text-amber-700 font-medium">غير مسجل</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-left">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isRowBusy || busy}
                            onClick={() => void handleSelectStudentForCapture(stu)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white font-semibold hover:from-teal-800 hover:to-emerald-700 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>{hasFace ? 'تحديث بالكاميرا' : 'تسجيل الملامح'}</span>
                          </button>

                          {stu.photoUrl && (
                            <button
                              type="button"
                              disabled={isRowBusy || busy}
                              onClick={() => void handleEnrollFromExistingPhoto(stu)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-900 font-semibold hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>من الصورة</span>
                            </button>
                          )}

                          {hasFace && (
                            <button
                              type="button"
                              disabled={isRowBusy || busy}
                              onClick={() => void handleClearFaceDescriptor(stu)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50"
                              title="مسح ملامح الوجه"
                              aria-label="مسح ملامح الوجه"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalEnrollPages > 1 && (
            <div className="px-4 py-3 border-t border-teal-200/70 bg-teal-50/60 flex items-center justify-between text-xs text-teal-900">
              <span className="tabular-nums">
                صفحة {safeEnrollPage} / {totalEnrollPages} ({enrollFilteredStudents.length} تلميذ)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safeEnrollPage <= 1}
                  onClick={() => setEnrollPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                  <span>السابق</span>
                </button>
                <button
                  type="button"
                  disabled={safeEnrollPage >= totalEnrollPages}
                  onClick={() => setEnrollPage((p) => Math.min(totalEnrollPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-teal-200 bg-white text-teal-900 hover:bg-teal-50 disabled:opacity-40"
                >
                  <span>التالي</span>
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
