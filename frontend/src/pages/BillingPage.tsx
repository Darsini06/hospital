import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconInvoiceButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { InvoiceDocumentModal } from "../components/InvoiceDocumentModal";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatCurrency, formatDateTime, paginateList } from "../services/api";
import type { InvoiceRecord, LastActivitySummary, PaginatedResult, PatientRecord } from "../types/erp";

interface PaymentRow {
  id: string;
  payment_number: string;
  amount: string | number;
  payment_method: string;
  transaction_reference: string | null;
  payment_date: string;
  invoice: { id: string; invoice_number: string };
  patient: PatientRecord;
  receiver?: { first_name: string; last_name: string } | null;
  last_activity?: LastActivitySummary | null;
}

interface RefundRow {
  id: string;
  refund_number: string;
  refund_amount: string | number;
  refund_method: string;
  status: string;
  invoice: { id: string; invoice_number: string };
  patient: PatientRecord;
  processor?: { first_name: string; last_name: string } | null;
  last_activity?: LastActivitySummary | null;
}

export function BillingPage({ mode }: { mode: "invoices" | "payments" }) {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const [previewInv, setPreviewInv] = useState<{ id: string; initial?: InvoiceRecord | null } | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [invoices, setInvoices] = useState<PaginatedResult<InvoiceRecord>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });
  const [payments, setPayments] = useState<PaginatedResult<PaymentRow> & { refunds: RefundRow[] }>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1, refunds: []
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [payTab, setPayTab] = useState<"payments" | "refunds">("payments");
  const [payMethodFilter, setPayMethodFilter] = useState("ALL");
  const [refundSearch, setRefundSearch] = useState("");
  const [refundMethodFilter, setRefundMethodFilter] = useState("ALL");
  const [refundPage, setRefundPage] = useState(1);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [discountInv, setDiscountInv] = useState<InvoiceRecord | null>(null);
  const [payInv, setPayInv] = useState<InvoiceRecord | null>(null);
  const [refundInv, setRefundInv] = useState<InvoiceRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "10",
        search,
        ...(mode === "invoices" ? { status: statusFilter } : { method: payMethodFilter })
      });
      if (mode === "invoices") {
        setInvoices(await api.get<PaginatedResult<InvoiceRecord>>(`/billing/invoices?${qs.toString()}`));
      } else {
        setPayments(
          await api.get<PaginatedResult<PaymentRow> & { refunds: RefundRow[] }>(
            `/billing/payments?${qs.toString()}`
          )
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load billing");
    } finally {
      setLoading(false);
    }
  }, [mode, page, search, statusFilter, payMethodFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreateInvoice = async () => {
    try {
      const res = await api.get<PaginatedResult<PatientRecord>>("/patients?pageSize=100");
      setPatients(res.items);
      setCreateOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load patients");
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/billing/invoices", {
        patient_id: f.get("patient_id"),
        billing_type: f.get("billing_type"),
        description: f.get("description"),
        subtotal_amount: Number(f.get("subtotal_amount")),
        discount_amount: Number(f.get("discount_amount") || 0)
      });
      showToast("Invoice created");
      setCreateOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create invoice");
    }
  };

  const handleDiscount = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!discountInv) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.patch(`/billing/invoices/${discountInv.id}/discount`, {
        discount_amount: Number(f.get("discount_amount"))
      });
      showToast("Discount applied");
      setDiscountInv(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to apply discount");
    }
  };

  const handlePayment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!payInv) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.post(`/billing/invoices/${payInv.id}/payments`, {
        amount: Number(f.get("amount")),
        payment_method: f.get("payment_method"),
        transaction_reference: f.get("transaction_reference")
      });
      showToast("Payment recorded & posted to ledger");
      setPayInv(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Payment failed");
    }
  };

  const handleRefund = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!refundInv) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.post(`/billing/invoices/${refundInv.id}/refunds`, {
        refund_amount: Number(f.get("refund_amount")),
        refund_method: f.get("refund_method")
      });
      showToast("Refund processed");
      setRefundInv(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Refund failed");
    }
  };

  const deleteInvoice = async (inv: InvoiceRecord) => {
    if (!window.confirm(`Cancel invoice ${inv.invoice_number}?`)) return;
    try {
      await api.del(`/billing/invoices/${inv.id}`);
      showToast("Invoice cancelled");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to cancel invoice");
    }
  };

  return (
    <>
      {mode === "invoices" ? (
        <DataTable
          rows={invoices.items}
          rowKey={(i) => i.id}
          loading={loading}
          search={search}
          searchPlaceholder="Search invoice #, patient, type..."
          onSearchChange={(v) => { setPage(1); setSearch(v); }}
          filters={
            <select value={statusFilter} onChange={(e) => { setPage(1); setStatusFilter(e.target.value); }}>
              <option value="ALL">All Statuses</option>
              {["Issued", "Partially-Paid", "Paid", "Refunded", "Cancelled"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          }
          actions={
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadCsv(
                    "invoices.csv",
                    ["Invoice #", "Patient", "Type", "Subtotal", "Discount", "Total", "Paid", "Refunded", "Balance", "Status"],
                    invoices.items.map((i) => [
                      i.invoice_number,
                      i.patient ? `${i.patient.first_name} ${i.patient.last_name}` : "",
                      i.billing_type,
                      i.subtotal_amount,
                      i.discount_amount,
                      i.total_amount,
                      i.paid_amount,
                      i.refunded_amount,
                      i.balance_amount,
                      i.status
                    ])
                  )
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!can("billing", "create")}
                onClick={() => void openCreateInvoice()}
              >
                + New Invoice
              </button>
            </>
          }
          page={invoices.page}
          totalPages={invoices.totalPages}
          total={invoices.total}
          onPageChange={setPage}
          columns={[
            {
              header: "Invoice #",
              render: (i) => (
                <button
                  type="button"
                  className="audit-link mono"
                  title="Open Professional Invoice (Download / Print A4 & A5)"
                  onClick={() => setPreviewInv({ id: i.id, initial: i })}
                >
                  <strong>{i.invoice_number}</strong>
                </button>
              )
            },
            { header: "Patient", render: (i) => i.patient ? `${i.patient.first_name} ${i.patient.last_name} (${i.patient.uhid})` : "—" },
            { header: "Type", render: (i) => i.billing_type },
            { header: "Subtotal / Disc", render: (i) => `${formatCurrency(i.subtotal_amount)} / -${formatCurrency(i.discount_amount)}` },
            { header: "Total", render: (i) => <strong>{formatCurrency(i.total_amount)}</strong> },
            { header: "Paid / Balance", render: (i) => `${formatCurrency(i.paid_amount)} / ${formatCurrency(i.balance_amount)}` },
            { header: "Billed By", render: (i) => i.generator ? `${i.generator.first_name} ${i.generator.last_name}` : "—" },
            { header: "Status", render: (i) => <StatusBadge status={i.status} /> },
            {
              header: "Last Updated",
              render: (i) => (
                <LastUpdatedCell
                  activity={i.last_activity}
                  onClick={() => openAuditHistory("invoices", i.id, i.invoice_number)}
                />
              )
            },
            {
              header: "Actions",
              render: (i) => (
                <div className="action-group">
                  <IconInvoiceButton
                    title="View, Download & Print Invoice (A4 / A5)"
                    onClick={() => setPreviewInv({ id: i.id, initial: i })}
                  />
                  <IconViewButton
                    title="View Change History"
                    onClick={() => openAuditHistory("invoices", i.id, i.invoice_number)}
                  />
                  {i.balance_amount > 0 && (
                    <button type="button" className="btn btn-primary btn-sm" disabled={!can("billing", "create")} onClick={() => setPayInv(i)}>
                      Collect Pay
                    </button>
                  )}
                  <button type="button" className="btn btn-outline btn-sm" disabled={!can("billing", "discount")} onClick={() => setDiscountInv(i)}>
                    Discount
                  </button>
                  {Number(i.paid_amount) - Number(i.refunded_amount) > 0 && (
                    <button type="button" className="btn btn-outline btn-sm" disabled={!can("billing", "refund")} onClick={() => setRefundInv(i)}>
                      Refund
                    </button>
                  )}
                  <IconDeleteButton
                    title="Cancel Invoice"
                    disabled={!can("billing", "create") || i.status === "Cancelled"}
                    onClick={() => void deleteInvoice(i)}
                  />
                </div>
              )
            }
          ]}
        />
      ) : (
        <>
          <div className="tabs" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={`tab-pill ${payTab === "payments" ? "active" : ""}`}
              onClick={() => setPayTab("payments")}
            >
              Payments ({payments.total})
            </button>
            <button
              type="button"
              className={`tab-pill ${payTab === "refunds" ? "active" : ""}`}
              onClick={() => setPayTab("refunds")}
            >
              Refunds Processed ({payments.refunds.length})
            </button>
          </div>

          {payTab === "payments" ? (
            <DataTable
              rows={payments.items}
              rowKey={(p) => p.id}
              loading={loading}
              search={search}
              searchPlaceholder="Search payment #, patient, method..."
              onSearchChange={(v) => { setPage(1); setSearch(v); }}
              filters={
                <select value={payMethodFilter} onChange={(e) => { setPage(1); setPayMethodFilter(e.target.value); }}>
                  <option value="ALL">All Methods</option>
                  {["UPI", "Cash", "Card", "Bank-Transfer", "Insurance", "Cheque"].map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              }
              actions={
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    downloadCsv(
                      "payments_export.csv",
                      ["Payment #", "Invoice #", "Patient", "Amount", "Method", "Reference", "Received By", "Date"],
                      payments.items.map((p) => [
                        p.payment_number,
                        p.invoice.invoice_number,
                        `${p.patient.first_name} ${p.patient.last_name}`,
                        p.amount,
                        p.payment_method,
                        p.transaction_reference || "",
                        p.receiver ? `${p.receiver.first_name} ${p.receiver.last_name}` : "",
                        formatDateTime(p.payment_date)
                      ])
                    )
                  }
                >
                  Download CSV
                </button>
              }
              page={payments.page}
              totalPages={payments.totalPages}
              total={payments.total}
              onPageChange={setPage}
              columns={[
                { header: "Payment #", render: (p) => <span className="mono">{p.payment_number}</span> },
                {
                  header: "Invoice #",
                  render: (p) => (
                    <button
                      type="button"
                      className="audit-link mono"
                      title="Open Professional Invoice (A4 / A5)"
                      onClick={() => setPreviewInv({ id: p.invoice.id })}
                    >
                      {p.invoice.invoice_number}
                    </button>
                  )
                },
                { header: "Patient", render: (p) => `${p.patient.first_name} ${p.patient.last_name}` },
                { header: "Amount", render: (p) => <strong>{formatCurrency(p.amount)}</strong> },
                { header: "Method", render: (p) => p.payment_method },
                { header: "Reference", render: (p) => <span className="mono">{p.transaction_reference || "—"}</span> },
                { header: "Received By", render: (p) => p.receiver ? `${p.receiver.first_name} ${p.receiver.last_name}` : "—" },
                { header: "Date", render: (p) => formatDateTime(p.payment_date) },
                {
                  header: "Last Updated",
                  render: (p) => (
                    <LastUpdatedCell
                      activity={p.last_activity}
                      onClick={() => openAuditHistory("payments", p.id, p.payment_number)}
                    />
                  )
                },
                {
                  header: "Action",
                  render: (p) => (
                    <div className="action-group">
                      <IconInvoiceButton
                        title="View, Download & Print Invoice (A4 / A5)"
                        onClick={() => setPreviewInv({ id: p.invoice.id })}
                      />
                      <IconViewButton
                        title="View Change History"
                        onClick={() => openAuditHistory("payments", p.id, p.payment_number)}
                      />
                    </div>
                  )
                }
              ]}
            />
          ) : (() => {
            const filteredRefunds = payments.refunds.filter((r) => {
              if (refundMethodFilter !== "ALL" && r.refund_method !== refundMethodFilter) return false;
              const q = refundSearch.trim().toLowerCase();
              if (!q) return true;
              return `${r.refund_number} ${r.invoice.invoice_number} ${r.patient.first_name} ${r.patient.last_name}`
                .toLowerCase()
                .includes(q);
            });
            const pagedRefunds = paginateList(filteredRefunds, refundPage, 10);
            return (
              <DataTable
                rows={pagedRefunds.items}
                rowKey={(r) => r.id}
                loading={loading}
                search={refundSearch}
                searchPlaceholder="Search refund #, invoice #, patient..."
                onSearchChange={(v) => { setRefundPage(1); setRefundSearch(v); }}
                filters={
                  <select value={refundMethodFilter} onChange={(e) => { setRefundPage(1); setRefundMethodFilter(e.target.value); }}>
                    <option value="ALL">All Methods</option>
                    {["Cash", "UPI", "Card", "Bank-Transfer"].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                }
                actions={
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() =>
                      downloadCsv(
                        "refunds_export.csv",
                        ["Refund #", "Invoice #", "Patient", "Amount", "Method", "Processed By", "Status"],
                        filteredRefunds.map((r) => [
                          r.refund_number,
                          r.invoice.invoice_number,
                          `${r.patient.first_name} ${r.patient.last_name}`,
                          r.refund_amount,
                          r.refund_method,
                          r.processor ? `${r.processor.first_name} ${r.processor.last_name}` : "",
                          r.status
                        ])
                      )
                    }
                  >
                    Download CSV
                  </button>
                }
                page={pagedRefunds.page}
                totalPages={pagedRefunds.totalPages}
                total={pagedRefunds.total}
                onPageChange={setRefundPage}
                columns={[
                  { header: "Refund #", render: (r) => <span className="mono">{r.refund_number}</span> },
                  {
                    header: "Invoice #",
                    render: (r) => (
                      <button
                        type="button"
                        className="audit-link mono"
                        title="Open Professional Invoice (A4 / A5)"
                        onClick={() => setPreviewInv({ id: r.invoice.id })}
                      >
                        {r.invoice.invoice_number}
                      </button>
                    )
                  },
                  { header: "Patient", render: (r) => `${r.patient.first_name} ${r.patient.last_name}` },
                  { header: "Amount", render: (r) => <strong>{formatCurrency(r.refund_amount)}</strong> },
                  { header: "Method", render: (r) => r.refund_method },
                  { header: "Processed By", render: (r) => r.processor ? `${r.processor.first_name} ${r.processor.last_name}` : "—" },
                  { header: "Status", render: (r) => <StatusBadge status={r.status} /> },
                  {
                    header: "Last Updated",
                    render: (r) => (
                      <LastUpdatedCell
                        activity={r.last_activity}
                        onClick={() => openAuditHistory("refunds", r.id, r.refund_number)}
                      />
                    )
                  },
                  {
                    header: "Action",
                    render: (r) => (
                      <div className="action-group">
                        <IconInvoiceButton
                          title="View, Download & Print Invoice (A4 / A5)"
                          onClick={() => setPreviewInv({ id: r.invoice.id })}
                        />
                        <IconViewButton
                          title="View Change History"
                          onClick={() => openAuditHistory("refunds", r.id, r.refund_number)}
                        />
                      </div>
                    )
                  }
                ]}
              />
            );
          })()}
        </>
      )}

      <Modal open={createOpen} title="Create Clinic Invoice" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreateInvoice(e)}>
          <div className="form-grid">
            <div className="form-field">
              <label>Patient *</label>
              <select name="patient_id" required>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.uhid})</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Billing Type</label>
              <select name="billing_type">
                <option>OPD</option><option>Physiotherapy-Session</option><option>Physiotherapy-Package</option><option>IPD</option><option>Combined</option>
              </select>
            </div>
            <div className="form-field"><label>Description *</label><input name="description" defaultValue="Consultation / Therapy Charge" required /></div>
            <div className="form-field"><label>Subtotal (₹) *</label><input name="subtotal_amount" type="number" min={1} defaultValue={600} required /></div>
            <div className="form-field"><label>Discount (₹)</label><input name="discount_amount" type="number" min={0} defaultValue={0} /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Generate Invoice</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(discountInv)} title={discountInv ? `Apply Discount — ${discountInv.invoice_number}` : ""} onClose={() => setDiscountInv(null)}>
        {discountInv && (
          <form onSubmit={(e) => void handleDiscount(e)}>
            <div className="form-field"><label>Total Discount Amount (₹)</label><input name="discount_amount" type="number" min={0} defaultValue={Number(discountInv.discount_amount)} required /></div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setDiscountInv(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Discount</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(payInv)} title={payInv ? `Collect Payment — ${payInv.invoice_number}` : ""} onClose={() => setPayInv(null)}>
        {payInv && (
          <form onSubmit={(e) => void handlePayment(e)}>
            <div className="form-grid">
              <div className="form-field"><label>Amount (₹) *</label><input name="amount" type="number" min={1} step="0.01" defaultValue={payInv.balance_amount} required /></div>
              <div className="form-field"><label>Method</label><select name="payment_method"><option>UPI</option><option>Card</option><option>Cash</option><option>Bank-Transfer</option><option>Insurance</option></select></div>
              <div className="form-field"><label>Reference #</label><input name="transaction_reference" placeholder="UTR / POS ref" /></div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setPayInv(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Record Payment</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(refundInv)} title={refundInv ? `Process Refund — ${refundInv.invoice_number}` : ""} onClose={() => setRefundInv(null)}>
        {refundInv && (
          <form onSubmit={(e) => void handleRefund(e)}>
            <div className="form-grid">
              <div className="form-field"><label>Refund Amount (₹) *</label><input name="refund_amount" type="number" min={1} step="0.01" defaultValue={Number(refundInv.paid_amount) - Number(refundInv.refunded_amount)} required /></div>
              <div className="form-field"><label>Refund Method</label><select name="refund_method"><option>Cash</option><option>UPI</option><option>Card</option><option>Bank-Transfer</option></select></div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setRefundInv(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Process Refund</button>
            </div>
          </form>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
      <InvoiceDocumentModal
        invoiceId={previewInv?.id ?? null}
        initialInvoice={previewInv?.initial}
        onClose={() => setPreviewInv(null)}
      />
    </>
  );
}
