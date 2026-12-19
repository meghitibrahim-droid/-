import {
  NOTICE_TYPE_LABELS,
  SESSION_LABELS,
  TYPE_LABELS,
  type AbsenceRecord,
  type NotebookCodeFormat,
  type NoticeSeverity,
  type SchoolSettings,
  type Student,
} from '../types/school';
import { BarcodeSvg } from './BarcodeSvg';
import { QrCodeCanvas } from './QrCodeCanvas';
import { StudentAvatar } from './StudentAvatar';

interface CorrespondenceBarcodeCardsProps {
  students: Student[];
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  codeFormat?: NotebookCodeFormat;
}

export function CorrespondenceBarcodeCards({
  students,
  school,
  codeFormat = 'barcode',
}: CorrespondenceBarcodeCardsProps) {
  return (
    <div className="grid grid-cols-2 gap-3" dir="rtl">
      {students.map((stu) => (
        <div
          key={stu.id}
          className="print-break-inside-avoid border border-dashed border-teal-400 rounded-2xl p-3.5 bg-white flex flex-col justify-between"
        >
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 pb-2 mb-2.5">
            <div>
              <div className="text-[10px] text-slate-500">
                الجمهورية الجزائرية الديمقراطية الشعبية · وزارة التربية الوطنية
              </div>
              <div className="text-xs font-bold text-slate-900 mt-0.5">
                {school.schoolName} — {school.municipality}
              </div>
            </div>
            <div className="text-[10px] font-semibold text-teal-900 border border-teal-200 bg-teal-50 px-2 py-0.5 rounded-lg whitespace-nowrap">
              دفتر المراسلة ({codeFormat === 'qr' ? 'QR' : 'كود بار'})
            </div>
          </div>

          <div className="flex items-start gap-3 mb-2.5">
            <StudentAvatar
              name={stu.fullName}
              photoUrl={stu.photoUrl}
              gender={stu.gender}
              size="lg"
            />
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs flex-1">
              <div>
                <span className="text-slate-500">التلميذ(ة): </span>
                <span className="font-bold text-slate-900">{stu.fullName}</span>
              </div>
              <div>
                <span className="text-slate-500">القسم: </span>
                <span className="font-bold text-slate-900">{stu.className}</span>
              </div>
              <div>
                <span className="text-slate-500">رقم القيد: </span>
                <span className="font-mono text-slate-800 tabular-nums" dir="ltr">
                  {stu.enrollmentNumber || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-500">السنة: </span>
                <span className="font-mono text-slate-800 tabular-nums" dir="ltr">
                  {school.academicYear}
                </span>
              </div>
              <div className="col-span-2">
                <span className="text-slate-500">هاتف الولي: </span>
                <span className="font-mono text-slate-800 tabular-nums" dir="ltr">
                  {stu.parentPhone || '—'}
                </span>
              </div>
            </div>
          </div>

          {codeFormat === 'barcode' ? (
            <div className="bg-slate-50 border border-slate-200 rounded-xl py-2 px-3 flex items-center justify-center">
              <BarcodeSvg value={stu.barcode} height={42} width={1.5} fontSize={11} />
            </div>
          ) : (
            <div className="bg-teal-50/50 border border-teal-200 rounded-xl py-2 px-3 flex items-center justify-between gap-3">
              <div className="text-right space-y-0.5 min-w-0">
                <div className="text-[10px] font-bold text-teal-900">
                  رمز QR السريع للحضور
                </div>
                <div className="font-mono text-xs font-bold text-slate-900 tabular-nums truncate" dir="ltr">
                  {stu.barcode}
                </div>
                <div className="text-[10px] text-slate-500">
                  امسح الرمز لتسجيل الحضور الفوري
                </div>
              </div>
              <div className="shrink-0 p-1 bg-white border border-teal-200 rounded-lg">
                <QrCodeCanvas value={stu.barcode} size={58} />
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

interface OfficialParentNoticeSheetProps {
  absence: AbsenceRecord;
  student: Student | undefined;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
  noticeType: NoticeSeverity;
  message: string;
  codeFormat?: NotebookCodeFormat;
}

export function OfficialParentNoticeSheet({
  absence,
  student,
  school,
  noticeType,
  message,
  codeFormat = 'barcode',
}: OfficialParentNoticeSheetProps) {
  const totalAbsences = student?.absenceCount ?? 1;

  return (
    <div className="bg-white text-slate-900 p-6 max-w-3xl mx-auto border border-slate-300" dir="rtl">
      {/* Official Header */}
      <div className="text-center border-b-2 border-slate-800 pb-4 mb-5">
        <p className="text-xs font-semibold">الجمهورية الجزائرية الديمقراطية الشعبية</p>
        <p className="text-xs font-semibold">وزارة التربية الوطنية</p>
        <div className="flex items-center justify-between text-xs text-slate-700 mt-3">
          <div className="text-right">
            <div>مديرية التربية لولاية {school.wilaya}</div>
            <div className="font-bold text-slate-900">
              {school.schoolName} — {school.municipality}
            </div>
          </div>
          <div className="text-left">
            <div>السنة الدراسية: {school.academicYear}</div>
            <div className="font-mono text-xs tabular-nums" dir="ltr">
              {absence.date}
            </div>
          </div>
        </div>
      </div>

      {/* Title & Barcode / QR */}
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {NOTICE_TYPE_LABELS[noticeType]}
          </h2>
          <p className="text-xs text-slate-600 mt-1">
            {noticeType === 'summons'
              ? 'إعذار مضمون مع وصل الاستلام — الأسبوع الثاني من الغياب غير المبرر'
              : noticeType === 'struck_off'
                ? 'قرار رسمي بالشطب من القوائم الرسمية لتجاوز 32 يوماً غياباً غير مبرر'
                : noticeType === 'warning'
                  ? 'الإشعار الرسمي الثاني بعد أسبوع غياب غير مبرر (7 أيام)'
                  : 'الإشعار الرسمي الأول بعد 3 أيام غياب غير مبرر (يُرسل في اليوم الرابع)'}
          </p>
        </div>
        <div className="border border-slate-300 rounded-md px-3 py-1.5 flex items-center justify-center">
          {codeFormat === 'barcode' ? (
            <BarcodeSvg value={absence.barcode} height={36} width={1.3} fontSize={10} />
          ) : (
            <div className="flex items-center gap-2">
              <QrCodeCanvas value={absence.barcode} size={48} />
              <span className="font-mono text-[10px] font-semibold text-slate-700" dir="ltr">
                {absence.barcode}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Student & Absence Details */}
      <div className="grid grid-cols-2 gap-3 border border-slate-300 rounded-lg p-4 mb-5 text-sm">
        <div>
          <span className="text-slate-500">التلميذ(ة): </span>
          <span className="font-bold">{absence.studentName}</span>
        </div>
        <div>
          <span className="text-slate-500">القسم: </span>
          <span className="font-bold">{absence.className}</span>
        </div>
        <div>
          <span className="text-slate-500">ولي الأمر: </span>
          <span className="font-semibold">{absence.parentName}</span>
        </div>
        <div>
          <span className="text-slate-500">هاتف الولي: </span>
          <span className="font-mono tabular-nums" dir="ltr">
            {absence.parentPhone || 'غير مسجل'}
          </span>
        </div>
        <div>
          <span className="text-slate-500">تاريخ {TYPE_LABELS[absence.type]}: </span>
          <span className="font-mono font-semibold tabular-nums">{absence.date}</span>
        </div>
        <div>
          <span className="text-slate-500">الفترة: </span>
          <span className="font-semibold">{SESSION_LABELS[absence.session]}</span>
        </div>
        <div className="col-span-2 pt-2 border-t border-slate-200">
          <span className="text-slate-500">مجموع الغيابات المسجلة حتى تاريخه: </span>
          <span className="font-bold tabular-nums">{totalAbsences}</span>
        </div>
      </div>

      {/* Message Body */}
      <div className="whitespace-pre-line text-sm leading-7 text-slate-800 border border-slate-200 rounded-lg p-4 bg-slate-50/50 mb-8">
        {message}
      </div>

      {/* Signatures */}
      <div className="grid grid-cols-2 gap-8 mb-8 text-xs font-semibold">
        <div className="text-center">
          <div>مستشار(ة) التربية</div>
          <div className="h-14" />
          <div className="text-slate-400">الإمضاء والختم</div>
        </div>
        <div className="text-center">
          <div>{school.directorName || 'مدير المؤسسة'}</div>
          <div className="h-14" />
          <div className="text-slate-400">الختم والتوقيع</div>
        </div>
      </div>

      {/* Tear-off Return Slip for دفتر المراسلة */}
      <div className="border-t-2 border-dashed border-slate-400 pt-4 mt-4">
        <div className="text-xs font-bold text-slate-900 mb-2">
          قسيمة استلام وتبرير ولي الأمر (تُعاد إلى مكتب مستشار التربية مرفقة بدفتر المراسلة)
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs text-slate-700 mb-3">
          <div>أنا الممضي أسفله السيد(ة): ..........................................</div>
          <div>ولي التلميذ(ة): {absence.studentName} ({absence.className})</div>
          <div className="col-span-2">
            أشهد أنني اطلعت على إشعار {TYPE_LABELS[absence.type]} بتاريخ {absence.date}، وسبب الغياب هو: ........................................................................
          </div>
        </div>
        <div className="flex justify-between text-xs text-slate-600 pt-2">
          <span>حرر بسيدي امحمد بن عودة في: ....../....../2026</span>
          <span>إمضاء ولي الأمر: .........................</span>
        </div>
      </div>
    </div>
  );
}
