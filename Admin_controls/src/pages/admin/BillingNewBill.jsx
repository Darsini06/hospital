import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  FilePlus2,
  Loader2,
  Lock,
  Plus,
  Printer,
  Search,
  Stethoscope,
  Trash2,
  User,
  UserCheck,
  UserSearch,
} from 'lucide-react';
import { useBillingAuth as useAuth } from '../../hooks/useBillingAuth';
import { DOCTOR_SUGGESTIONS, PAYMENT_MODES } from '../../constants/billing';
import { createTreatment, getTreatments } from '../../services/treatmentService';
import {
  createPatientBill,
  listKnownPatients,
  searchPatientsByPhone,
} from '../../services/billService';
import {
  formatBillDateTime,
  formatINR,
  sanitizePhoneInput,
} from '../../utils/billingFormatters';
import {
  calculateBillTotals,
  validateBillInput,
  validateBillPatientStep,
  validateBillTreatmentsStep,
} from '../../utils/billingValidators';
import SearchableTreatmentSelect from '../../components/billing/SearchableTreatmentSelect';
import TreatmentFormModal from '../../components/billing/TreatmentFormModal';
import InvoicePrintView from '../../components/billing/InvoicePrintView';
import ToastBanner from '../../components/common/ToastBanner';

function createRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

function getStatusPillClasses(status) {
  if (status === 'Paid') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'Partially Paid') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

const WIZARD_STEPS = [
  { id: 1, title: 'Patient & Bill Details', icon: User },
  { id: 2, title: 'Treatments & Charges', icon: Stethoscope },
  { id: 3, title: 'Payment & Generate', icon: CreditCard },
];

export default function CreateBillPage() {
  const { user } = useAuth();
  const canApplyDiscount = Boolean(user?.permissions?.canApplyDiscount);

  const [step, setStep] = useState(1);
  const [treatments, setTreatments] = useState([]);
  const [treatmentsLoading, setTreatmentsLoading] = useState(true);

  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [patientPhone, setPatientPhone] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [items, setItems] = useState([]);
  const [discount, setDiscount] = useState('0');
  const [amountPaidInput, setAmountPaidInput] = useState('');
  const [amountPaidTouched, setAmountPaidTouched] = useState(false);
  const [paymentMode, setPaymentMode] = useState(PAYMENT_MODES[0]);
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');

  // Patient lookup by phone (live type-ahead suggestions while typing)
  const [knownPatients, setKnownPatients] = useState([]);
  const [patientMatches, setPatientMatches] = useState([]);
  const [searchingPatient, setSearchingPatient] = useState(false);
  const [searchAttempted, setSearchAttempted] = useState(false);
  const [selectedMatchPhone, setSelectedMatchPhone] = useState('');

  const [clientRequestId, setClientRequestId] = useState(createRequestId);
  const [errors, setErrors] = useState({});
  const [generating, setGenerating] = useState(false);
  const [generatedBill, setGeneratedBill] = useState(null);
  const [toast, setToast] = useState(null);

  // Add New Treatment inline modal from billing screen
  const [treatmentModal, setTreatmentModal] = useState({ open: false, prefillName: '' });

  const loadTreatments = async () => {
    setTreatmentsLoading(true);
    try {
      const list = await getTreatments({ activeOnly: false });
      setTreatments(list);
    } catch (err) {
      setToast({
        type: 'error',
        message: err?.message || 'Unable to load treatments from Firestore.',
      });
    } finally {
      setTreatmentsLoading(false);
    }
  };

  useEffect(() => {
    loadTreatments();
    listKnownPatients()
      .then((list) => setKnownPatients(list || []))
      .catch(() => { });
  }, []);

  const rawComputed = useMemo(() => {
    return calculateBillTotals(
      items,
      canApplyDiscount ? discount : 0,
      amountPaidTouched ? amountPaidInput : null
    );
  }, [items, discount, canApplyDiscount, amountPaidTouched, amountPaidInput]);

  const displayedAmountPaid = amountPaidTouched
    ? amountPaidInput
    : String(rawComputed.totalAmount);

  const isDigitalMode = paymentMode === 'UPI' || paymentMode === 'Debit/Credit Card';

  // Instant live phone suggestions while typing until digits stop matching
  useEffect(() => {
    const digits = String(patientPhone || '').replace(/\D/g, '');
    if (!digits) {
      setPatientMatches([]);
      setSearchAttempted(false);
      setSelectedMatchPhone('');
      return;
    }

    if (selectedMatchPhone && digits === selectedMatchPhone) {
      setPatientMatches([]);
      return;
    }

    if (knownPatients.length > 0) {
      const matched = knownPatients
        .filter((p) => p.phoneDigits.startsWith(digits) || p.phoneDigits.includes(digits))
        .sort((a, b) => {
          const aStarts = a.phoneDigits.startsWith(digits) ? 0 : 1;
          const bStarts = b.phoneDigits.startsWith(digits) ? 0 : 1;
          return aStarts - bStarts;
        })
        .slice(0, 8);
      setPatientMatches(matched);
      setSearchAttempted(true);
      return;
    }

    const timer = setTimeout(async () => {
      setSearchingPatient(true);
      try {
        const found = await searchPatientsByPhone(patientPhone);
        setPatientMatches(found);
        setSearchAttempted(true);
      } catch {
        // fail quietly on background lookup
      } finally {
        setSearchingPatient(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [patientPhone, knownPatients, selectedMatchPhone]);

  const handleManualPatientSearch = async () => {
    const digits = String(patientPhone || '').replace(/\D/g, '');
    if (!digits) {
      setToast({
        type: 'error',
        message: 'Enter digits of the phone number to search existing patients.',
      });
      return;
    }
    setSelectedMatchPhone('');
    setSearchingPatient(true);
    try {
      const found = await searchPatientsByPhone(patientPhone);
      setPatientMatches(found);
      setSearchAttempted(true);
      if (found.length === 1 && digits.length === 10) {
        handleApplyPatientMatch(found[0]);
      }
    } catch (err) {
      setToast({ type: 'error', message: err?.message || 'Patient lookup failed.' });
    } finally {
      setSearchingPatient(false);
    }
  };

  const handleApplyPatientMatch = (match) => {
    const cleanDigits = String(match.patientPhone || '').replace(/\D/g, '').slice(-10);
    setSelectedMatchPhone(cleanDigits);
    setPatientName(match.patientName || '');
    setPatientPhone(cleanDigits || match.patientPhone || patientPhone);
    if (match.patientAge) setPatientAge(String(match.patientAge));
    if (match.doctorName) setDoctorName(match.doctorName);
    setPatientMatches([]);
    setSearchAttempted(false);
    setErrors((p) => ({
      ...p,
      patientName: '',
      patientPhone: '',
      patientAge: '',
    }));
    setToast({
      type: 'success',
      message: `Loaded existing patient details for "${match.patientName}".`,
    });
  };

  const handleSelectTreatment = (treatment) => {
    const tId = treatment.treatmentCode || treatment.treatmentId;
    setItems((prev) => {
      const existingIndex = prev.findIndex(
        (i) => (i.treatmentCode || i.treatmentId) === tId
      );
      if (existingIndex >= 0) {
        return prev.map((item, idx) =>
          idx === existingIndex ? { ...item, quantity: (Number(item.quantity) || 1) + 1 } : item
        );
      }
      return [
        ...prev,
        {
          treatmentId: tId,
          treatmentCode: tId,
          treatmentName: treatment.treatmentName,
          fee: Number(treatment.fee) || 0,
          originalFee: Number(treatment.fee) || 0,
          quantity: 1,
        },
      ];
    });
    if (errors.treatments) setErrors((p) => ({ ...p, treatments: '' }));
  };

  const handleQuantityChange = (index, rawVal) => {
    const qty = Math.max(1, parseInt(rawVal, 10) || 1);
    setItems((prev) => prev.map((item, idx) => (idx === index ? { ...item, quantity: qty } : item)));
  };

  const handleRemoveItem = (index) => {
    setItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleCreateTreatmentInline = async (payload) => {
    const created = await createTreatment(
      { ...payload, channel: 'New Bill · Inline Add' },
      user
    );
    setTreatments((prev) =>
      [...prev, created].sort((a, b) => a.treatmentName.localeCompare(b.treatmentName))
    );
    if (created.isActive) {
      handleSelectTreatment(created);
    }
    setToast({
      type: 'success',
      message: `Added ${created.treatmentCode} ("${created.treatmentName}" · ${formatINR(created.fee)}) and inserted into bill.`,
    });
  };

  // Step Navigation
  const handleNextFromStep1 = () => {
    const stepErrors = validateBillPatientStep({
      patientName,
      patientPhone,
      patientAge,
    });
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      setToast({ type: 'error', message: Object.values(stepErrors)[0] });
      return;
    }
    setErrors({});
    setToast(null);
    setStep(2);
  };

  const handleNextFromStep2 = () => {
    const stepErrors = validateBillTreatmentsStep(items);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      setToast({ type: 'error', message: Object.values(stepErrors)[0] });
      return;
    }
    setErrors({});
    setToast(null);
    setStep(3);
  };

  const handleStepClick = (targetStep) => {
    if (targetStep === step) return;
    if (targetStep < step) {
      setStep(targetStep);
      return;
    }
    if (targetStep === 2) handleNextFromStep1();
    if (targetStep === 3) {
      const e1 = validateBillPatientStep({
        patientName,
        patientPhone,
        patientAge,
      });
      if (Object.keys(e1).length > 0) {
        setStep(1);
        setErrors(e1);
        setToast({ type: 'error', message: Object.values(e1)[0] });
        return;
      }
      const e2 = validateBillTreatmentsStep(items);
      if (Object.keys(e2).length > 0) {
        setStep(2);
        setErrors(e2);
        setToast({ type: 'error', message: Object.values(e2)[0] });
        return;
      }
      setStep(3);
    }
  };

  const handleGenerateBillDirect = async (e) => {
    e.preventDefault();
    if (generatedBill || generating) return;

    const paidValue = amountPaidTouched
      ? amountPaidInput === ''
        ? 0
        : Number(amountPaidInput)
      : rawComputed.totalAmount;

    const validationErrors = validateBillInput({
      patientName,
      patientPhone,
      patientAge,
      billerId: user?.uid,
      billerName: user?.name,
      treatments: items,
      discount: canApplyDiscount ? discount : 0,
      amountPaid: paidValue,
      paymentMode,
      paymentStatus: rawComputed.paymentStatus,
      canApplyDiscount,
    });

    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setToast({
        type: 'error',
        message: Object.values(validationErrors)[0],
      });
      return;
    }

    setErrors({});
    setGenerating(true);
    try {
      // Current timestamp automatically captured at bill generation time; saved internally in Firestore
      const created = await createPatientBill(
        {
          clientRequestId,
          patientName,
          patientPhone,
          patientAge,
          doctorName,
          treatments: items,
          discount: canApplyDiscount ? Number(discount) || 0 : 0,
          amountPaid: paidValue,
          paymentMode,
          paymentReference: isDigitalMode ? paymentReference : '',
          paymentStatus: rawComputed.paymentStatus,
          notes,
        },
        user
      );
      setGeneratedBill(created);
      setToast({
        type: 'success',
        message: `Bill ${created.billNumber} generated!`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err?.message || 'Failed to generate bill.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleResetNewBill = () => {
    setStep(1);
    setPatientName('');
    setPatientAge('');
    setPatientPhone('');
    setDoctorName('');
    setItems([]);
    setDiscount('0');
    setAmountPaidInput('');
    setAmountPaidTouched(false);
    setPaymentMode(PAYMENT_MODES[0]);
    setPaymentReference('');
    setNotes('');
    setPatientMatches([]);
    setSearchAttempted(false);
    setSelectedMatchPhone('');
    setErrors({});
    setGeneratedBill(null);
    setClientRequestId(createRequestId());
    setToast(null);
    listKnownPatients()
      .then((list) => setKnownPatients(list || []))
      .catch(() => { });
  };

  if (generatedBill) {
    return (
      <div className="space-y-4">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
          <button
            type="button"
            onClick={handleResetNewBill}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-clinic-300 bg-clinic-50 hover:bg-clinic-100 text-clinic-800 text-sm font-semibold"
          >
            <FilePlus2 className="w-4 h-4" />
            New Bill
          </button>
        </div>

        <InvoicePrintView
          bill={generatedBill}
          onBillUpdated={(updated) => setGeneratedBill(updated)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">New Bill</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Step {step} of 3 · {WIZARD_STEPS[step - 1].title}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 shadow-xs">
          <UserCheck className="w-4 h-4 text-clinic-700" />
          <span>Biller: {user?.name}</span>
        </div>
      </div>

      {/* 3-Step Wizard Stepper */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 shadow-xs">
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          {WIZARD_STEPS.map((s) => {
            const Icon = s.icon;
            const isActive = step === s.id;
            const isDone = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => handleStepClick(s.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left transition ${isActive
                  ? 'bg-clinic-50 border-clinic-300 text-clinic-900 shadow-xs'
                  : isDone
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                  }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${isActive
                    ? 'bg-clinic-700 text-white'
                    : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-600'
                    }`}
                >
                  {isDone ? <CheckCircle2 className="w-4 h-4" /> : <Icon className="w-3.5 h-3.5" />}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                    Step {s.id}
                  </div>
                  <div className="text-xs sm:text-sm font-bold truncate">{s.title}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 1: Patient & Bill Details */}
      {step === 1 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-slate-900 text-base">
              1. Patient &amp; Bill Details
            </h2>
            <span className="text-xs text-slate-400">
              Bill date &amp; time will be recorded automatically upon generation.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Patient Phone Number + Lookup */}
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Patient Phone Number *{' '}
                <span className="font-normal text-slate-400">
                  (Search existing patient records by phone)
                </span>
              </label>
              <div className="flex gap-2">
                <input
                  type="tel"
                  value={patientPhone}
                  onChange={(e) => {
                    setSelectedMatchPhone('');
                    setPatientPhone(sanitizePhoneInput(e.target.value));
                    if (errors.patientPhone) setErrors((p) => ({ ...p, patientPhone: '' }));
                  }}
                  placeholder="Enter 10-digit mobile number"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                  required
                />
                <button
                  type="button"
                  onClick={handleManualPatientSearch}
                  disabled={searchingPatient}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-clinic-50 hover:border-clinic-300 text-slate-700 text-xs font-semibold transition shrink-0"
                >
                  {searchingPatient ? (
                    <Loader2 className="w-4 h-4 animate-spin text-clinic-700" />
                  ) : (
                    <Search className="w-4 h-4 text-clinic-700" />
                  )}
                  <span>Find Patient</span>
                </button>
              </div>
              {errors.patientPhone && (
                <p className="mt-1 text-xs text-rose-600">{errors.patientPhone}</p>
              )}

              {patientMatches.length > 0 && (
                <div className="mt-2 rounded-xl border border-clinic-200 bg-clinic-50/70 p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-clinic-800 px-1">
                    <span className="inline-flex items-center gap-1">
                      <UserSearch className="w-3.5 h-3.5" />
                      Existing Patient Record(s) Found — Click to Autofill:
                    </span>
                    <button
                      type="button"
                      onClick={() => setPatientMatches([])}
                      className="text-slate-500 hover:text-slate-800"
                    >
                      Dismiss
                    </button>
                  </div>
                  {patientMatches.map((m, idx) => (
                    <button
                      key={`${m.patientPhone}-${idx}`}
                      type="button"
                      onClick={() => handleApplyPatientMatch(m)}
                      className="w-full text-left px-3 py-2 rounded-lg bg-white hover:bg-clinic-100/60 border border-clinic-100 flex flex-wrap items-center justify-between gap-2 text-xs transition"
                    >
                      <span>
                        <strong className="text-slate-900">
                          {m.patientName}
                          {m.patientAge ? ` (${m.patientAge})` : ''}
                        </strong>{' '}
                        · <span className="text-slate-600">{m.patientPhone}</span>
                      </span>
                      <span className="text-[11px] font-semibold text-clinic-700">
                        {m.lastBillNumber
                          ? `Last: ${m.lastBillNumber}`
                          : m.lastVisitDate
                            ? `Visited ${formatBillDateTime(m.lastVisitDate)}`
                            : 'Autofill'}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {searchAttempted && !searchingPatient && patientMatches.length === 0 && (
                <p className="mt-1 text-[11px] text-slate-400">
                  No prior billing record found for this phone number — enter patient details below.
                </p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Patient Name *
              </label>
              <input
                type="text"
                value={patientName}
                onChange={(e) => {
                  setPatientName(e.target.value);
                  if (errors.patientName) setErrors((p) => ({ ...p, patientName: '' }));
                }}
                placeholder="Enter patient full name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                required
              />
              {errors.patientName && (
                <p className="mt-1 text-xs text-rose-600">{errors.patientName}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Patient Age (Years) *
              </label>
              <input
                type="number"
                min="1"
                max="120"
                step="1"
                value={patientAge}
                onChange={(e) => {
                  setPatientAge(e.target.value);
                  if (errors.patientAge) setErrors((p) => ({ ...p, patientAge: '' }));
                }}
                placeholder="e.g. 34"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                required
              />
              {errors.patientAge && (
                <p className="mt-1 text-xs text-rose-600">{errors.patientAge}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Doctor Name (Optional)
              </label>
              <input
                type="text"
                list="clinic-doctor-suggestions"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="e.g. Dr. Abdul Cader"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              />
              <datalist id="clinic-doctor-suggestions">
                {DOCTOR_SUGGESTIONS.map((doc) => (
                  <option key={doc} value={doc} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Biller Name (Auto-Fetched)
              </label>
              <input
                type="text"
                value={`${user?.name || ''} (${user?.email || user?.uid || ''})`}
                readOnly
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-slate-600 text-sm cursor-not-allowed"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-end">
            <button
              type="button"
              onClick={handleNextFromStep1}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold shadow-sm"
            >
              <span>Next: Treatments</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Treatments & Charges (Read-Only Unit Fees) */}
      {step === 2 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h2 className="font-bold text-slate-900 text-base">
                2. Treatments &amp; Charges
              </h2>
              <p className="text-xs text-slate-500">
                Patient: <strong>{patientName} ({patientAge})</strong> · {patientPhone}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTreatmentModal({ open: true, prefillName: '' })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-clinic-50 hover:bg-clinic-100 text-clinic-800 text-xs font-semibold border border-clinic-200"
            >
              <Plus className="w-3.5 h-3.5" />
              Add New Treatment
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Select Treatment (Unit Fee Auto-Populated &amp; Locked)
            </label>
            {treatmentsLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                <Loader2 className="w-4 h-4 animate-spin text-clinic-700" />
                Loading treatments catalog...
              </div>
            ) : (
              <SearchableTreatmentSelect
                treatments={treatments}
                onSelectTreatment={handleSelectTreatment}
                onAddNewClick={(typedName) =>
                  setTreatmentModal({ open: true, prefillName: typedName })
                }
              />
            )}
            {errors.treatments && (
              <p className="mt-1.5 text-xs text-rose-600 font-medium">{errors.treatments}</p>
            )}
          </div>

          {items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
              No treatments added yet. Search and select a treatment above to add it to this bill.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3">Treatment</th>
                    <th className="py-2.5 pr-3 text-right">Unit Fee</th>
                    <th className="py-2.5 pr-3 text-center w-24">Qty</th>
                    <th className="py-2.5 pr-3 text-right">Line Total</th>
                    <th className="py-2.5 text-right w-14">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rawComputed.items.map((item, idx) => (
                    <tr key={`${item.treatmentId}-${idx}`}>
                      <td className="py-3 pr-3">
                        <div className="font-semibold text-slate-900">{item.treatmentName}</div>
                        {item.treatmentCode && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-bold">
                            {item.treatmentCode}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pr-3 text-right font-semibold text-slate-700">
                        {formatINR(item.fee)}
                      </td>
                      <td className="py-3 pr-3 text-center">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          value={item.quantity}
                          onChange={(e) => handleQuantityChange(idx, e.target.value)}
                          className="w-20 text-center px-2 py-1.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                        />
                      </td>
                      <td className="py-3 pr-3 text-right font-bold text-slate-900">
                        {formatINR(item.lineTotal)}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveItem(idx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="Remove treatment item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between text-sm">
                <span className="text-slate-600 font-medium">
                  Subtotal ({items.length} treatment{items.length === 1 ? '' : 's'})
                </span>
                <span className="text-lg font-extrabold text-clinic-800">
                  {formatINR(rawComputed.subtotal)}
                </span>
              </div>
            </div>
          )}

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Previous: Patient Details</span>
            </button>
            <button
              type="button"
              onClick={handleNextFromStep2}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold shadow-sm"
            >
              <span>Next: Payment</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Payment & Generate Bill */}
      {step === 3 && (
        <form onSubmit={handleGenerateBillDirect} noValidate className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Summary Preview of Step 1 & Step 2 */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
            <div className="border-b border-slate-100 pb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900 text-base">
                Bill Review
              </h2>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="text-xs font-semibold text-clinic-700 hover:underline"
              >
                Edit Treatments
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
              <div>
                <div className="text-slate-400 font-bold uppercase text-[10px]">Patient</div>
                <div className="font-bold text-slate-900 text-sm mt-0.5">
                  {patientName} ({patientAge})
                </div>
                <div className="text-slate-600">{patientPhone}</div>
              </div>
              <div>
                <div className="text-slate-400 font-bold uppercase text-[10px]">Clinical Info</div>
                <div className="text-slate-700 mt-0.5">
                  Biller: <strong className="text-slate-900">{user?.name}</strong>
                </div>
                {doctorName && (
                  <div className="text-slate-700">
                    Doctor: <strong className="text-slate-900">{doctorName}</strong>
                  </div>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-3">Treatment</th>
                    <th className="py-2 pr-3 text-right">Fee</th>
                    <th className="py-2 pr-3 text-center">Qty</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rawComputed.items.map((item, idx) => (
                    <tr key={`${item.treatmentId}-${idx}`}>
                      <td className="py-2.5 pr-3 font-medium text-slate-900">{item.treatmentName}</td>
                      <td className="py-2.5 pr-3 text-right text-slate-600">{formatINR(item.fee)}</td>
                      <td className="py-2.5 pr-3 text-center">{item.quantity}</td>
                      <td className="py-2.5 text-right font-semibold text-slate-900">
                        {formatINR(item.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Remarks / Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Any billing remark..."
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              />
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Previous: Treatments</span>
              </button>
            </div>
          </div>

          {/* Right Payment Box */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4 h-fit">
            <h2 className="font-bold text-slate-900 text-base border-b border-slate-100 pb-3">
              3. Payment &amp; Summary
            </h2>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Payment Mode *
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              >
                {PAYMENT_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {mode}
                  </option>
                ))}
              </select>
            </div>

            {isDigitalMode && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Payment Reference Number (Optional)
                </label>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder={
                    paymentMode === 'UPI' ? 'UPI Transaction / UTR ID' : 'Card Auth / RR Number'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                />
              </div>
            )}

            <div>
              <label className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-1.5">
                <span>Discount (INR)</span>
                {!canApplyDiscount && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-amber-700">
                    <Lock className="w-3 h-3" /> Manager Only
                  </span>
                )}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={canApplyDiscount ? discount : '0'}
                disabled={!canApplyDiscount}
                onChange={(e) => {
                  setDiscount(e.target.value);
                  if (errors.discount) setErrors((p) => ({ ...p, discount: '' }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              />
              {errors.discount && <p className="mt-1 text-xs text-rose-600">{errors.discount}</p>}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-slate-700">
                  Amount Paid (INR) *
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAmountPaidTouched(false);
                      setAmountPaidInput(String(rawComputed.totalAmount));
                      if (errors.amountPaid) setErrors((p) => ({ ...p, amountPaid: '' }));
                    }}
                    className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold"
                  >
                    Full
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAmountPaidTouched(true);
                      setAmountPaidInput('0');
                      if (errors.amountPaid) setErrors((p) => ({ ...p, amountPaid: '' }));
                    }}
                    className="px-2 py-0.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10px] font-bold"
                  >
                    ₹0 Unpaid
                  </button>
                </div>
              </div>
              <input
                type="number"
                min="0"
                step="0.01"
                value={displayedAmountPaid}
                onChange={(e) => {
                  setAmountPaidTouched(true);
                  setAmountPaidInput(e.target.value);
                  if (errors.amountPaid) setErrors((p) => ({ ...p, amountPaid: '' }));
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              />
              {errors.amountPaid && (
                <p className="mt-1 text-xs text-rose-600">{errors.amountPaid}</p>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 space-y-2">
              <div className="flex justify-between text-sm text-slate-600">
                <span>Subtotal</span>
                <span className="font-semibold text-slate-900">
                  {formatINR(rawComputed.subtotal)}
                </span>
              </div>
              <div className="flex justify-between text-sm text-emerald-700">
                <span>Discount</span>
                <span className="font-semibold">
                  - {formatINR(rawComputed.effectiveDiscount)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-extrabold text-slate-900">
                <span>Total Amount</span>
                <span className="text-clinic-800">{formatINR(rawComputed.totalAmount)}</span>
              </div>
              <div className="flex justify-between text-sm text-slate-700">
                <span>Amount Paid</span>
                <span className="font-bold text-emerald-700">
                  {formatINR(rawComputed.effectiveAmountPaid)}
                </span>
              </div>
              <div className="flex justify-between text-sm font-bold">
                <span className="text-slate-700">Balance Due</span>
                <span className={rawComputed.balanceDue > 0 ? 'text-rose-700' : 'text-slate-900'}>
                  {formatINR(rawComputed.balanceDue)}
                </span>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-dashed border-slate-200">
                <span className="text-xs font-semibold text-slate-600">
                  Payment Status (Auto)
                </span>
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full border text-xs font-bold ${getStatusPillClasses(
                    rawComputed.paymentStatus
                  )}`}
                >
                  {rawComputed.paymentStatus}
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={generating}
              className="w-full py-3 px-4 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition disabled:opacity-60"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Bill...</span>
                </>
              ) : (
                <>
                  <Printer className="w-4 h-4" />
                  <span>Generate Bill</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {/* Inline Add Treatment Modal */}
      <TreatmentFormModal
        isOpen={treatmentModal.open}
        mode="create"
        prefillName={treatmentModal.prefillName}
        onClose={() => setTreatmentModal({ open: false, prefillName: '' })}
        onSave={handleCreateTreatmentInline}
      />
    </div>
  );
}
