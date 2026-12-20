import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, Stethoscope } from 'lucide-react';
import { formatINR } from '../../utils/billingFormatters';

export default function SearchableTreatmentSelect({
  treatments = [],
  onSelectTreatment,
  onAddNewClick,
  placeholder = 'Search by treatment name or ID (e.g. laser_01)...',
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return treatments.filter((t) => {
      if (!t.isActive) return false;
      if (!q) return true;
      const code = String(t.treatmentCode || t.treatmentId || '').toLowerCase();
      return t.treatmentName.toLowerCase().includes(q) || code.includes(q);
    });
  }, [treatments, query]);

  const handleChoose = (treatment) => {
    onSelectTreatment(treatment);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full pl-10 pr-10 py-2.5 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
        />
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
          aria-label="Toggle treatment list"
        >
          <ChevronDown className="w-4 h-4" />
        </button>
      </div>

      {open && (
        <div className="absolute z-30 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <div className="px-4 py-4 text-center text-sm text-slate-500">
                No active treatments match &ldquo;{query}&rdquo;.
              </div>
            ) : (
              filtered.map((t) => (
                <button
                  key={t.docId || t.treatmentId}
                  type="button"
                  onClick={() => handleChoose(t)}
                  className="w-full px-4 py-2.5 text-left flex items-center justify-between hover:bg-clinic-50 transition"
                >
                  <span className="flex items-center gap-2 text-sm font-medium text-slate-800">
                    <Stethoscope className="w-3.5 h-3.5 text-clinic-700 shrink-0" />
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[11px] font-bold">
                      {t.treatmentCode || t.treatmentId}
                    </span>
                    <span>{t.treatmentName}</span>
                  </span>
                  <span className="text-sm font-bold text-slate-900">{formatINR(t.fee)}</span>
                </button>
              ))
            )}
          </div>

          {onAddNewClick && (
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onAddNewClick(query.trim());
              }}
              className="w-full px-4 py-2.5 bg-clinic-50 hover:bg-clinic-100 border-t border-clinic-200 flex items-center gap-2 text-sm font-semibold text-clinic-800 transition"
            >
              <Plus className="w-4 h-4" />
              <span>
                Add New Treatment{query.trim() ? `: "${query.trim()}"` : ''}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
