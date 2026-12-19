import { useState } from 'react';
import {
  ArrowUpLeft,
  Check,
  Cloud,
  Copy,
  Minimize2,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { useVoice } from '../contexts/VoiceContext';
import { speakArabicFeedback } from '../lib/voiceAssistant';

const TONE_CLASSES: Record<
  'excellent' | 'good' | 'warn' | 'danger' | 'neutral',
  { box: string; value: string; badge: string }
> = {
  excellent: {
    box: 'from-emerald-50 to-teal-50 border-emerald-300',
    value: 'text-emerald-800',
    badge: 'bg-emerald-600 text-white',
  },
  good: {
    box: 'from-cyan-50 to-teal-50 border-cyan-300',
    value: 'text-teal-900',
    badge: 'bg-teal-700 text-white',
  },
  warn: {
    box: 'from-amber-50 to-yellow-50 border-amber-300',
    value: 'text-amber-900',
    badge: 'bg-amber-600 text-white',
  },
  danger: {
    box: 'from-rose-50 to-orange-50 border-rose-300',
    value: 'text-rose-800',
    badge: 'bg-rose-600 text-white',
  },
  neutral: {
    box: 'from-teal-50/90 to-white border-teal-200',
    value: 'text-teal-950',
    badge: 'bg-teal-800 text-white',
  },
};

export function FloatingVoiceCloud() {
  const {
    cloudResult,
    clearCloudResult,
    isResolvingAI,
    voiceLang,
    navigateFromCloud,
    inspectStudentFromCloud,
  } = useVoice();
  const [minimized, setMinimized] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isResolvingAI && !cloudResult) {
    return (
      <div className="no-print fixed bottom-5 left-5 z-[60] max-w-xs">
        <div className="cloud-floating-card border-2 border-teal-200/90 px-4 py-3 flex items-center gap-2.5 text-xs text-teal-950">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-teal-600 to-cyan-500 text-white flex items-center justify-center shrink-0 animate-pulse">
            <Cloud className="w-4 h-4" />
          </div>
          <div>
            <div className="font-bold">جاري البحث بذكاء في النتائج...</div>
            <div className="text-[11px] text-teal-700">تجهيز السحابة العائمة</div>
          </div>
        </div>
      </div>
    );
  }

  if (!cloudResult) return null;

  const tone = TONE_CLASSES[cloudResult.primaryMetricTone];

  const handleCopy = () => {
    const lines = [
      cloudResult.title,
      cloudResult.subtitle,
      `${cloudResult.primaryMetricLabel}: ${cloudResult.primaryMetricValue}`,
      ...cloudResult.details.map((d) => `${d.label}: ${d.value}`),
    ];
    if (cloudResult.subjectScores?.length) {
      lines.push(
        'النقاط: ' + cloudResult.subjectScores.map((s) => `${s.label} (${s.score || '—'})`).join(' | '),
      );
    }
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  if (minimized) {
    return (
      <div className="no-print fixed bottom-5 left-5 z-[60]">
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="cloud-floating-bubble flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-l from-teal-700 via-teal-600 to-cyan-600 text-white text-xs font-bold border-2 border-white/80 hover:brightness-105 transition"
        >
          <Cloud className="w-4 h-4" />
          <span className="max-w-[160px] truncate">{cloudResult.title}</span>
          <span className="font-mono bg-white/20 px-2 py-0.5 rounded-full text-[11px]">
            {cloudResult.primaryMetricValue}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="no-print fixed bottom-5 left-5 z-[60] w-[calc(100vw-2.5rem)] max-w-[390px]"
      role="status"
      aria-live="polite"
    >
      {/* Subtle decorative cloud puffs behind top corner */}
      <div className="relative">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 right-8 w-16 h-8 rounded-full bg-white/85 blur-[1px] shadow-xs"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 right-20 w-10 h-6 rounded-full bg-cyan-50/90 blur-[1px]"
        />

        <div className="cloud-floating-card relative border-2 border-teal-200/90 backdrop-blur-md p-4 space-y-3 text-xs text-slate-900 max-h-[82vh] overflow-y-auto">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-teal-600 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Cloud className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/90 border border-teal-200 text-teal-800">
                    <Sparkles className="w-2.5 h-2.5 text-teal-600" />
                    {cloudResult.source === 'gemini' ? 'ذكاء اصطناعي Gemini' : 'بحث محلي فوري'}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${tone.badge}`}>
                    {cloudResult.badgeText}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 leading-snug break-words">
                  {cloudResult.title}
                </h3>
                <p className="text-[11px] text-teal-800/80 break-words">
                  {cloudResult.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setMinimized(true)}
                className="p-1.5 rounded-full text-teal-700 hover:bg-white/80"
                title="تصغير السحابة"
                aria-label="تصغير السحابة"
              >
                <Minimize2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={clearCloudResult}
                className="p-1.5 rounded-full text-slate-500 hover:bg-white/80 hover:text-rose-600"
                title="إغلاق السحابة"
                aria-label="إغلاق السحابة"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Primary Highlighted Result */}
          <div className={`rounded-2xl border bg-gradient-to-l ${tone.box} px-3.5 py-2.5 flex items-center justify-between gap-3`}>
            <span className="text-[11px] font-bold text-slate-700">
              {cloudResult.primaryMetricLabel}
            </span>
            <span className={`text-lg font-extrabold font-mono tabular-nums ${tone.value}`} dir="ltr">
              {cloudResult.primaryMetricValue}
            </span>
          </div>

          {/* Details Mini-Grid */}
          {cloudResult.details.length > 0 && (
            <div className="grid grid-cols-2 gap-1.5">
              {cloudResult.details.map((d, idx) => (
                <div
                  key={`${d.label}_${idx}`}
                  className="rounded-xl bg-white/85 border border-teal-100 px-2.5 py-1.5"
                >
                  <div className="text-[10px] text-slate-500">{d.label}</div>
                  <div className="font-bold text-slate-900 truncate tabular-nums">{d.value}</div>
                </div>
              ))}
            </div>
          )}

          {/* Subject Scores Compact Grid */}
          {cloudResult.subjectScores && cloudResult.subjectScores.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-teal-900">تفاصيل نقاط المواد:</div>
              <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                {cloudResult.subjectScores.map((s) => (
                  <div
                    key={s.key}
                    className={`flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] ${
                      s.highlighted
                        ? 'bg-teal-700 text-white border-teal-800 font-bold'
                        : 'bg-white/90 border-teal-100 text-slate-800'
                    }`}
                  >
                    <span className="truncate">{s.label}</span>
                    <span className="font-mono font-bold tabular-nums shrink-0" dir="ltr">
                      {s.score || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Top Students (Class / Subject Analysis) */}
          {cloudResult.topStudents && cloudResult.topStudents.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-teal-900">أعلى النتائج:</div>
              <div className="space-y-1">
                {cloudResult.topStudents.map((stu, i) => (
                  <div
                    key={`${stu.name}_${i}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white/90 border border-teal-100"
                  >
                    <span className="truncate font-semibold text-slate-900">
                      {i + 1}. {stu.name}{' '}
                      <span className="text-[10px] text-teal-700">({stu.className})</span>
                    </span>
                    <span className="font-mono font-bold text-emerald-800 tabular-nums shrink-0">
                      {stu.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Multiple Matching Students Interactive List */}
          {cloudResult.multiMatches && cloudResult.multiMatches.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-teal-900">
                جميع التلاميذ المطابقين ({cloudResult.multiMatches.length}):
              </div>
              <div className="space-y-1.5 max-h-60 overflow-y-auto pl-0.5">
                {cloudResult.multiMatches.map((item) => {
                  const itemTone = TONE_CLASSES[item.tone];
                  return (
                    <button
                      key={item.studentId}
                      type="button"
                      onClick={() =>
                        inspectStudentFromCloud(
                          item.studentId,
                          cloudResult.multiMatchActionKind || 'grade',
                          {
                            term: cloudResult.multiMatchTerm,
                            subjectKey: cloudResult.multiMatchSubjectKey,
                            targetSection: cloudResult.targetSection,
                          },
                        )
                      }
                      className="w-full text-right flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-teal-200 hover:border-teal-500 hover:bg-teal-50/70 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                          <span className="truncate">{item.name}</span>
                          {item.struckOff && (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-700 text-white shrink-0">
                              مشطوب
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-teal-800/80">
                          قسم {item.className}
                          {item.absenceCount > 0 ? ` · ${item.absenceCount} غياب` : ''}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums shrink-0 ${itemTone.value}`}
                        dir="ltr"
                      >
                        {item.primaryValue}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Spoken Query Trace */}
          <div className="text-[10px] text-slate-500 truncate px-1">
            الأمر: &laquo;{cloudResult.spokenQuery}&raquo;
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t border-teal-200/70">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => speakArabicFeedback(cloudResult.spokenSummary, voiceLang)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-teal-200 text-teal-900 text-[11px] font-semibold hover:bg-teal-50"
              >
                <Volume2 className="w-3.5 h-3.5 text-teal-700" />
                <span>قراءة</span>
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-teal-200 text-teal-900 text-[11px] font-semibold hover:bg-teal-50"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-teal-700" />
                )}
                <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
              </button>
            </div>

            {cloudResult.targetSection && (
              <button
                type="button"
                onClick={() => navigateFromCloud(cloudResult.targetSection!, cloudResult.searchQuery)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-l from-teal-700 to-emerald-600 text-white text-[11px] font-bold hover:from-teal-800 hover:to-emerald-700"
              >
                <ArrowUpLeft className="w-3.5 h-3.5" />
                <span>فتح في {cloudResult.targetLabel || 'الخانة'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
