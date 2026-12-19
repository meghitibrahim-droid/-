import { ArrowUpDown } from 'lucide-react';

export type AlphaSortDirection = 'default' | 'asc' | 'desc';

const ALPHA_COLLATOR = new Intl.Collator(['ar', 'fr', 'en'], {
  sensitivity: 'base',
  numeric: true,
});

export function applyAlphaSort<T>(
  items: T[],
  direction: AlphaSortDirection,
  getText: (item: T) => string,
): T[] {
  if (direction === 'default') return items;
  return [...items].sort((a, b) => {
    const cmp = ALPHA_COLLATOR.compare(getText(a).trim(), getText(b).trim());
    return direction === 'asc' ? cmp : -cmp;
  });
}

interface TableSortSelectProps {
  value: AlphaSortDirection;
  onChange: (next: AlphaSortDirection) => void;
  className?: string;
}

export function TableSortSelect({ value, onChange, className = '' }: TableSortSelectProps) {
  return (
    <div className={`relative inline-flex items-center shrink-0 ${className}`}>
      <ArrowUpDown className="w-3.5 h-3.5 text-teal-700 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as AlphaSortDirection)}
        aria-label="الترتيب الأبجدي للجدول (A - Z / Z - A)"
        className="pr-8 pl-3 py-2 text-xs font-semibold border field-aqua text-teal-950 cursor-pointer"
      >
        <option value="default">الترتيب: الافتراضي</option>
        <option value="asc">من أ إلى ي (A → Z)</option>
        <option value="desc">من ي إلى أ (Z → A)</option>
      </select>
    </div>
  );
}
