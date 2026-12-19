import { useState } from 'react';
import { Camera, GraduationCap, QrCode } from 'lucide-react';
import type { Student } from '../types/school';
import { compressStudentPhotoFile, quickUpdateStudentMediaAndPhone } from '../lib/schoolService';
import { StudentAvatar } from './StudentAvatar';
import courtyardImg from '../assets/images/school_courtyard_modern_1797550335513.jpg';
import stillLifeImg from '../assets/images/academic_study_stilllife_1797550335740.jpg';

interface ModernShowcaseBannerProps {
  students?: Student[];
  uid?: string;
  compact?: boolean;
  onNavigateScanner?: () => void;
  onNavigateStudents?: () => void;
}

interface FeaturedTarget {
  key: 'aymen' | 'abderrahim';
  displayName: string;
  defaultClass: string;
  nationalId: string;
  subtitle: string;
  matchTokens: string[];
  floatClass: string;
}

const FEATURED_TARGETS: FeaturedTarget[] = [
  {
    key: 'aymen',
    displayName: 'مغيت محمد أيمن',
    defaultClass: '2م2',
    nationalId: '1001548010042100',
    subtitle: 'السنة الثانية متوسط',
    matchTokens: ['مغيت', 'أيمن'],
    floatClass: 'animate-float-gentle',
  },
  {
    key: 'abderrahim',
    displayName: 'عثمان عبد الرحيم',
    defaultClass: '1م10',
    nationalId: '1001248010601900',
    subtitle: 'السنة الأولى متوسط',
    matchTokens: ['عثمان', 'عبد الرحيم'],
    floatClass: 'animate-float-gentle-alt',
  },
];

function normalizeArabicLoose(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

function findFeaturedStudent(students: Student[], target: FeaturedTarget): Student | undefined {
  const byId = students.find((s) => s.nationalId === target.nationalId);
  if (byId) return byId;

  const normalizedTokens = target.matchTokens.map(normalizeArabicLoose);
  return students.find((s) => {
    const norm = normalizeArabicLoose(s.fullName);
    return normalizedTokens.every((t) => norm.includes(t));
  });
}

export function ModernShowcaseBanner({
  students = [],
  uid,
  compact = false,
  onNavigateScanner,
  onNavigateStudents,
}: ModernShowcaseBannerProps) {
  const [courtyardErr, setCourtyardErr] = useState(false);
  const [studyErr, setStudyErr] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleFeaturedPhotoChange = async (
    target: FeaturedTarget,
    matched: Student | undefined,
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !uid || !matched) return;
    setUploadError(null);
    setUploadingKey(target.key);
    try {
      const compressed = await compressStudentPhotoFile(file);
      await quickUpdateStudentMediaAndPhone(uid, matched, { photoUrl: compressed });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'تعذر حفظ الصورة.');
    } finally {
      setUploadingKey(null);
    }
  };

  return (
    <section
      aria-label="الواجهة العصرية وتكريم التلاميذ"
      className={`card-banner-sculpted bg-gradient-to-br from-white via-[#f2fdfb] to-[#ecfeff] border border-teal-200/90 shadow-xs overflow-hidden ${
        compact ? 'p-5' : 'p-6 sm:p-7'
      }`}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Right Column: Editorial Title + Featured Students */}
        <div className="lg:col-span-6 flex flex-col justify-between gap-5">
          <div>
            <div className="text-xs font-semibold text-teal-800 mb-2">
              الجمهورية الجزائرية الديمقراطية الشعبية · متوسطة بوخبزة المشري
            </div>
            <h2
              className={`font-display font-bold text-slate-900 leading-snug max-w-xl ${
                compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-[26px]'
              }`}
              style={{ textWrap: 'balance' }}
            >
              فضاء المتابعة الذكية بالباركود ورمز QR
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-2 leading-relaxed max-w-lg">
              لوحة مدرسية حديثة بألوان مائية مريحة توثق انضباط التلاميذ يومياً مع دعم فصل ونسخ الكود بار أو رمز QR مباشرة على دفتر المراسلة.
            </p>
          </div>

          {/* Two Featured Students: مغيت محمد أيمن & عثمان عبد الرحيم */}
          <div className="space-y-2.5">
            <div className="text-xs font-bold text-teal-900">
              واجهة التميز الطلابي
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {FEATURED_TARGETS.map((target, idx) => {
                const matched = findFeaturedStudent(students, target);
                const photoUrl = matched?.photoUrl || '';
                const classLabel = matched?.className || target.defaultClass;
                const canUpload = Boolean(uid && matched);
                const isUploading = uploadingKey === target.key;
                const tilePalette =
                  idx === 0
                    ? 'bg-gradient-to-br from-teal-50/90 via-cyan-50/75 to-white border-teal-200/90'
                    : 'bg-gradient-to-br from-emerald-50/90 via-sky-50/70 to-white border-emerald-200/90';

                return (
                  <div
                    key={target.key}
                    className={`${target.floatClass} card-sculpted ${tilePalette} border p-3.5 flex items-center gap-3.5 shadow-2xs`}
                  >
                    <div className="relative shrink-0">
                      <StudentAvatar
                        name={target.displayName}
                        photoUrl={photoUrl}
                        gender="ذكر"
                        size="lg"
                        className="ring-2 ring-white shadow-xs"
                      />
                      {canUpload && (
                        <label
                          className="absolute -bottom-1 -left-1 w-6 h-6 rounded-full bg-teal-700 text-white border-2 border-white flex items-center justify-center cursor-pointer hover:bg-teal-800 transition-colors"
                          title={`إضافة أو تغيير صورة ${target.displayName}`}
                        >
                          <Camera className="w-3 h-3" />
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploading}
                            onChange={(e) => void handleFeaturedPhotoChange(target, matched, e)}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {target.displayName}
                      </div>
                      <div className="text-xs text-teal-800 mt-0.5 truncate font-medium">
                        <span>القسم {classLabel}</span>
                        <span className="mx-1.5 text-teal-300" aria-hidden="true">·</span>
                        <span>{target.subtitle}</span>
                      </div>
                      {canUpload && !photoUrl && (
                        <label className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-teal-800 hover:underline cursor-pointer">
                          <span>{isUploading ? 'جاري الرفع...' : 'رفع صورة التلميذ'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={isUploading}
                            onChange={(e) => void handleFeaturedPhotoChange(target, matched, e)}
                            className="hidden"
                          />
                        </label>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {uploadError && (
              <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {uploadError}
              </div>
            )}
          </div>

          {(onNavigateScanner || onNavigateStudents) && (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {onNavigateScanner && (
                <button
                  type="button"
                  onClick={onNavigateScanner}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-xs font-semibold hover:from-teal-800 hover:to-emerald-700 transition-colors shadow-xs whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                  <span>مسح الباركود و QR للحضور</span>
                </button>
              )}
              {onNavigateStudents && (
                <button
                  type="button"
                  onClick={onNavigateStudents}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl rounded-tr-2xl border border-teal-200 bg-white text-teal-900 text-xs font-semibold hover:bg-teal-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>بطاقات دفتر المراسلة</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Left Column: Floating Educational Imagery Showcase */}
        <div className="lg:col-span-6 relative min-h-[250px] sm:min-h-[285px] card-sculpted bg-gradient-to-br from-teal-50/80 via-cyan-50/70 to-emerald-50/60 border border-teal-200/80 p-4 overflow-hidden flex items-center justify-center">
          <div className="relative w-full h-full min-h-[225px] flex items-center justify-center">
            {/* Primary Floating Architectural School Courtyard Card */}
            <div className="animate-float-gentle w-[82%] sm:w-[76%] card-sculpted overflow-hidden border-2 border-white bg-teal-950 shadow-md relative z-10 ml-auto">
              {courtyardErr ? (
                <div className="aspect-[16/10] bg-gradient-to-br from-teal-800 to-cyan-950 flex flex-col items-center justify-center p-6 text-center text-white">
                  <GraduationCap className="w-8 h-8 mb-2 text-teal-200" />
                  <div className="text-sm font-bold">متوسطة بوخبزة المشري</div>
                </div>
              ) : (
                <div className="relative aspect-[16/10]">
                  <img
                    src={courtyardImg}
                    alt="ساحة متوسطة بوخبزة المشري العصرية"
                    referrerPolicy="no-referrer"
                    onError={() => setCourtyardErr(true)}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-teal-950/75 via-teal-900/15 to-transparent" />
                  <div className="absolute bottom-3 right-3.5 left-3.5 text-white">
                    <div className="text-xs font-bold">متوسطة بوخبزة المشري</div>
                    <div className="text-[11px] text-teal-100">
                      سيدي امحمد بن عودة · بيئة تعليمية منظمة
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Secondary Floating Academic Still-life Card */}
            <div className="animate-float-gentle-alt w-[48%] sm:w-[44%] rounded-2xl rounded-tl-[28px] overflow-hidden border-2 border-white bg-white shadow-lg absolute bottom-1 left-1 sm:left-2 z-20">
              {studyErr ? (
                <div className="aspect-[4/3] bg-gradient-to-br from-teal-900 to-emerald-950 flex items-center justify-center p-4 text-center text-white text-xs font-semibold">
                  الاجتهاد والمواظبة
                </div>
              ) : (
                <div className="relative aspect-[4/3]">
                  <img
                    src={stillLifeImg}
                    alt="دفاتر الدراسة والأقلام في إضاءة طبيعية"
                    referrerPolicy="no-referrer"
                    onError={() => setStudyErr(true)}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-teal-950/70 via-transparent to-transparent" />
                  <div className="absolute bottom-2 right-2.5 text-white text-[11px] font-semibold">
                    المثابرة والنجاح
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
