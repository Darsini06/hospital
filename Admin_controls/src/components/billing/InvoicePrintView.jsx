import React, { useState } from 'react';
import { Download, FileText, Loader2, Printer } from 'lucide-react';
import { CLINIC_INFO } from '../../constants/billing';
import { formatBillDateTime, formatINR } from '../../utils/billingFormatters';
import { downloadBillPdf } from '../../utils/invoicePdf';

function getStatusBadgeClass(status) {
  if (status === 'Paid') return 'bg-emerald-50 text-emerald-700';
  if (status === 'Partially Paid' || status === 'Partial') return 'bg-amber-50 text-amber-700';
  return 'bg-rose-50 text-rose-700';
}

export default function InvoicePrintView({ bill, onClose }) {
  const [printMode, setPrintMode] = useState('a4'); // 'a4' | 'a5'
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  if (!bill) return null;

  const activeBill = bill;

  const isA5 = printMode === 'a5';
  const totalAmount = Number(activeBill.totalAmount) || 0;
  const amountPaid =
    activeBill.amountPaid !== undefined ? Number(activeBill.amountPaid) || 0 : totalAmount;
  const balanceDue =
    activeBill.balanceDue !== undefined
      ? Number(activeBill.balanceDue) || 0
      : Math.max(0, totalAmount - amountPaid);

  const patientDisplay = `${activeBill.patientName || ''}${
    activeBill.patientAge ? ` (${activeBill.patientAge})` : ''
  }`;

  const pageSizeRule = isA5
    ? '@page { size: A5 portrait; margin: 6mm; }'
    : '@page { size: A4 portrait; margin: 7mm; }';

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadBillPdf(activeBill, printMode);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-3">
      <style media="print">{pageSizeRule}</style>

      {/* Print Controls Toolbar (Hidden on Print) */}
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

        <div className="flex flex-wrap items-center gap-2.5">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
            >
              Close
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={downloadingPdf}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold disabled:opacity-60"
            title="Download bill invoice as PDF with clinic logo"
          >
            {downloadingPdf ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>Download PDF</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-xs font-semibold shadow-sm"
          >
            <Printer className="w-4 h-4" />
            Print Bill
          </button>
        </div>
      </div>

      {/* Single-Page Compact Printable Invoice */}
      <div
        className={`print-only-container bg-white border border-slate-200 rounded-2xl shadow-sm mx-auto ${
          isA5
            ? 'print-a5-mode max-w-[540px] p-5 text-[11px]'
            : 'print-a4-mode max-w-3xl p-6 text-xs'
        }`}
      >
        {/* Clinic Header with Logo */}
        <div className="border-b border-slate-200 pb-2.5 flex flex-wrap justify-between items-start gap-3">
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
              <p className="text-slate-500 text-[10px] mt-0.5">{CLINIC_INFO.address}</p>
              <p className="text-slate-500 text-[10px]">
                Ph: {CLINIC_INFO.phone} · {CLINIC_INFO.email}
              </p>
            </div>
          </div>

          <div className="text-right">
            <div className="text-xs font-extrabold text-slate-900">
              {activeBill.billNumber || activeBill.billId}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              {formatBillDateTime(activeBill.billDate)}
            </div>
          </div>
        </div>

        {/* Patient & Biller Details */}
        <div className="py-2.5 border-b border-slate-200 grid grid-cols-2 gap-4">
          <div className="space-y-0.5">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Patient Details
            </div>
            <div className="font-bold text-slate-900 text-xs">{patientDisplay}</div>
            <div className="text-slate-600 text-[11px]">Phone: {activeBill.patientPhone}</div>
            {activeBill.doctorName && (
              <div className="text-slate-600 text-[11px]">Doctor: {activeBill.doctorName}</div>
            )}
          </div>

          <div className="space-y-0.5 text-right">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
              Billing &amp; Payment
            </div>
            <div className="text-[11px] text-slate-700">
              Biller: <span className="font-semibold text-slate-900">{activeBill.billerName}</span>
            </div>
            <div className="text-[11px] text-slate-700">
              Mode: <span className="font-semibold text-slate-900">{activeBill.paymentMode}</span>
            </div>
            {activeBill.paymentReference && (
              <div className="text-[11px] text-slate-700">
                Ref No.:{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {activeBill.paymentReference}
                </span>
              </div>
            )}
            <div className="text-[11px] text-slate-700">
              Status:{' '}
              <span
                className={`inline-block px-1.5 py-0.5 rounded-full text-[10px] font-bold ${getStatusBadgeClass(
                  activeBill.paymentStatus
                )}`}
              >
                {activeBill.paymentStatus}
              </span>
            </div>
          </div>
        </div>

        {/* Treatments Table */}
        <div className="py-2.5">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-1.5 pr-1.5">#</th>
                <th className="py-1.5 pr-2">Treatment</th>
                <th className="py-1.5 pr-2 text-right">Fee</th>
                <th className="py-1.5 pr-2 text-center">Qty</th>
                <th className="py-1.5 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(activeBill.treatments || []).map((item, idx) => (
                <tr key={`${item.treatmentId || idx}-${idx}`} className="text-slate-800">
                  <td className="py-1.5 pr-1.5 text-slate-400">{idx + 1}</td>
                  <td className="py-1.5 pr-2 font-medium">{item.treatmentName}</td>
                  <td className="py-1.5 pr-2 text-right">{formatINR(item.fee)}</td>
                  <td className="py-1.5 pr-2 text-center">{item.quantity}</td>
                  <td className="py-1.5 text-right font-semibold">
                    {formatINR(item.lineTotal ?? Number(item.fee) * Number(item.quantity))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals Breakdown */}
        <div className="border-t border-slate-200 pt-2.5 flex flex-col items-end">
          <div className={`space-y-1 ${isA5 ? 'w-56' : 'w-64'}`}>
            <div className="flex justify-between text-[11px] text-slate-600">
              <span>Subtotal</span>
              <span className="font-medium text-slate-900">{formatINR(activeBill.subtotal)}</span>
            </div>
            {Number(activeBill.discount) > 0 && (
              <div className="flex justify-between text-[11px] text-emerald-700">
                <span>Discount</span>
                <span className="font-medium">- {formatINR(activeBill.discount)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1.5 border-t border-slate-200 text-xs font-extrabold text-slate-900">
              <span>Total Amount</span>
              <span className="text-clinic-800">{formatINR(totalAmount)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-slate-700">
              <span>Amount Paid</span>
              <span className="font-bold text-emerald-700">{formatINR(amountPaid)}</span>
            </div>
            <div className="flex justify-between pt-1 border-t border-dashed border-slate-200 text-xs font-extrabold">
              <span className="text-slate-800">Balance Due</span>
              <span className={balanceDue > 0 ? 'text-rose-700' : 'text-slate-900'}>
                {formatINR(balanceDue)}
              </span>
            </div>
          </div>
        </div>

        {activeBill.notes && (
          <div className="mt-2.5 pt-2 border-t border-dashed border-slate-200 text-[10px] text-slate-600">
            <span className="font-semibold text-slate-700">Notes:</span> {activeBill.notes}
          </div>
        )}

        {/* Footer */}
        <div className="mt-3 pt-2 border-t border-slate-200 text-center text-[10px] text-slate-500">
          <span>Thank you for choosing {CLINIC_INFO.clinicName}.</span>
        </div>
      </div>
    </div>
  );
}
