import { LEVEL_LABELS, type ResultsAnalysisPrintPayload, type SchoolSettings } from '../types/school';

interface ResultsAnalysisPrintSheetProps {
  payload: ResultsAnalysisPrintPayload;
  school: Omit<SchoolSettings, 'updatedBy' | 'updatedAt'>;
}

export function ResultsAnalysisPrintSheet({ payload, school }: ResultsAnalysisPrintSheetProps) {
  const fmt = (n: number | null, suffix = '') =>
    n === null ? '—' : `${n.toFixed(2)}${suffix}`;

  return (
    <div className="bg-white text-slate-900 p-4 text-[11px] leading-relaxed" dir="rtl">
      {/* Official Algerian Header */}
      <div className="text-center border-b-2 border-teal-800 pb-3 mb-4">
        <div className="text-xs font-bold">الجمهورية الجزائرية الديمقراطية الشعبية</div>
        <div className="text-xs font-semibold">وزارة التربية الوطنية</div>
        <div className="flex items-center justify-between text-[10px] mt-2 text-slate-700">
          <div className="text-right">
            <div>مديرية التربية لولاية {school.wilaya}</div>
            <div className="font-bold">{school.schoolName}</div>
            <div>بلدية {school.municipality}</div>
          </div>
          <div className="text-left">
            <div>السنة الدراسية: {school.academicYear}</div>
            <div>تاريخ الطبع: {new Date().toLocaleDateString('ar-DZ')}</div>
          </div>
        </div>
        <h1 className="text-base font-bold text-teal-900 mt-3">{payload.title}</h1>
        <p className="text-[10px] text-slate-600 mt-0.5">
          {payload.termLabel} · {payload.scopeLabel}
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-4 gap-2 mb-4 print-break-inside-avoid">
        <div className="border border-slate-300 p-2 text-center">
          <div className="text-[9px] text-slate-600">التلاميذ المقيمون</div>
          <div className="text-sm font-bold tabular-nums">
            {payload.kpis.evaluatedCount} / {payload.kpis.totalStudents}
          </div>
        </div>
        <div className="border border-slate-300 p-2 text-center">
          <div className="text-[9px] text-slate-600">المعدل العام</div>
          <div className="text-sm font-bold font-mono tabular-nums" dir="ltr">
            {fmt(payload.kpis.overallAverage)}
          </div>
        </div>
        <div className="border border-slate-300 p-2 text-center">
          <div className="text-[9px] text-slate-600">نسبة النجاح (≥ 10)</div>
          <div className="text-sm font-bold tabular-nums">
            {payload.kpis.passRate === null ? '—' : `${payload.kpis.passRate.toFixed(1)}%`} ({payload.kpis.passCount})
          </div>
        </div>
        <div className="border border-slate-300 p-2 text-center">
          <div className="text-[9px] text-slate-600">التميز (≥14) / التعثر (&lt;8)</div>
          <div className="text-sm font-bold tabular-nums">
            {payload.kpis.excellenceCount} / {payload.kpis.strugglingCount}
          </div>
        </div>
      </div>

      {/* Classes Summary Table */}
      {payload.classes.length > 0 && (
        <div className="mb-4 print-break-inside-avoid">
          <h2 className="text-xs font-bold text-teal-950 mb-1.5">أولاً: تحليل النتائج حسب الأقسام</h2>
          <table className="w-full border-collapse text-right text-[10px]">
            <thead>
              <tr className="bg-teal-50">
                <th className="border border-slate-300 p-1.5">#</th>
                <th className="border border-slate-300 p-1.5">القسم</th>
                <th className="border border-slate-300 p-1.5">المستوى</th>
                <th className="border border-slate-300 p-1.5">التعداد</th>
                <th className="border border-slate-300 p-1.5">المتوسط</th>
                <th className="border border-slate-300 p-1.5">أعلى</th>
                <th className="border border-slate-300 p-1.5">أدنى</th>
                <th className="border border-slate-300 p-1.5">الناجحون</th>
                <th className="border border-slate-300 p-1.5">نسبة النجاح</th>
                <th className="border border-slate-300 p-1.5">التميز ≥14</th>
                <th className="border border-slate-300 p-1.5">التعثر &lt;8</th>
              </tr>
            </thead>
            <tbody>
              {payload.classes.map((cls, i) => (
                <tr key={cls.className}>
                  <td className="border border-slate-300 p-1 tabular-nums">{i + 1}</td>
                  <td className="border border-slate-300 p-1 font-bold">{cls.className}</td>
                  <td className="border border-slate-300 p-1">{LEVEL_LABELS[cls.level]}</td>
                  <td className="border border-slate-300 p-1 tabular-nums">
                    {cls.evaluatedCount} / {cls.totalStudents}
                  </td>
                  <td className="border border-slate-300 p-1 font-mono tabular-nums font-bold" dir="ltr">
                    {fmt(cls.average)}
                  </td>
                  <td className="border border-slate-300 p-1 font-mono tabular-nums" dir="ltr">
                    {fmt(cls.highest)}
                  </td>
                  <td className="border border-slate-300 p-1 font-mono tabular-nums" dir="ltr">
                    {fmt(cls.lowest)}
                  </td>
                  <td className="border border-slate-300 p-1 tabular-nums">{cls.passCount}</td>
                  <td className="border border-slate-300 p-1 tabular-nums font-semibold">
                    {cls.passRate === null ? '—' : `${cls.passRate.toFixed(1)}%`}
                  </td>
                  <td className="border border-slate-300 p-1 tabular-nums">{cls.excellenceCount}</td>
                  <td className="border border-slate-300 p-1 tabular-nums">{cls.strugglingCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Subjects Summary Table */}
      {payload.subjects.some((s) => s.evaluatedCount > 0) && (
        <div className="mb-4 print-break-inside-avoid">
          <h2 className="text-xs font-bold text-teal-950 mb-1.5">ثانياً: تحليل النتائج حسب المواد</h2>
          <table className="w-full border-collapse text-right text-[10px]">
            <thead>
              <tr className="bg-teal-50">
                <th className="border border-slate-300 p-1.5">#</th>
                <th className="border border-slate-300 p-1.5">المادة</th>
                <th className="border border-slate-300 p-1.5">المقيمون</th>
                <th className="border border-slate-300 p-1.5">المتوسط</th>
                <th className="border border-slate-300 p-1.5">أعلى نقطة</th>
                <th className="border border-slate-300 p-1.5">أدنى نقطة</th>
                <th className="border border-slate-300 p-1.5">الناجحون</th>
                <th className="border border-slate-300 p-1.5">نسبة النجاح</th>
                <th className="border border-slate-300 p-1.5">دون 10</th>
              </tr>
            </thead>
            <tbody>
              {payload.subjects
                .filter((s) => s.evaluatedCount > 0)
                .map((s, i) => (
                  <tr key={s.subject.key}>
                    <td className="border border-slate-300 p-1 tabular-nums">{i + 1}</td>
                    <td className="border border-slate-300 p-1 font-bold">{s.subject.label}</td>
                    <td className="border border-slate-300 p-1 tabular-nums">{s.evaluatedCount}</td>
                    <td className="border border-slate-300 p-1 font-mono tabular-nums font-bold" dir="ltr">
                      {fmt(s.average)}
                    </td>
                    <td className="border border-slate-300 p-1 font-mono tabular-nums" dir="ltr">
                      {fmt(s.highest)}
                    </td>
                    <td className="border border-slate-300 p-1 font-mono tabular-nums" dir="ltr">
                      {fmt(s.lowest)}
                    </td>
                    <td className="border border-slate-300 p-1 tabular-nums">{s.passCount}</td>
                    <td className="border border-slate-300 p-1 tabular-nums font-semibold">
                      {s.passRate === null ? '—' : `${s.passRate.toFixed(1)}%`}
                    </td>
                    <td className="border border-slate-300 p-1 tabular-nums">{s.failCount}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Ranked Student List */}
      {payload.students.length > 0 && (
        <div className="mb-4">
          <h2 className="text-xs font-bold text-teal-950 mb-1.5">
            ثالثاً: قائمة التلاميذ المصنفة ({payload.students.length} تلميذ)
          </h2>
          <table className="w-full border-collapse text-right text-[9.5px]">
            <thead>
              <tr className="bg-teal-50">
                <th className="border border-slate-300 p-1">الرتبة</th>
                <th className="border border-slate-300 p-1">اللقب والاسم</th>
                <th className="border border-slate-300 p-1">القسم</th>
                <th className="border border-slate-300 p-1">رقم التعريف</th>
                <th className="border border-slate-300 p-1">{payload.students[0]?.scoreLabel || 'المعدل'}</th>
                <th className="border border-slate-300 p-1">معدل المواد</th>
                <th className="border border-slate-300 p-1">الغيابات</th>
                <th className="border border-slate-300 p-1">التقدير والملاحظة</th>
              </tr>
            </thead>
            <tbody>
              {payload.students.map((stu) => (
                <tr key={`${stu.nationalId}-${stu.rank}`} className="print-break-inside-avoid">
                  <td className="border border-slate-300 p-1 tabular-nums text-center">
                    {stu.rank}
                  </td>
                  <td className="border border-slate-300 p-1 font-semibold">{stu.fullName}</td>
                  <td className="border border-slate-300 p-1">{stu.className}</td>
                  <td className="border border-slate-300 p-1 font-mono tabular-nums" dir="ltr">
                    {stu.nationalId}
                  </td>
                  <td className="border border-slate-300 p-1 font-mono tabular-nums font-bold text-center" dir="ltr">
                    {fmt(stu.scoreValue)}
                  </td>
                  <td className="border border-slate-300 p-1 font-mono tabular-nums text-center" dir="ltr">
                    {fmt(stu.subjectAverage)}
                  </td>
                  <td className="border border-slate-300 p-1 tabular-nums text-center">
                    {stu.absenceCount}
                  </td>
                  <td className="border border-slate-300 p-1">{stu.appreciation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Official Footer Signatures */}
      <div className="grid grid-cols-3 gap-6 pt-4 mt-4 border-t border-slate-300 text-center text-[10px] font-semibold print-break-inside-avoid">
        <div>
          <div>مستشار التربية / التوجيه</div>
          <div className="h-10" />
        </div>
        <div>
          <div>الناظر / رئيس المجلس البيداغوجي</div>
          <div className="h-10" />
        </div>
        <div>
          <div>مدير المؤسسة</div>
          <div className="text-[9px] font-normal text-slate-600">{school.directorName}</div>
          <div className="h-8" />
        </div>
      </div>
    </div>
  );
}
