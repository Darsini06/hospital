import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, Stethoscope, X } from 'lucide-react';
import { validateTreatmentInput } from '../../utils/billingValidators';

export default function TreatmentFormModal({
  isOpen,
  mode = 'create',
  initialTreatment = null,
  prefillName = '',
  onClose,
  onSave,
}) {
  const [treatmentCode, setTreatmentCode] = useState('');
  const [treatmentName, setTreatmentName] = useState('');
  const [fee, setFee] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    if (mode === 'edit' && initialTreatment) {
      setTreatmentCode(initialTreatment.treatmentCode || initialTreatment.treatmentId || '');
      setTreatmentName(initialTreatment.treatmentName || '');
      setFee(String(initialTreatment.fee ?? ''));
      setIsActive(initialTreatment.isActive !== false);
    } else {
      setTreatmentCode('');
      setTreatmentName(prefillName || '');
      setFee('');
      setIsActive(true);
    }
    setErrors({});
    setServerError('');
  }, [isOpen, mode, initialTreatment, prefillName]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setServerError('');
    const validationErrors = validateTreatmentInput({ treatmentCode, treatmentName, fee });
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    try {
      await onSave({
        treatmentCode: treatmentCode.trim(),
        treatmentName: treatmentName.trim(),
        fee: Number(fee),
        isActive,
      });
      onClose();
    } catch (err) {
      setServerError(err.message || 'Unable to save treatment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-clinic-50 text-clinic-700 flex items-center justify-center">
              <Stethoscope className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {mode === 'edit' ? 'Edit Treatment' : 'Add New Treatment'}
              </h2>
              <p className="text-xs text-slate-500">
                Saved treatments automatically populate fees in billing.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="p-5 space-y-4">
            {serverError && (
              <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{serverError}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Customized Treatment ID{' '}
                <span className="font-normal text-slate-400">
                  (Leave blank for auto treatmentname_01)
                </span>
              </label>
              <input
                type="text"
                value={treatmentCode}
                onChange={(e) => {
                  setTreatmentCode(e.target.value);
                  if (errors.treatmentCode) setErrors((p) => ({ ...p, treatmentCode: '' }));
                }}
                placeholder="Auto-generated (e.g. laser_01) or custom ID"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              />
              {errors.treatmentCode && (
                <p className="mt-1 text-xs text-rose-600">{errors.treatmentCode}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Treatment Name *
              </label>
              <input
                type="text"
                value={treatmentName}
                onChange={(e) => {
                  setTreatmentName(e.target.value);
                  if (errors.treatmentName) setErrors((p) => ({ ...p, treatmentName: '' }));
                }}
                placeholder="e.g. Class IV Laser Therapy"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                required
              />
              {errors.treatmentName && (
                <p className="mt-1 text-xs text-rose-600">{errors.treatmentName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Standard Fee (INR) *
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={fee}
                onChange={(e) => {
                  setFee(e.target.value);
                  if (errors.fee) setErrors((p) => ({ ...p, fee: '' }));
                }}
                placeholder="e.g. 1000"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                required
              />
              {errors.fee && <p className="mt-1 text-xs text-rose-600">{errors.fee}</p>}
            </div>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 select-none cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-clinic-700 focus:ring-clinic-700"
              />
              <span>Active (available in New Bill dropdown)</span>
            </label>
          </div>

          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{mode === 'edit' ? 'Update Treatment' : 'Save Treatment'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
