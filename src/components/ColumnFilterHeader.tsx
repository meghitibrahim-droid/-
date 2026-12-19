import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { VoiceSearchButton } from './VoiceSearchButton';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Filter,
  Palette,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';

export type ColumnKind =
  | 'text'
  | 'number'
  | 'grade'
  | 'date'
  | 'color_status'
  | 'category';

export type ColorTone = 'green' | 'blue' | 'amber' | 'red' | 'slate';

export type ColumnSortDirection = 'asc' | 'desc' | 'color_asc' | 'color_desc';

export interface TableColumnDef<T> {
  id: string;
  label: string;
  kind: ColumnKind;
  getValue: (row: T) => string | number | null | undefined;
  getColorTone?: (row: T) => ColorTone;
  getFilterLabel?: (row: T) => string;
  colorLabels?: Partial<Record<ColorTone, string>>;
}

export interface TableColumnState {
  sortCol: string | null;
  sortDir: ColumnSortDirection | null;
  filters: Record<string, string[]>;
}

export const EMPTY_TABLE_COLUMN_STATE: TableColumnState = {
  sortCol: null,
  sortDir: null,
  filters: {},
};

const COLLATOR = new Intl.Collator(['ar', 'fr', 'en'], {
  sensitivity: 'base',
  numeric: true,
});

const COLOR_ASC_RANK: Record<ColorTone, number> = {
  green: 0,
  blue: 1,
  amber: 2,
  red: 3,
  slate: 4,
};

const COLOR_DESC_RANK: Record<ColorTone, number> = {
  red: 0,
  amber: 1,
  blue: 2,
  green: 3,
  slate: 4,
};

export const DEFAULT_COLOR_TONE_LABELS: Record<ColorTone, string> = {
  green: 'أخضر (إيجابي / ≥ 10)',
  blue: 'أزرق (محدد / مسجل)',
  amber: 'برتقالي (تنبيه / قيد الانتظار)',
  red: 'أحمر (أقل من 10 / غائب / تنبيه حرج)',
  slate: 'رمادي (فارغ / غير محدد)',
};

const COLOR_DOT_CLASS: Record<ColorTone, string> = {
  green: 'bg-emerald-600',
  blue: 'bg-blue-700',
  amber: 'bg-amber-500',
  red: 'bg-red-600',
  slate: 'bg-slate-400',
};

function parseNumericValue(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const normalized = String(val).trim().replace(',', '.');
  if (!normalized) return null;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function resolveRowColorTone<T>(col: TableColumnDef<T>, row: T): ColorTone {
  if (col.getColorTone) return col.getColorTone(row);
  if (col.kind === 'grade') {
    const num = parseNumericValue(col.getValue(row));
    if (num === null) return 'slate';
    return num >= 10 ? 'green' : 'red';
  }
  const raw = col.getValue(row);
  return raw !== null && raw !== undefined && String(raw).trim() !== '' ? 'blue' : 'slate';
}

function getRowStringValue<T>(col: TableColumnDef<T>, row: T): string {
  const val = col.getValue(row);
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function applyTableColumnControls<T>(
  rows: T[],
  columns: TableColumnDef<T>[],
  state: TableColumnState,
): T[] {
  const colMap = new Map<string, TableColumnDef<T>>();
  for (const c of columns) {
    colMap.set(c.id, c);
  }

  // 1. Apply active column filters
  const activeFilterEntries = Object.entries(state.filters).filter(
    ([colId, selected]) => selected.length > 0 && colMap.has(colId),
  );

  let result =
    activeFilterEntries.length === 0
      ? rows
      : rows.filter((row) => {
          for (const [colId, selectedTokens] of activeFilterEntries) {
            const col = colMap.get(colId);
            if (!col) continue;
            const tone = resolveRowColorTone(col, row);
            const rawStr = getRowStringValue(col, row);
            const displayLabel = col.getFilterLabel ? col.getFilterLabel(row) : rawStr;

            const matchesAny = selectedTokens.some((tok) => {
              if (tok.startsWith('__color:')) {
                const targetTone = tok.slice('__color:'.length) as ColorTone;
                return tone === targetTone;
              }
              if (tok === '__empty') {
                return rawStr === '';
              }
              if (tok === '__nonempty') {
                return rawStr !== '';
              }
              return displayLabel === tok || rawStr === tok;
            });

            if (!matchesAny) return false;
          }
          return true;
        });

  // 2. Apply active column sort
  if (state.sortCol && state.sortDir) {
    const sortColumn = colMap.get(state.sortCol);
    if (sortColumn) {
      const dir = state.sortDir;
      result = [...result].sort((a, b) => {
        if (dir === 'color_asc' || dir === 'color_desc') {
          const rankMap = dir === 'color_asc' ? COLOR_ASC_RANK : COLOR_DESC_RANK;
          const rankA = rankMap[resolveRowColorTone(sortColumn, a)];
          const rankB = rankMap[resolveRowColorTone(sortColumn, b)];
          if (rankA !== rankB) return rankA - rankB;

          // Secondary tie-breaker: numeric if grade/number, otherwise text
          if (sortColumn.kind === 'grade' || sortColumn.kind === 'number') {
            const nA = parseNumericValue(sortColumn.getValue(a));
            const nB = parseNumericValue(sortColumn.getValue(b));
            if (nA !== null && nB !== null && nA !== nB) {
              return dir === 'color_asc' ? nB - nA : nA - nB;
            }
          }
          return COLLATOR.compare(
            getRowStringValue(sortColumn, a),
            getRowStringValue(sortColumn, b),
          );
        }

        if (sortColumn.kind === 'grade' || sortColumn.kind === 'number') {
          const nA = parseNumericValue(sortColumn.getValue(a));
          const nB = parseNumericValue(sortColumn.getValue(b));
          if (nA === null && nB === null) return 0;
          if (nA === null) return 1; // Always push empty/missing values to bottom
          if (nB === null) return -1;
          return dir === 'asc' ? nA - nB : nB - nA;
        }

        const sA = getRowStringValue(sortColumn, a);
        const sB = getRowStringValue(sortColumn, b);
        if (!sA && !sB) return 0;
        if (!sA) return 1;
        if (!sB) return -1;
        const cmp = COLLATOR.compare(sA, sB);
        return dir === 'asc' ? cmp : -cmp;
      });
    }
  }

  return result;
}

export function countActiveColumnControls(state: TableColumnState): number {
  let count = state.sortCol && state.sortDir ? 1 : 0;
  for (const tokens of Object.values(state.filters)) {
    if (tokens.length > 0) count += 1;
  }
  return count;
}

interface ColumnThProps<T> {
  column: TableColumnDef<T>;
  allRows: T[];
  state: TableColumnState;
  onChangeState: (next: TableColumnState) => void;
  className?: string;
  align?: 'right' | 'left' | 'center';
}

export function ColumnTh<T>({
  column,
  allRows,
  state,
  onChangeState,
  className = '',
  align = 'right',
}: ColumnThProps<T>) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [valueQuery, setValueQuery] = useState('');
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const isSorted = state.sortCol === column.id && state.sortDir !== null;
  const activeSortDir = isSorted ? state.sortDir : null;
  const activeFilters = state.filters[column.id] || [];
  const isFiltered = activeFilters.length > 0;
  const hasColorSupport = Boolean(column.getColorTone) || column.kind === 'grade' || column.kind === 'color_status';

  // Compute available color counts & distinct values from allRows
  const { toneCounts, distinctValues, emptyCount, nonEmptyCount } = useMemo(() => {
    const tCounts: Record<ColorTone, number> = {
      green: 0,
      blue: 0,
      amber: 0,
      red: 0,
      slate: 0,
    };
    const vCounts = new Map<string, number>();
    let empties = 0;
    let nonEmpties = 0;

    for (const row of allRows) {
      const tone = resolveRowColorTone(column, row);
      tCounts[tone] += 1;
      const raw = getRowStringValue(column, row);
      if (!raw) {
        empties += 1;
      } else {
        nonEmpties += 1;
      }
      const label = column.getFilterLabel ? column.getFilterLabel(row) : raw;
      if (label) {
        vCounts.set(label, (vCounts.get(label) || 0) + 1);
      }
    }

    const sortedDistinct = Array.from(vCounts.entries()).sort((a, b) =>
      COLLATOR.compare(a[0], b[0]),
    );

    return {
      toneCounts: tCounts,
      distinctValues: sortedDistinct,
      emptyCount: empties,
      nonEmptyCount: nonEmpties,
    };
  }, [allRows, column]);

  const filteredDistinctValues = useMemo(() => {
    const q = valueQuery.trim().toLowerCase();
    const list = !q
      ? distinctValues
      : distinctValues.filter(([val]) => val.toLowerCase().includes(q));
    return list.slice(0, 60);
  }, [distinctValues, valueQuery]);

  const updatePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = 264;
    const menuEstimatedHeight = 380;
    let left = rect.right - menuWidth;
    if (left < 12) left = rect.left;
    if (left + menuWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - menuWidth - 12);
    }
    let top = rect.bottom + 6;
    if (top + menuEstimatedHeight > window.innerHeight - 12) {
      top = Math.max(12, rect.top - menuEstimatedHeight - 6);
    }
    setMenuPos({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleDocMouseDown = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handleDocMouseDown);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handleDocMouseDown);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open]);

  const setSort = (dir: ColumnSortDirection | null) => {
    onChangeState({
      ...state,
      sortCol: dir ? column.id : null,
      sortDir: dir,
    });
  };

  const toggleFilterToken = (token: string) => {
    const current = state.filters[column.id] || [];
    const exists = current.includes(token);
    const nextTokens = exists
      ? current.filter((t) => t !== token)
      : [...current, token];
    const nextFilters = { ...state.filters };
    if (nextTokens.length === 0) {
      delete nextFilters[column.id];
    } else {
      nextFilters[column.id] = nextTokens;
    }
    onChangeState({
      ...state,
      filters: nextFilters,
    });
  };

  const clearThisColumn = () => {
    const nextFilters = { ...state.filters };
    delete nextFilters[column.id];
    onChangeState({
      sortCol: isSorted ? null : state.sortCol,
      sortDir: isSorted ? null : state.sortDir,
      filters: nextFilters,
    });
    setOpen(false);
  };

  const sortOptions: { dir: ColumnSortDirection; label: string }[] = useMemo(() => {
    if (column.kind === 'grade') {
      return [
        { dir: 'desc', label: 'أعلى معدل أولاً (20 → 0)' },
        { dir: 'asc', label: 'أدنى معدل أولاً (0 → 20)' },
        { dir: 'color_asc', label: 'حسب اللون: الأخضر (≥ 10) أولاً' },
        { dir: 'color_desc', label: 'حسب اللون: الأحمر (< 10) أولاً' },
      ];
    }
    if (column.kind === 'number') {
      const base: { dir: ColumnSortDirection; label: string }[] = [
        { dir: 'desc', label: 'من الأكبر إلى الأصغر' },
        { dir: 'asc', label: 'من الأصغر إلى الأكبر' },
      ];
      if (hasColorSupport) {
        base.push(
          { dir: 'color_asc', label: 'حسب اللون: الأخضر أولاً' },
          { dir: 'color_desc', label: 'حسب اللون: الأحمر أولاً' },
        );
      }
      return base;
    }
    if (column.kind === 'date') {
      return [
        { dir: 'desc', label: 'الأحدث أولاً' },
        { dir: 'asc', label: 'الأقدم أولاً' },
      ];
    }
    if (column.kind === 'color_status') {
      return [
        { dir: 'color_asc', label: 'حسب اللون: الأخضر أولاً' },
        { dir: 'color_desc', label: 'حسب اللون: الأحمر / التنبيه أولاً' },
        { dir: 'asc', label: 'أبجدي: من أ إلى ي (A → Z)' },
        { dir: 'desc', label: 'أبجدي: من ي إلى أ (Z → A)' },
      ];
    }
    const textOpts: { dir: ColumnSortDirection; label: string }[] = [
      { dir: 'asc', label: 'من أ إلى ي (A → Z)' },
      { dir: 'desc', label: 'من ي إلى أ (Z → A)' },
    ];
    if (hasColorSupport) {
      textOpts.push(
        { dir: 'color_asc', label: 'حسب اللون: الأخضر أولاً' },
        { dir: 'color_desc', label: 'حسب اللون: الأحمر / التنبيه أولاً' },
      );
    }
    return textOpts;
  }, [column.kind, hasColorSupport]);

  const alignClass =
    align === 'left'
      ? 'justify-end'
      : align === 'center'
        ? 'justify-center'
        : 'justify-start';

  const presentTones = (['green', 'blue', 'amber', 'red', 'slate'] as ColorTone[]).filter(
    (t) => toneCounts[t] > 0,
  );

  return (
    <th className={`py-2.5 px-3 select-none ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`group inline-flex items-center gap-1.5 w-full ${alignClass} px-2 py-1 -mx-2 rounded-lg text-right transition-colors whitespace-nowrap ${
          isSorted || isFiltered || open
            ? 'bg-teal-100/80 text-teal-950 font-bold'
            : 'hover:bg-teal-100/50 text-teal-950'
        }`}
        title={`ترتيب وتصفية عمود: ${column.label}`}
      >
        <span>{column.label}</span>
        <span className="inline-flex items-center gap-0.5 shrink-0">
          {activeSortDir === 'asc' ? (
            <ArrowUp className="w-3.5 h-3.5 text-teal-700" />
          ) : activeSortDir === 'desc' ? (
            <ArrowDown className="w-3.5 h-3.5 text-teal-700" />
          ) : activeSortDir === 'color_asc' || activeSortDir === 'color_desc' ? (
            <Palette className="w-3.5 h-3.5 text-teal-700" />
          ) : (
            <ArrowUpDown className="w-3 h-3 text-teal-600/60 group-hover:text-teal-800" />
          )}
          {isFiltered && <Filter className="w-3 h-3 text-amber-600 fill-amber-500/20" />}
        </span>
      </button>

      {open &&
        menuPos &&
        createPortal(
          <div
            ref={popoverRef}
            dir="rtl"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-50 w-72 max-w-[92vw] bg-white border border-teal-200 rounded-2xl shadow-xl text-xs text-slate-800 overflow-hidden"
          >
            <div className="px-3 py-2.5 bg-teal-50/70 border-b border-teal-100 flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 truncate">{column.label}</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-0.5 text-slate-400 hover:text-slate-700 rounded"
                aria-label="إغلاق القائمة"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-2.5 space-y-3 max-h-[68vh] overflow-y-auto">
              {/* Sort Section */}
              <div>
                <div className="text-[11px] font-semibold text-slate-500 mb-1.5 px-1">
                  ترتيب العمود
                </div>
                <div className="space-y-1">
                  {sortOptions.map((opt) => {
                    const active = activeSortDir === opt.dir;
                    return (
                      <button
                        key={opt.dir}
                        type="button"
                        onClick={() => {
                          setSort(active ? null : opt.dir);
                          setOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-right transition-colors ${
                          active
                            ? 'bg-teal-700 text-white font-semibold'
                            : 'hover:bg-teal-50 text-slate-700'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Filter Section */}
              {hasColorSupport && presentTones.length > 0 && (
                <div className="border-t border-slate-100 pt-2.5">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5 px-1">
                    تصفية حسب اللون والحالة
                  </div>
                  <div className="space-y-1">
                    {presentTones.map((tone) => {
                      const token = `__color:${tone}`;
                      const checked = activeFilters.includes(token);
                      const label =
                        column.colorLabels?.[tone] || DEFAULT_COLOR_TONE_LABELS[tone];
                      return (
                        <button
                          key={tone}
                          type="button"
                          onClick={() => toggleFilterToken(token)}
                          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-right transition-colors ${
                            checked
                              ? 'bg-teal-50 text-teal-950 font-semibold border border-teal-200'
                              : 'hover:bg-teal-50/70 text-slate-700'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${COLOR_DOT_CLASS[tone]}`}
                            />
                            <span className="truncate">{label}</span>
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {toneCounts[tone]}
                            </span>
                            {checked && <Check className="w-3.5 h-3.5 text-teal-700" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Presence Filter */}
              {(emptyCount > 0 || nonEmptyCount > 0) && emptyCount > 0 && (
                <div className="border-t border-slate-100 pt-2.5">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5 px-1">
                    تصفية حسب التوفر
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleFilterToken('__nonempty')}
                      className={`px-2 py-1.5 rounded-lg border text-center tabular-nums transition-colors ${
                        activeFilters.includes('__nonempty')
                          ? 'bg-teal-700 border-teal-700 text-white font-semibold'
                          : 'bg-teal-50/40 border-teal-200/80 text-slate-700 hover:bg-teal-50'
                      }`}
                    >
                      متوفر ({nonEmptyCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleFilterToken('__empty')}
                      className={`px-2 py-1.5 rounded-lg border text-center tabular-nums transition-colors ${
                        activeFilters.includes('__empty')
                          ? 'bg-teal-700 border-teal-700 text-white font-semibold'
                          : 'bg-teal-50/40 border-teal-200/80 text-slate-700 hover:bg-teal-50'
                      }`}
                    >
                      فارغ ({emptyCount})
                    </button>
                  </div>
                </div>
              )}

              {/* Distinct Values Filter (when reasonable cardinality) */}
              {distinctValues.length > 0 && distinctValues.length <= 200 && (
                <div className="border-t border-slate-100 pt-2.5">
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5 px-1">
                    تصفية حسب القيم ({distinctValues.length})
                  </div>
                  {distinctValues.length > 6 && (
                    <div className="relative mb-1.5">
                      <Search className="w-3 h-3 text-teal-600 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={valueQuery}
                        onChange={(e) => setValueQuery(e.target.value)}
                        placeholder="بحث في القيم..."
                        className="w-full pr-7 pl-8 py-1 text-xs border field-aqua"
                      />
                      <VoiceSearchButton
                        allowSmartRoute={false}
                        onTranscript={(txt) => setValueQuery(txt)}
                      />
                    </div>
                  )}
                  <div className="max-h-36 overflow-y-auto space-y-0.5">
                    {filteredDistinctValues.map(([val, cnt]) => {
                      const checked = activeFilters.includes(val);
                      return (
                        <button
                          key={val}
                          type="button"
                          onClick={() => toggleFilterToken(val)}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-right transition-colors ${
                            checked
                              ? 'bg-teal-50 text-teal-950 font-semibold'
                              : 'hover:bg-teal-50/60 text-slate-700'
                          }`}
                        >
                          <span className="truncate">{val}</span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {cnt}
                            </span>
                            {checked && <Check className="w-3 h-3 text-teal-700" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {(isSorted || isFiltered) && (
              <div className="px-2.5 py-2 bg-slate-50 border-t border-slate-200">
                <button
                  type="button"
                  onClick={clearThisColumn}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-semibold hover:bg-slate-100"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>مسح ترتيب وتصفية هذا العمود</span>
                </button>
              </div>
            )}
          </div>,
          document.body,
        )}
    </th>
  );
}

interface TableActiveControlsBarProps<T> {
  columns: TableColumnDef<T>[];
  state: TableColumnState;
  onResetAll: () => void;
}

export function TableActiveControlsBar<T>({
  columns,
  state,
  onResetAll,
}: TableActiveControlsBarProps<T>) {
  const activeCount = countActiveColumnControls(state);
  if (activeCount === 0) return null;

  const sortedCol = state.sortCol
    ? columns.find((c) => c.id === state.sortCol)
    : undefined;

  const sortText =
    state.sortDir === 'asc'
      ? 'تصاعدي'
      : state.sortDir === 'desc'
        ? 'تنازلي'
        : state.sortDir === 'color_asc'
          ? 'الأخضر أولاً'
          : state.sortDir === 'color_desc'
            ? 'الأحمر أولاً'
            : '';

  const filteredCols = Object.entries(state.filters)
    .filter(([, tokens]) => tokens.length > 0)
    .map(([id, tokens]) => {
      const col = columns.find((c) => c.id === id);
      return `${col?.label || id} (${tokens.length})`;
    });

  return (
    <div className="px-4 py-2 bg-teal-50/75 border-b border-teal-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-teal-950">
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="w-3.5 h-3.5 text-teal-700 shrink-0" />
        {sortedCol && sortText && (
          <span className="font-semibold">
            الترتيب: {sortedCol.label} ({sortText})
          </span>
        )}
        {sortedCol && filteredCols.length > 0 && (
          <span className="text-teal-400" aria-hidden="true">
            ·
          </span>
        )}
        {filteredCols.length > 0 && (
          <span>تصفية نشطة: {filteredCols.join('، ')}</span>
        )}
      </div>
      <button
        type="button"
        onClick={onResetAll}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-teal-900 font-semibold hover:bg-teal-100 whitespace-nowrap"
      >
        <RotateCcw className="w-3 h-3" />
        <span>إعادة ضبط الأعمدة</span>
      </button>
    </div>
  );
}
