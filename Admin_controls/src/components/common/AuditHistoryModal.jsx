import React from 'react';
import { Clock, History, Monitor, User, X } from 'lucide-react';
import { formatBillDateTime } from '../../utils/billingFormatters';

export default function AuditHistoryModal({
  isOpen,
  title,
  subtitle,
  entries = [],
  onClose,
}) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-clinic-50 text-clinic-700 flex items-center justify-center border border-clinic-200">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{title || 'Update Audit History'}</h2>
              {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Timeline Body */}
        <div className="p-5 overflow-y-auto space-y-3">
          {entries.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No update activity logged yet for this record.
            </div>
          ) : (
            entries.map((entry, idx) => (
              <div
                key={`${entry.timestamp || idx}-${idx}`}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-clinic-100 text-clinic-800 text-xs font-bold">
                    {entry.action || 'Updated'}
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                    <Clock className="w-3.5 h-3.5" />
                    {formatBillDateTime(entry.timestamp)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      <strong className="text-slate-800">Who:</strong>{' '}
                      {entry.actorName || 'Staff'}
                      {entry.actorEmail ? ` (${entry.actorEmail})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      <strong className="text-slate-800">How:</strong>{' '}
                      {entry.channel || 'Clinic Billing Web App'}
                    </span>
                  </div>
                </div>

                {Array.isArray(entry.changes) && entry.changes.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/80">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                      What Changed
                    </div>
                    <ul className="space-y-1">
                      {entry.changes.map((chg, cIdx) => (
                        <li key={cIdx} className="text-xs text-slate-800 flex items-start gap-1.5">
                          <span className="text-clinic-700 font-bold">•</span>
                          <span>{chg}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
