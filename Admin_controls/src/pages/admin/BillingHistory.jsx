import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Download,
  Eye,
  History,
  IndianRupee,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useBillingAuth as useAuth } from '../../hooks/useBillingAuth';
import { PAYMENT_MODES } from '../../constants/billing';
import {
  getAllBills,
  updateBillRecord,
} from '../../services/billService';
import {
  formatBillDateTime,
  formatINR,
  getLocalDateKey,
  getTodayDateString,
} from '../../utils/billingFormatters';
import { derivePaymentStatus } from '../../utils/billingValidators';
import { downloadCsv } from '../../utils/csv';
import InvoicePrintView from '../../components/billing/InvoicePrintView';
import DateRangeReportView from '../../components/billing/DateRangeReportView';
import ToastBanner from '../../components/common/ToastBanner';
import Pagination from '../../components/common/Pagination';
import AuditHistoryModal from '../../components/common/AuditHistoryModal';

const ITEMS_PER_PAGE = 10;

function getStatusPillClasses(status) {
  if (status === 'Paid') return 'bg-emerald-50 text-emerald-700';
  if (status === 'Partially Paid' || status === 'Partial') return 'bg-amber-50 text-amber-800';
  return 'bg-rose-50 text-rose-700';
}

function isOpenDueBill(bill) {
  const totalAmt = Number(bill.totalAmount) || 0;
  const paidAmt = bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : totalAmt;
  const due =
    bill.balanceDue !== undefined ? Number(bill.balanceDue) || 0 : Math.max(0, totalAmt - paidAmt);
  return bill.paymentStatus !== 'Paid' || due > 0;
}

function getDateDaysAgoString(daysAgo) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMonthStartString() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}-01`;
}

export default function BillingHistoryPage() {
  const { user } = useAuth();
  const canEditFinalizedBill = Boolean(user?.permissions?.canEditFinalizedBill);

  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusTab, setStatusTab] = useState('ALL'); // 'ALL' | 'OPEN_DUES' | 'Paid' | 'Partially Paid' | 'Unpaid'
  const [datePreset, setDatePreset] = useState('ALL'); // 'ALL' | 'TODAY' | 'LAST_7' | 'THIS_MONTH' | 'SINGLE_DATE' | 'CUSTOM'
  const [search, setSearch] = useState('');
  const [paymentModeFilter, setPaymentModeFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedBill, setSelectedBill] = useState(null);
  const [showRangeReport, setShowRangeReport] = useState(false);
  const [auditBill, setAuditBill] = useState(null);
  const [toast, setToast] = useState(null);

  // Payment Update Modal for authorized staff (only for Unpaid / Partially Paid bills)
  const [paymentModalBill, setPaymentModalBill] = useState(null);
  const [modalPaidAmount, setModalPaidAmount] = useState('');
  const [modalPayMode, setModalPayMode] = useState(PAYMENT_MODES[0]);
  const [modalPayRef, setModalPayRef] = useState('');
  const [updatingPayment, setUpdatingPayment] = useState(false);

  const loadBills = async () => {
    setLoading(true);
    try {
      const data = await getAllBills();
      setBills(data);
    } catch (err) {
      setToast({
        type: 'error',
        message: err?.message || 'Unable to load billing history from Firestore.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBills();
  }, []);

  const statusCounts = useMemo(() => {
    let openDuesCount = 0;
    let openDuesAmount = 0;
    let paidCount = 0;
    let partialCount = 0;
    let unpaidCount = 0;

    for (const bill of bills) {
      const totalAmt = Number(bill.totalAmount) || 0;
      const paidAmt = bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : totalAmt;
      const due =
        bill.balanceDue !== undefined
          ? Number(bill.balanceDue) || 0
          : Math.max(0, totalAmt - paidAmt);

      if (isOpenDueBill(bill)) {
        openDuesCount += 1;
        openDuesAmount += due;
      }
      if (bill.paymentStatus === 'Paid') paidCount += 1;
      else if (bill.paymentStatus === 'Partially Paid' || bill.paymentStatus === 'Partial') {
        partialCount += 1;
      } else {
        unpaidCount += 1;
      }
    }

    return {
      all: bills.length,
      openDuesCount,
      openDuesAmount: Math.round(openDuesAmount * 100) / 100,
      paidCount,
      partialCount,
      unpaidCount,
    };
  }, [bills]);

  const applyDatePreset = (preset) => {
    const today = getTodayDateString();
    setDatePreset(preset);
    if (preset === 'ALL') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'TODAY') {
      setFromDate(today);
      setToDate(today);
    } else if (preset === 'LAST_7') {
      setFromDate(getDateDaysAgoString(6));
      setToDate(today);
    } else if (preset === 'THIS_MONTH') {
      setFromDate(getMonthStartString());
      setToDate(today);
    } else if (preset === 'SINGLE_DATE') {
      const target = fromDate || today;
      setFromDate(target);
      setToDate(target);
    }
  };

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((bill) => {
      if (statusTab === 'OPEN_DUES' && !isOpenDueBill(bill)) return false;
      if (statusTab === 'Paid' && bill.paymentStatus !== 'Paid') return false;
      if (
        statusTab === 'Partially Paid' &&
        bill.paymentStatus !== 'Partially Paid' &&
        bill.paymentStatus !== 'Partial'
      ) {
        return false;
      }
      if (
        statusTab === 'Unpaid' &&
        bill.paymentStatus !== 'Unpaid' &&
        bill.paymentStatus !== 'Pending'
      ) {
        return false;
      }

      if (paymentModeFilter !== 'ALL' && bill.paymentMode !== paymentModeFilter) {
        return false;
      }

      const dateKey = getLocalDateKey(bill.billDate);
      if (fromDate && (!dateKey || dateKey < fromDate)) return false;
      if (toDate && (!dateKey || dateKey > toDate)) return false;

      if (q) {
        const matchesName = String(bill.patientName || '').toLowerCase().includes(q);
        const matchesPhone = String(bill.patientPhone || '').toLowerCase().includes(q);
        const matchesNumber = String(bill.billNumber || bill.billId || '')
          .toLowerCase()
          .includes(q);
        if (!matchesName && !matchesPhone && !matchesNumber) return false;
      }

      return true;
    });
  }, [bills, statusTab, search, paymentModeFilter, fromDate, toDate]);

  const filteredSummary = useMemo(() => {
    return filteredBills.reduce(
      (acc, bill) => {
        const total = Number(bill.totalAmount) || 0;
        const paid = bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : total;
        const due =
          bill.balanceDue !== undefined
            ? Number(bill.balanceDue) || 0
            : Math.max(0, total - paid);
        acc.totalBilled += total;
        acc.totalPaid += paid;
        acc.totalDue += due;
        return acc;
      },
      { totalBilled: 0, totalPaid: 0, totalDue: 0 }
    );
  }, [filteredBills]);

  useEffect(() => {
    setCurrentPage(1);
  }, [statusTab, search, paymentModeFilter, fromDate, toDate]);

  const paginatedBills = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredBills.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredBills, currentPage]);

  const openUpdatePaymentModal = (bill) => {
    if (!canEditFinalizedBill) return;
    setPaymentModalBill(bill);
    setModalPaidAmount(String(bill.amountPaid ?? bill.totalAmount));
    setModalPayMode(bill.paymentMode || PAYMENT_MODES[0]);
    setModalPayRef(bill.paymentReference || '');
  };

  const handleSavePaymentUpdate = async (e) => {
    e.preventDefault();
    if (!paymentModalBill) return;
    setUpdatingPayment(true);
    try {
      const numericPaid = Number(modalPaidAmount);
      const isDigital = modalPayMode === 'UPI' || modalPayMode === 'Debit/Credit Card';
      const updated = await updateBillRecord(
        paymentModalBill.billId,
        {
          amountPaid: numericPaid,
          paymentMode: modalPayMode,
          paymentReference: isDigital ? modalPayRef.trim() : '',
        },
        user
      );
      setBills((prev) => prev.map((b) => (b.billId === updated.billId ? updated : b)));
      setPaymentModalBill(null);
      setToast({
        type: 'success',
        message: `Updated ${updated.billNumber} — Paid: ${formatINR(updated.amountPaid)}, Balance: ${formatINR(updated.balanceDue)} (${updated.paymentStatus}).`,
      });
    } catch (err) {
      setToast({
        type: 'error',
        message: err?.message || 'Unable to update finalized bill.',
      });
    } finally {
      setUpdatingPayment(false);
    }
  };

  const handleDownloadCsv = () => {
    if (filteredBills.length === 0) {
      setToast({ type: 'error', message: 'No bills available to export.' });
      return;
    }
    const headers = [
      'Bill Number',
      'Bill Date',
      'Patient Name',
      'Patient Age',
      'Patient Phone',
      'Doctor Name',
      'Biller Name',
      'Treatments',
      'Subtotal (INR)',
      'Discount (INR)',
      'Total Amount (INR)',
      'Amount Paid (INR)',
      'Balance Due (INR)',
      'Payment Mode',
      'Payment Reference',
      'Payment Status',
      'Last Updated',
      'Notes',
    ];
    const rows = filteredBills.map((bill) => {
      const totalAmt = Number(bill.totalAmount) || 0;
      const paidAmt = bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : totalAmt;
      const balanceDue =
        bill.balanceDue !== undefined
          ? Number(bill.balanceDue) || 0
          : Math.max(0, totalAmt - paidAmt);
      const treatmentsText = (bill.treatments || [])
        .map(
          (t) =>
            `${t.treatmentCode || t.treatmentId ? `[${t.treatmentCode || t.treatmentId}] ` : ''}${t.treatmentName
            } (Fee: ${t.fee} x ${t.quantity})`
        )
        .join('; ');
      return [
        bill.billNumber || bill.billId,
        formatBillDateTime(bill.billDate),
        bill.patientName,
        bill.patientAge || '',
        bill.patientPhone,
        bill.doctorName || '',
        bill.billerName,
        treatmentsText,
        bill.subtotal,
        bill.discount,
        totalAmt,
        paidAmt,
        balanceDue,
        bill.paymentMode,
        bill.paymentReference || '',
        bill.paymentStatus,
        formatBillDateTime(bill.updatedAt),
        bill.notes || '',
      ];
    });
    const rangeSuffix =
      fromDate && toDate
        ? fromDate === toDate
          ? fromDate
          : `${fromDate}-to-${toDate}`
        : getTodayDateString();
    downloadCsv(headers, rows, `clinic-bills-${rangeSuffix}.csv`);
    setToast({ type: 'success', message: `Downloaded ${filteredBills.length} bill(s) to CSV.` });
  };

  if (selectedBill) {
    return (
      <div className="space-y-4">
        <InvoicePrintView
          bill={selectedBill}
          onClose={() => setSelectedBill(null)}
        />
      </div>
    );
  }

  if (showRangeReport) {
    const statusLabelMap = {
      ALL: 'All Bills',
      OPEN_DUES: 'Unpaid / Partially Paid',
      Paid: 'Paid',
      'Partially Paid': 'Partially Paid',
      Unpaid: 'Unpaid',
    };
    return (
      <div className="space-y-4">
        <DateRangeReportView
          bills={filteredBills}
          fromDate={fromDate}
          toDate={toDate}
          statusLabel={statusLabelMap[statusTab] || 'All Bills'}
          onClose={() => setShowRangeReport(false)}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">Billing History</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadBills}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setShowRangeReport(true)}
            disabled={loading || filteredBills.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-clinic-300 bg-clinic-50 hover:bg-clinic-100 text-clinic-800 text-sm font-semibold disabled:opacity-50"
            title="View & print all bills in the selected date range"
          >
            <Printer className="w-4 h-4" />
            <span>Print Range Bills</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={loading || filteredBills.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Quick Payment Status Follow-Up Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setStatusTab('ALL')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${statusTab === 'ALL'
            ? 'bg-clinic-700 text-white border-clinic-700 shadow-xs'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
        >
          All Bills ({statusCounts.all})
        </button>

        <button
          type="button"
          onClick={() => setStatusTab('OPEN_DUES')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition ${statusTab === 'OPEN_DUES'
            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
            : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
            }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>
            Unpaid / Partially Paid ({statusCounts.openDuesCount}) · Due:{' '}
            {formatINR(statusCounts.openDuesAmount)}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setStatusTab('Paid')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${statusTab === 'Paid'
            ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
        >
          Paid ({statusCounts.paidCount})
        </button>

        <button
          type="button"
          onClick={() => setStatusTab('Partially Paid')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${statusTab === 'Partially Paid'
            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
        >
          Partially Paid ({statusCounts.partialCount})
        </button>

        <button
          type="button"
          onClick={() => setStatusTab('Unpaid')}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition ${statusTab === 'Unpaid'
            ? 'bg-rose-700 text-white border-rose-700 shadow-xs'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
        >
          Unpaid ({statusCounts.unpaidCount})
        </button>
      </div>

      {/* Filters & Specified / Custom Date Range Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        {/* Date Range Quick Presets */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mr-1">
              <Calendar className="w-3.5 h-3.5 text-clinic-700" />
              Date Range:
            </span>
            {[
              { key: 'ALL', label: 'All Dates' },
              { key: 'TODAY', label: 'Today' },
              { key: 'LAST_7', label: 'Last 7 Days' },
              { key: 'THIS_MONTH', label: 'This Month' },
              { key: 'SINGLE_DATE', label: 'Specified Date' },
              { key: 'CUSTOM', label: 'Custom Range' },
            ].map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyDatePreset(p.key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${datePreset === p.key
                  ? 'bg-clinic-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3">
            <span>
              Matching Bills: <strong className="text-slate-900">{filteredBills.length}</strong>
            </span>
            <span>
              Billed: <strong className="text-slate-900">{formatINR(filteredSummary.totalBilled)}</strong>
            </span>
            <span>
              Paid:{' '}
              <strong className="text-emerald-700">{formatINR(filteredSummary.totalPaid)}</strong>
            </span>
            <span>
              Due: <strong className="text-rose-700">{formatINR(filteredSummary.totalDue)}</strong>
            </span>
          </div>
        </div>

        {/* Search + Payment Mode + Specified/Custom Date Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by patient name, phone, or bill number..."
              className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
            />
          </div>

          <select
            value={paymentModeFilter}
            onChange={(e) => setPaymentModeFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
          >
            <option value="ALL">Payment Mode: All</option>
            {PAYMENT_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {datePreset === 'SINGLE_DATE' ? (
            <div className="sm:col-span-2 flex gap-2 items-center">
              <div className="flex-1">
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setToDate(e.target.value);
                  }}
                  title="Select exact date for all bills"
                  className="w-full px-3 py-2 rounded-xl border border-clinic-300 bg-clinic-50/40 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setStatusTab('ALL');
                  setDatePreset('ALL');
                  setSearch('');
                  setPaymentModeFilter('ALL');
                  setFromDate('');
                  setToDate('');
                }}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
              >
                Reset
              </button>
            </div>
          ) : (
            <>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setDatePreset('CUSTOM');
                  setFromDate(e.target.value);
                }}
                title="From date"
                className="px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
              />

              <div className="flex gap-2">
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setDatePreset('CUSTOM');
                    setToDate(e.target.value);
                  }}
                  title="To date"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                />
                {(statusTab !== 'ALL' || search || paymentModeFilter !== 'ALL' || fromDate || toDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusTab('ALL');
                      setDatePreset('ALL');
                      setSearch('');
                      setPaymentModeFilter('ALL');
                      setFromDate('');
                      setToDate('');
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700"
                  >
                    Reset
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Results Table */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center text-slate-500 gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-clinic-700" />
          <p className="text-sm font-medium">Loading bills from Firestore...</p>
        </div>
      ) : filteredBills.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
            <History className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No Matching Bills</h3>
          <p className="text-sm text-slate-500">
            Adjust your search, status tab, or date range filters to view saved clinic bills.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-4">Bill No. &amp; Date</th>
                  <th className="py-3.5 px-4">Patient</th>
                  <th className="py-3.5 px-4">Treatments</th>
                  <th className="py-3.5 px-4">Mode / Ref</th>
                  <th className="py-3.5 px-4 text-right">Total / Paid</th>
                  <th className="py-3.5 px-4 text-right">Balance Due</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Last Updated</th>
                  <th className="py-3.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedBills.map((bill) => {
                  const totalAmt = Number(bill.totalAmount) || 0;
                  const paidAmt =
                    bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : totalAmt;
                  const balanceDue =
                    bill.balanceDue !== undefined
                      ? Number(bill.balanceDue) || 0
                      : Math.max(0, totalAmt - paidAmt);
                  const isFullyPaid = bill.paymentStatus === 'Paid' || balanceDue <= 0;

                  return (
                    <tr key={bill.billId} className="hover:bg-slate-50/80">
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">
                          {bill.billNumber || bill.billId}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatBillDateTime(bill.billDate)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">
                          {bill.patientName}
                          {bill.patientAge ? ` (${bill.patientAge})` : ''}
                        </div>
                        <div className="text-xs text-slate-500">{bill.patientPhone}</div>
                        {bill.doctorName && (
                          <div className="text-[11px] text-clinic-700 font-medium">
                            {bill.doctorName}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 max-w-xs">
                        <div className="text-xs text-slate-700 truncate">
                          {(bill.treatments || [])
                            .map((t) => `${t.treatmentName} (×${t.quantity})`)
                            .join(', ')}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Billed by {bill.billerName}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="text-xs font-medium text-slate-700">{bill.paymentMode}</div>
                        {bill.paymentReference && (
                          <div className="text-[11px] font-mono text-slate-400">
                            {bill.paymentReference}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="font-bold text-slate-900">{formatINR(totalAmt)}</div>
                        <div className="text-[11px] text-emerald-700 font-medium">
                          Paid: {formatINR(paidAmt)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-bold">
                        <span className={balanceDue > 0 ? 'text-rose-700' : 'text-slate-500'}>
                          {formatINR(balanceDue)}
                        </span>
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${getStatusPillClasses(
                            bill.paymentStatus
                          )}`}
                        >
                          {!canEditFinalizedBill && <Lock className="w-3 h-3" />}
                          {bill.paymentStatus}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-xs">
                        <button
                          type="button"
                          onClick={() => setAuditBill(bill)}
                          title="Click to view full update history (who, how, when, what changed)"
                          className="text-left group inline-flex flex-col rounded-lg px-2 py-1 -mx-2 -my-1 hover:bg-clinic-50 transition"
                        >
                          <span className="inline-flex items-center gap-1 font-semibold text-clinic-700 group-hover:underline">
                            <History className="w-3.5 h-3.5" />
                            {formatBillDateTime(bill.updatedAt)}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            By {bill.updatedByName || bill.billerName || 'Staff'}
                          </span>
                        </button>
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canEditFinalizedBill && !isFullyPaid && (
                            <button
                              type="button"
                              onClick={() => openUpdatePaymentModal(bill)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-800"
                              title="Collect balance / update payment"
                            >
                              <IndianRupee className="w-3.5 h-3.5" />
                              Pay
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedBill(bill)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-clinic-50 hover:border-clinic-300 text-xs font-semibold text-slate-700"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View / Reprint
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            totalItems={filteredBills.length}
            itemsPerPage={ITEMS_PER_PAGE}
            onPageChange={setCurrentPage}
            itemLabel="bills"
          />
        </div>
      )}

      {/* Update Payment Modal (Authorized Staff Only — Unpaid / Partially Paid Bills) */}
      {paymentModalBill && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setPaymentModalBill(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Update Payment — {paymentModalBill.billNumber}
                </h2>
                <p className="text-xs text-slate-500">
                  {paymentModalBill.patientName} · Total:{' '}
                  {formatINR(paymentModalBill.totalAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalBill(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSavePaymentUpdate}>
              <div className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Amount Paid (INR) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={paymentModalBill.totalAmount}
                    step="0.01"
                    value={modalPaidAmount}
                    onChange={(e) => setModalPaidAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
                    required
                  />
                  <div className="mt-1.5 flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Balance Due:{' '}
                      <strong className="text-rose-700">
                        {formatINR(
                          Math.max(
                            0,
                            (Number(paymentModalBill.totalAmount) || 0) -
                            (Number(modalPaidAmount) || 0)
                          )
                        )}
                      </strong>
                    </span>
                    <span>
                      Auto Status:{' '}
                      <strong>
                        {derivePaymentStatus(paymentModalBill.totalAmount, modalPaidAmount)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Payment Mode
                  </label>
                  <select
                    value={modalPayMode}
                    onChange={(e) => setModalPayMode(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                {(modalPayMode === 'UPI' || modalPayMode === 'Debit/Credit Card') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Payment Reference Number (Optional)
                    </label>
                    <input
                      type="text"
                      value={modalPayRef}
                      onChange={(e) => setModalPayRef(e.target.value)}
                      placeholder="UTR / Auth Ref No."
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setPaymentModalBill(null)}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updatingPayment}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold disabled:opacity-60"
                >
                  {updatingPayment && <Loader2 className="w-4 h-4 animate-spin" />}
                  Save Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AuditHistoryModal
        isOpen={Boolean(auditBill)}
        title={
          auditBill
            ? `Update History — ${auditBill.billNumber || auditBill.billId}`
            : 'Bill Update History'
        }
        subtitle={
          auditBill
            ? `${auditBill.patientName} (${auditBill.patientPhone}) · Shows who, how, when, and what changed.`
            : ''
        }
        entries={auditBill?.auditLog || []}
        onClose={() => setAuditBill(null)}
      />
    </div>
  );
}
