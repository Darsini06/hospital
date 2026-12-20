import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarCheck,
  CreditCard,
  FilePlus2,
  IndianRupee,
  Loader2,
  Printer,
  Receipt,
  RefreshCw,
  Stethoscope,
  X,
} from 'lucide-react';
import { computeDashboardMetrics, getAllBills } from '../../services/billService';
import { getTreatments } from '../../services/treatmentService';
import { formatBillDateTime, formatINR } from '../../utils/billingFormatters';
import ToastBanner from '../../components/common/ToastBanner';
import InvoicePrintView from '../../components/billing/InvoicePrintView';
import Pagination from '../../components/common/Pagination';

const RECENT_BILLS_PER_PAGE = 6;
const TREATMENTS_PER_PAGE = 8;

export default function DashboardPage() {
  const [bills, setBills] = useState([]);
  const [treatments, setTreatments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [selectedBill, setSelectedBill] = useState(null);
  const [billsPage, setBillsPage] = useState(1);
  const [treatmentsPage, setTreatmentsPage] = useState(1);

  const loadData = async () => {
    setLoading(true);
    try {
      const [billsList, treatmentsList] = await Promise.all([
        getAllBills(),
        getTreatments(),
      ]);
      setBills(billsList);
      setTreatments(treatmentsList);
    } catch (err) {
      setToast({
        type: 'error',
        message: err?.message || 'Unable to load dashboard records from Firestore.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const metrics = useMemo(
    () => computeDashboardMetrics(bills, treatments),
    [bills, treatments]
  );

  if (selectedBill) {
    return (
      <div className="space-y-4">
        <InvoicePrintView bill={selectedBill} onClose={() => setSelectedBill(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Billing Dashboard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Live overview of clinic invoices, collections, and active treatments.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <Link
            to="/admin/billing/new"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold shadow-sm"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>New Bill</span>
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center text-slate-500 gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-clinic-700" />
          <p className="text-sm font-medium">Loading billing metrics from Firestore...</p>
        </div>
      ) : (
        <>
          {/* KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Total Bills Generated
                </span>
                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Receipt className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-extrabold text-slate-900">
                {metrics.totalBills}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Total billed: <strong className="text-slate-700">{formatINR(metrics.totalRevenue)}</strong>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Today&apos;s Bill Count
                </span>
                <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-600 flex items-center justify-center">
                  <CalendarCheck className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-extrabold text-slate-900">
                {metrics.todaysBillCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Pending / Partial bills:{' '}
                <strong className="text-amber-700">{metrics.pendingBillsCount}</strong>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Today&apos;s Billing Amount
                </span>
                <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <IndianRupee className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-extrabold text-slate-900">
                {formatINR(metrics.todaysBillingAmount)}
              </div>
              <div className="mt-1 text-xs text-slate-500">From today&apos;s generated bills</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Available Treatments
                </span>
                <div className="w-9 h-9 rounded-xl bg-clinic-50 text-clinic-700 flex items-center justify-center">
                  <Stethoscope className="w-5 h-5" />
                </div>
              </div>
              <div className="mt-3 text-2xl font-extrabold text-slate-900">
                {metrics.activeTreatmentsCount}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                Out of {metrics.totalTreatmentsCount} saved treatments
              </div>
            </div>
          </div>

          {/* Payment Mode Summary + Available Treatments */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Payment Mode Summary */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-clinic-700" />
                  Payment Mode Summary
                </h2>
              </div>

              <div className="space-y-2.5">
                {metrics.paymentModeSummary.map((row) => (
                  <div
                    key={row.mode}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-100"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-800">{row.mode}</div>
                      <div className="text-xs text-slate-500">
                        {row.count} {row.count === 1 ? 'bill' : 'bills'}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-slate-900">{formatINR(row.amount)}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Recent Bills */}
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-slate-900 text-base">Recent Bills</h2>
                <Link
                  to="/admin/billing/history"
                  className="text-xs font-semibold text-clinic-700 hover:text-clinic-800"
                >
                  View All History →
                </Link>
              </div>

              {metrics.recentBills.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  No bills generated yet. Click <strong>New Bill</strong> to create your first invoice.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                        <th className="py-2.5 pr-3">Bill No.</th>
                        <th className="py-2.5 pr-3">Patient</th>
                        <th className="py-2.5 pr-3">Mode</th>
                        <th className="py-2.5 pr-3 text-right">Amount</th>
                        <th className="py-2.5 pr-3">Status</th>
                        <th className="py-2.5 text-right">Invoice</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {bills
                        .slice(
                          (billsPage - 1) * RECENT_BILLS_PER_PAGE,
                          billsPage * RECENT_BILLS_PER_PAGE
                        )
                        .map((bill) => (
                          <tr key={bill.billId} className="hover:bg-slate-50">
                            <td className="py-3 pr-3">
                              <div className="font-bold text-slate-900 text-xs">
                                {bill.billNumber || bill.billId}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {formatBillDateTime(bill.billDate)}
                              </div>
                            </td>
                            <td className="py-3 pr-3">
                              <div className="font-semibold text-slate-800">
                                {bill.patientName}
                                {bill.patientAge ? ` (${bill.patientAge})` : ''}
                              </div>
                              <div className="text-xs text-slate-500">{bill.patientPhone}</div>
                            </td>
                            <td className="py-3 pr-3 text-xs text-slate-600">{bill.paymentMode}</td>
                            <td className="py-3 pr-3 text-right font-bold text-slate-900">
                              {formatINR(bill.totalAmount)}
                            </td>
                            <td className="py-3 pr-3">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold ${bill.paymentStatus === 'Paid'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : bill.paymentStatus === 'Partially Paid' ||
                                    bill.paymentStatus === 'Partial'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-rose-50 text-rose-700'
                                  }`}
                              >
                                {bill.paymentStatus}
                              </span>
                              {Number(bill.balanceDue) > 0 && (
                                <div className="text-[10px] text-rose-600 font-semibold mt-0.5">
                                  Due: {formatINR(bill.balanceDue)}
                                </div>
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedBill(bill)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-clinic-300 hover:bg-clinic-50 text-xs font-semibold text-slate-700"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                Print
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}

              <Pagination
                currentPage={billsPage}
                totalItems={bills.length}
                itemsPerPage={RECENT_BILLS_PER_PAGE}
                onPageChange={setBillsPage}
                itemLabel="bills"
              />
            </div>
          </div>

          {/* Available Treatments Quick Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900 text-base">Available Active Treatments</h2>
              <Link
                to="/admin/billing/treatments"
                className="text-xs font-semibold text-clinic-700 hover:text-clinic-800"
              >
                Manage Treatments →
              </Link>
            </div>

            {metrics.availableTreatments.length === 0 ? (
              <p className="text-sm text-slate-500 py-3">
                No active treatments saved yet. Add treatments from{' '}
                <Link to="/admin/billing/treatments" className="text-clinic-700 font-semibold underline">
                  Treatment Management
                </Link>{' '}
                or directly on the New Bill screen.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {metrics.availableTreatments
                  .slice(
                    (treatmentsPage - 1) * TREATMENTS_PER_PAGE,
                    treatmentsPage * TREATMENTS_PER_PAGE
                  )
                  .map((t) => (
                    <div
                      key={t.docId || t.treatmentId}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-[10px] font-mono font-bold text-clinic-700">
                          {t.treatmentCode || t.treatmentId}
                        </div>
                        <div className="text-sm font-medium text-slate-800 truncate">
                          {t.treatmentName}
                        </div>
                      </div>
                      <span className="text-sm font-bold text-clinic-800 shrink-0">
                        {formatINR(t.fee)}
                      </span>
                    </div>
                  ))}
              </div>
            )}

            <Pagination
              currentPage={treatmentsPage}
              totalItems={metrics.availableTreatments.length}
              itemsPerPage={TREATMENTS_PER_PAGE}
              onPageChange={setTreatmentsPage}
              itemLabel="treatments"
            />
          </div>
        </>
      )}
    </div>
  );
}
