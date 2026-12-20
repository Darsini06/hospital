import { Download, Printer } from "lucide-react";
import { useEffect, useState } from "react";
import { api, formatCurrency, formatDateOnly, formatDateTime } from "../services/api";
import type { InvoiceRecord } from "../types/erp";
import {
  downloadInvoicePdf,
  numberToIndianWords,
  printInvoiceDocument,
  resolveInvoiceLines,
  type InvoicePaperSize
} from "../utils/invoiceDocument";
import { Modal } from "./Modal";
import { StatusBadge } from "./StatusBadge";

interface InvoiceDocumentModalProps {
  invoiceId: string | null;
  initialInvoice?: InvoiceRecord | null;
  onClose: () => void;
}

export function InvoiceDocumentModal({ invoiceId, initialInvoice, onClose }: InvoiceDocumentModalProps) {
  const [paperSize, setPaperSize] = useState<InvoicePaperSize>("A4");
  const [invoice, setInvoice] = useState<InvoiceRecord | null>(initialInvoice ?? null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!invoiceId) {
      setInvoice(null);
      return;
    }
    setInvoice(initialInvoice ?? null);
    let active = true;
    setLoading(true);
    api
      .get<InvoiceRecord>(`/billing/invoices/${encodeURIComponent(invoiceId)}`)
      .then((res) => {
        if (active) setInvoice(res);
      })
      .catch(() => {
        // Keep initialInvoice fallback if already available
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [invoiceId, initialInvoice]);

  const lines = invoice ? resolveInvoiceLines(invoice) : [];
  const subtotal = Number(invoice?.subtotal_amount ?? 0);
  const discount = Number(invoice?.discount_amount ?? 0);
  const total = Number(invoice?.total_amount ?? 0);
  const paid = Number(invoice?.paid_amount ?? 0);
  const refunded = Number(invoice?.refunded_amount ?? 0);
  const balance = Number(invoice?.balance_amount ?? Math.max(0, total - paid + refunded));
  const payments = invoice?.payments ?? [];
  const refunds = invoice?.refunds ?? [];

  return (
    <Modal
      open={Boolean(invoiceId)}
      title={invoice ? `Invoice ${invoice.invoice_number} — Preview, Download & Print` : "Loading Invoice..."}
      onClose={onClose}
      size="wide"
    >
      {loading && !invoice ? (
        <p style={{ color: "var(--muted)", margin: 0 }}>Loading professional invoice...</p>
      ) : invoice ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="invoice-toolbar">
            <div className="tabs" style={{ borderBottom: "none", paddingBottom: 0 }}>
              <button
                type="button"
                className={`tab-pill ${paperSize === "A4" ? "active" : ""}`}
                onClick={() => setPaperSize("A4")}
              >
                A4 Standard (210 × 297 mm)
              </button>
              <button
                type="button"
                className={`tab-pill ${paperSize === "A5" ? "active" : ""}`}
                onClick={() => setPaperSize("A5")}
              >
                A5 Compact (148 × 210 mm)
              </button>
            </div>

            <div className="action-group">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => downloadInvoicePdf(invoice, paperSize)}
              >
                <Download size={14} /> Download {paperSize} PDF
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => printInvoiceDocument(invoice, paperSize)}
              >
                <Printer size={14} /> Print {paperSize}
              </button>
            </div>
          </div>

          <div className={`invoice-sheet ${paperSize === "A5" ? "a5" : "a4"}`}>
            <div className="invoice-banner">
              <div>
                <div className="invoice-clinic-name">PhysioCare Clinic &amp; Hospital</div>
                <div className="invoice-clinic-sub">Physiotherapy, OPD &amp; Inpatient Care Centre</div>
                <div className="invoice-clinic-sub">Paper Format: {paperSize} • Official Billing Invoice</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="invoice-doc-label">INVOICE</div>
                <div className="mono" style={{ fontSize: 13, color: "#fdf4f8" }}>{invoice.invoice_number}</div>
                <div style={{ marginTop: 4 }}>
                  <StatusBadge status={invoice.status} />
                </div>
              </div>
            </div>

            <div className="invoice-meta-grid">
              <div>
                <div className="invoice-meta-heading">Billed To (Patient)</div>
                <strong>
                  {invoice.patient
                    ? `${invoice.patient.first_name} ${invoice.patient.last_name}`
                    : "Walk-in Patient"}
                </strong>
                <div className="mono" style={{ color: "var(--muted)" }}>
                  UHID: {invoice.patient?.uhid ?? "—"}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--muted)" }}>
                  Phone: {invoice.patient?.phone ?? "—"}
                  {invoice.patient?.gender ? ` • ${invoice.patient.gender}` : ""}
                </div>
                {invoice.patient?.insurance_provider && (
                  <div style={{ fontSize: 12, color: "var(--muted)" }}>
                    Insurance: {invoice.patient.insurance_provider}
                    {invoice.patient.insurance_policy_no ? ` (${invoice.patient.insurance_policy_no})` : ""}
                  </div>
                )}
              </div>

              <div style={{ textAlign: "right" }}>
                <div className="invoice-meta-heading">Invoice Details</div>
                <div><strong>Date:</strong> {formatDateTime(invoice.invoice_date)}</div>
                <div><strong>Category:</strong> {invoice.billing_type}</div>
                <div>
                  <strong>Generated By:</strong>{" "}
                  {invoice.generator
                    ? `${invoice.generator.first_name} ${invoice.generator.last_name}`
                    : "Clinic Billing Desk"}
                </div>
              </div>
            </div>

            <div style={{ padding: paperSize === "A5" ? "12px 14px" : "16px 20px" }}>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>#</th>
                      <th>Description</th>
                      {paperSize === "A4" && <th>Category</th>}
                      <th style={{ textAlign: "right" }}>Qty</th>
                      <th style={{ textAlign: "right" }}>Rate</th>
                      <th style={{ textAlign: "right" }}>Disc</th>
                      <th style={{ textAlign: "right" }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line) => (
                      <tr key={line.index}>
                        <td>{line.index}</td>
                        <td>{line.description}</td>
                        {paperSize === "A4" && <td>{line.category}</td>}
                        <td style={{ textAlign: "right" }}>{line.quantity}</td>
                        <td style={{ textAlign: "right" }}>{formatCurrency(line.unitPrice)}</td>
                        <td style={{ textAlign: "right" }}>{formatCurrency(line.discount)}</td>
                        <td style={{ textAlign: "right" }}><strong>{formatCurrency(line.lineTotal)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="invoice-summary-grid">
                <div className="invoice-words-box">
                  <div style={{ fontWeight: 700, color: "var(--clinic-800)", marginBottom: 3 }}>
                    Amount in Words
                  </div>
                  <div>{numberToIndianWords(total)}</div>
                </div>

                <table className="invoice-totals-table">
                  <tbody>
                    <tr>
                      <td>Subtotal</td>
                      <td style={{ textAlign: "right" }}>{formatCurrency(subtotal)}</td>
                    </tr>
                    <tr>
                      <td>Discount</td>
                      <td style={{ textAlign: "right" }}>-{formatCurrency(discount)}</td>
                    </tr>
                    <tr className="invoice-grand-row">
                      <td>Net Total</td>
                      <td style={{ textAlign: "right" }}>{formatCurrency(total)}</td>
                    </tr>
                    <tr>
                      <td>Paid</td>
                      <td style={{ textAlign: "right" }}>{formatCurrency(paid)}</td>
                    </tr>
                    {refunded > 0 && (
                      <tr>
                        <td>Refunded</td>
                        <td style={{ textAlign: "right" }}>{formatCurrency(refunded)}</td>
                      </tr>
                    )}
                    <tr>
                      <td><strong>Balance Due</strong></td>
                      <td style={{ textAlign: "right" }}><strong>{formatCurrency(balance)}</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {payments.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div className="invoice-meta-heading" style={{ marginBottom: 6 }}>Payment Receipts</div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Receipt #</th>
                          <th>Date</th>
                          <th>Method</th>
                          <th>Reference</th>
                          <th style={{ textAlign: "right" }}>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payments.map((p) => (
                          <tr key={p.id}>
                            <td className="mono">{p.payment_number}</td>
                            <td>{formatDateOnly(p.payment_date)}</td>
                            <td>{p.payment_method}</td>
                            <td className="mono">{p.transaction_reference || "—"}</td>
                            <td style={{ textAlign: "right" }}><strong>{formatCurrency(p.amount)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {refunds.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div className="invoice-meta-heading" style={{ marginBottom: 6 }}>Refunds</div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Refund #</th>
                          <th>Method</th>
                          <th>Status</th>
                          <th style={{ textAlign: "right" }}>Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {refunds.map((r) => (
                          <tr key={r.id}>
                            <td className="mono">{r.refund_number}</td>
                            <td>{r.refund_method}</td>
                            <td><StatusBadge status={r.status} /></td>
                            <td style={{ textAlign: "right" }}><strong>{formatCurrency(r.refund_amount)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="invoice-footer">
              <div>
                <div><strong>PhysioCare Clinic &amp; Hospital</strong></div>
                <div>Computer-generated invoice • Please quote UHID &amp; Invoice # for queries.</div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="invoice-sign-line" />
                <div>Authorized Signatory</div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <p style={{ color: "var(--muted)", margin: 0 }}>Invoice details unavailable.</p>
      )}
    </Modal>
  );
}
