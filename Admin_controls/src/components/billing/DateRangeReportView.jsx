import React, { useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { CLINIC_INFO } from '../../constants/billing';
import { formatBillDateTime, formatDateOnly, formatINR } from '../../utils/billingFormatters';

export default function DateRangeReportView({
  bills = [],
  fromDate = '',
  toDate = '',
  statusLabel = 'All Bills',
  onClose,
}) {
  const [printMode, setPrintMode] = useState('a4'); // 'a4' | 'a5'
  const isA5 = printMode === 'a5';

  const summary = bills.reduce(
    (acc, bill) => {
      const total = Number(bill.totalAmount) || 0;
      const paid = bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : total;
      const due =
        bill.balanceDue !== undefined ? Number(bill.balanceDue) || 0 : Math.max(0, total - paid);
      acc.totalBilled += total;
      acc.totalPaid += paid;
      acc.totalDue += due;
      return acc;
    },
    { totalBilled: 0, totalPaid: 0, totalDue: 0 }
  );

  const rangeText =
    fromDate && toDate
      ? fromDate === toDate
        ? `Date: ${formatDateOnly(fromDate)}`
        : `${formatDateOnly(fromDate)} to ${formatDateOnly(toDate)}`
      : fromDate
        ? `From ${formatDateOnly(fromDate)}`
        : toDate
          ? `Up to ${formatDateOnly(toDate)}`
          : 'All Dates';

  const pageSizeRule = isA5
    ? '@page { size: A5 portrait; margin: 6mm; }'
    : '@page { size: A4 portrait; margin: 7mm; }';

  return (
    <div className="space-y-3">
      <style media="print">{pageSizeRule}</style>

      {/* Print Controls (Hidden on Print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500 mr-1">
            Print Size:
          </span>
          <button
            type="button"
            onClick={() => setPrintMode('a4')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              printMode === 'a4'
                ? 'bg-clinic-700 text-white border-clinic-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            A4
          </button>
          <button
            type="button"
            onClick={() => setPrintMode('a5')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
              printMode === 'a5'
                ? 'bg-clinic-700 text-white border-clinic-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            A5
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              Back to History
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-xs font-semibold shadow-sm"
          >
            <Printer className="w-4 h-4" />
            Print Range Report
          </button>
        </div>
      </div>

      {/* Printable Report Sheet */}
      <div
        className={`bg-white border border-slate-200 rounded-2xl shadow-sm mx-auto ${
          isA5 ? 'print-a5-mode max-w-[540px] p-5 text-[10px]' : 'print-a4-mode max-w-4xl p-6 text-xs'
        }`}
      >
        {/* Clinic Header with Logo */}
        <div className="border-b border-slate-200 pb-3 flex flex-wrap justify-between items-start gap-3">
          <div className="flex items-start gap-3">
            <img
              src="/assets/clinic-logo.jpg"
              alt={CLINIC_INFO.clinicName}
              className={`rounded-xl object-cover border border-slate-200 shrink-0 ${
                isA5 ? 'w-11 h-11' : 'w-14 h-14'
              }`}
            />
            <div>
              <h2
                className={`font-display font-extrabold text-clinic-800 leading-tight ${
                  isA5 ? 'text-base' : 'text-lg'
                }`}
              >
                {CLINIC_INFO.clinicName}
              </h2>
              <p className="text-slate-700 font-semibold text-[11px] mt-0.5">
                {CLINIC_INFO.doctorName} · {CLINIC_INFO.credentials}
              </p>
              <p className="text-slate-500 text-[10px]">{CLINIC_INFO.address}</p>
              <p className="text-slate-500 text-[10px]">
                Ph: {CLINIC_INFO.phone} · {CLINIC_INFO.email}
              </p>
            </div>
          </div>

          <div className="text-right">
            <div className="inline-block px-2 py-0.5 rounded bg-clinic-50 text-clinic-800 font-bold text-[10px] tracking-wide uppercase">
              Billing Statement ({statusLabel})
            </div>
            <div className="mt-1 text-xs font-bold text-slate-900">{rangeText}</div>
            <div className="text-[10px] text-slate-500">
              Generated: {formatBillDateTime(new Date().toISOString())}
            </div>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-4 gap-2.5 py-3 border-b border-slate-200 text-center">
          <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
            <div className="text-[9px] font-bold uppercase text-slate-400">Total Bills</div>
            <div className="text-sm font-extrabold text-slate-900">{bills.length}</div>
          </div>
          <div className="bg-slate-50 rounded-lg p-2 border border-slate-100">
            <div className="text-[9px] font-bold uppercase text-slate-400">Total Billed</div>
            <div className="text-sm font-extrabold text-slate-900">
              {formatINR(summary.totalBilled)}
            </div>
          </div>
          <div className="bg-emerald-50/70 rounded-lg p-2 border border-emerald-100">
            <div className="text-[9px] font-bold uppercase text-emerald-700">Amount Paid</div>
            <div className="text-sm font-extrabold text-emerald-700">
              {formatINR(summary.totalPaid)}
            </div>
          </div>
          <div className="bg-rose-50/70 rounded-lg p-2 border border-rose-100">
            <div className="text-[9px] font-bold uppercase text-rose-700">Balance Due</div>
            <div className="text-sm font-extrabold text-rose-700">
              {formatINR(summary.totalDue)}
            </div>
          </div>
        </div>

        {/* Bills Table */}
        <div className="py-3">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-1.5 pr-2">Bill No.</th>
                <th className="py-1.5 pr-2">Date</th>
                <th className="py-1.5 pr-2">Patient</th>
                <th className="py-1.5 pr-2">Mode</th>
                <th className="py-1.5 pr-2 text-right">Total</th>
                <th className="py-1.5 pr-2 text-right">Paid</th>
                <th className="py-1.5 pr-2 text-right">Due</th>
                <th className="py-1.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bills.map((bill) => {
                const totalAmt = Number(bill.totalAmount) || 0;
                const paidAmt =
                  bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : totalAmt;
                const dueAmt =
                  bill.balanceDue !== undefined
                    ? Number(bill.balanceDue) || 0
                    : Math.max(0, totalAmt - paidAmt);

                return (
                  <tr key={bill.billId}>
                    <td className="py-1.5 pr-2 font-bold text-slate-900">
                      {bill.billNumber || bill.billId}
                    </td>
                    <td className="py-1.5 pr-2 text-slate-500">
                      {formatBillDateTime(bill.billDate)}
                    </td>
                    <td className="py-1.5 pr-2">
                      <span className="font-semibold text-slate-900">
                        {bill.patientName}
                        {bill.patientAge ? ` (${bill.patientAge})` : ''}
                      </span>
                      <div className="text-[10px] text-slate-500">{bill.patientPhone}</div>
                    </td>
                    <td className="py-1.5 pr-2 text-slate-600">{bill.paymentMode}</td>
                    <td className="py-1.5 pr-2 text-right font-semibold">{formatINR(totalAmt)}</td>
                    <td className="py-1.5 pr-2 text-right text-emerald-700 font-semibold">
                      {formatINR(paidAmt)}
                    </td>
                    <td className="py-1.5 pr-2 text-right text-rose-700 font-semibold">
                      {formatINR(dueAmt)}
                    </td>
                    <td className="py-1.5 text-right font-bold">{bill.paymentStatus}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
