import React from 'react';
import { CheckSquare, X } from 'lucide-react';

interface BulkActionBarProps {
  selectedCount: number;
  entityLabel: string;
  onClearSelection: () => void;
  variant?: 'light' | 'dark';
  children: React.ReactNode;
}

export function BulkActionBar({
  selectedCount,
  entityLabel,
  onClearSelection,
  variant = 'light',
  children,
}: BulkActionBarProps) {
  if (selectedCount <= 0) return null;

  const isDark = variant === 'dark';

  return (
    <div
      role="region"
      aria-label={`Bulk actions for ${selectedCount} selected ${entityLabel}`}
      className={`sticky bottom-4 z-30 mx-auto max-w-5xl rounded-2xl border px-4 py-3 shadow-2xl backdrop-blur-md transition-all flex flex-wrap items-center justify-between gap-3 ${
        isDark
          ? 'bg-[#0e162b]/95 border-violet-500/45 text-slate-100'
          : 'bg-slate-900/95 border-slate-700 text-white'
      }`}
    >
      <div className="flex items-center gap-2.5 shrink-0">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/25 border border-violet-400/40 text-xs font-semibold text-violet-100 tabular-nums">
          <CheckSquare className="w-3.5 h-3.5 text-violet-300" />
          <span>{selectedCount}</span>
        </span>
        <span className="text-xs font-medium text-slate-200 whitespace-nowrap">
          {selectedCount === 1 ? `${entityLabel} selected` : `${entityLabel} selected`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">{children}</div>

      <button
        type="button"
        onClick={onClearSelection}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
        <span>Clear Selection</span>
      </button>
    </div>
  );
}
