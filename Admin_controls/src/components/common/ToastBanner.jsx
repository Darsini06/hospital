import React from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';

export default function ToastBanner({ toast, onDismiss }) {
  if (!toast?.message) return null;
  const isError = toast.type === 'error';

  return (
    <div
      className={`no-print flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm font-medium shadow-sm ${
        isError
          ? 'bg-rose-50 border-rose-200 text-rose-800'
          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
      }`}
    >
      <div className="flex items-center gap-2.5">
        {isError ? (
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
        ) : (
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
        )}
        <span>{toast.message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-black/5"
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
