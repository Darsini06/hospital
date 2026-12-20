import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatCurrency, formatDateTime, paginateList } from "../services/api";
import type { LastActivitySummary, PaginatedResult } from "../types/erp";

interface AccountRow {
  id: string;
  account_code: string;
  account_name: string;
  account_type: string;
  last_activity?: LastActivitySummary | null;
}

interface TransactionRow {
  id: string;
  transaction_number: string;
  transaction_date: string;
  transaction_type: string;
  amount: string | number;
  payment_mode: string;
  category: string;
  account: AccountRow;
  department?: { name: string } | null;
  last_activity?: LastActivitySummary | null;
}

export function FinancePage({ mode }: { mode: "ledger" | "accounts" }) {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [ledger, setLedger] = useState<
    PaginatedResult<TransactionRow> & { summary: { income: number; expense: number; netBalance: number } }
  >({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1,
    summary: { income: 0, expense: 0, netBalance: 0 }
  });

  const [addOpen, setAddOpen] = useState(false);
  const [addAccountOpen, setAddAccountOpen] = useState(false);
  const [acctSearch, setAcctSearch] = useState("");
  const [acctTypeFilter, setAcctTypeFilter] = useState("ALL");
  const [acctPage, setAcctPage] = useState(1);

  const loadAccounts = useCallback(() => {
    api
      .get<{ items: AccountRow[] }>("/finance/accounts")
      .then((accts) => setAccounts(accts.items))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === "ledger") {
        const qs = new URLSearchParams({ page: String(page), pageSize: "10", search, type: typeFilter });
        setLedger(
          await api.get<typeof ledger>(`/finance/transactions?${qs.toString()}`)
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load finance data");
    } finally {
      setLoading(false);
    }
  }, [mode, page, search, typeFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAddTx = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/finance/transactions", {
        transaction_type: f.get("transaction_type"),
        account_id: f.get("account_id"),
        amount: Number(f.get("amount")),
        payment_mode: f.get("payment_mode"),
        category: f.get("category")
      });
      showToast("Financial transaction recorded");
      setAddOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to post entry");
    }
  };

  const handleAddAccount = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/finance/accounts", {
        account_code: f.get("account_code"),
        account_name: f.get("account_name"),
        account_type: f.get("account_type")
      });
      showToast("Financial account created");
      setAddAccountOpen(false);
      loadAccounts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create account");
    }
  };

  const deleteAccount = async (a: AccountRow) => {
    try {
      await api.del(`/finance/accounts/${a.id}`);
      showToast(`Account ${a.account_code} deactivated / deleted`);
      loadAccounts();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const deleteTransaction = async (t: TransactionRow) => {
    try {
      await api.del(`/finance/transactions/${t.id}`);
      showToast(`Transaction ${t.transaction_number} deleted`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  if (mode === "accounts") {
    const filteredAccts = accounts.filter((a) => {
      if (acctTypeFilter !== "ALL" && a.account_type !== acctTypeFilter) return false;
      const q = acctSearch.trim().toLowerCase();
      if (!q) return true;
      return `${a.account_code} ${a.account_name} ${a.account_type}`.toLowerCase().includes(q);
    });
    const pagedAccts = paginateList(filteredAccts, acctPage, 10);
    return (
      <>
        <DataTable
          rows={pagedAccts.items}
          rowKey={(a) => a.id}
          loading={loading}
          search={acctSearch}
          searchPlaceholder="Search account code or name..."
          onSearchChange={(v) => { setAcctPage(1); setAcctSearch(v); }}
          filters={
            <select value={acctTypeFilter} onChange={(e) => { setAcctPage(1); setAcctTypeFilter(e.target.value); }}>
              <option value="ALL">All Types</option>
              {["Asset", "Income", "Expense", "Liability", "Equity"].map((t) => (
                <option key={t}>{t}</option>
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
                    "chart_of_accounts.csv",
                    ["Account Code", "Account Name", "Type"],
                    filteredAccts.map((a) => [a.account_code, a.account_name, a.account_type])
                  )
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!can("finance", "manage")}
                onClick={() => setAddAccountOpen(true)}
              >
                + New Account
              </button>
            </>
          }
          page={pagedAccts.page}
          totalPages={pagedAccts.totalPages}
          total={pagedAccts.total}
          onPageChange={setAcctPage}
          columns={[
            { header: "Code", render: (a) => <span className="mono">{a.account_code}</span> },
            { header: "Account Name", render: (a) => <strong>{a.account_name}</strong> },
            { header: "Type", render: (a) => <StatusBadge status={a.account_type} tone="badge-primary" /> },
            {
              header: "Last Updated",
              render: (a) => (
                <LastUpdatedCell
                  activity={a.last_activity}
                  onClick={() => void openAuditHistory("financial_accounts", a.id, `${a.account_code} — ${a.account_name}`)}
                />
              )
            },
            {
              header: "Actions",
              render: (a) => (
                <div className="action-group">
                  <IconViewButton
                    title="View Account Audit"
                    onClick={() => void openAuditHistory("financial_accounts", a.id, `${a.account_code}`)}
                  />
                  <IconDeleteButton
                    title="Delete / Deactivate Account"
                    disabled={!can("finance", "manage")}
                    onClick={() => void deleteAccount(a)}
                  />
                </div>
              )
            }
          ]}
        />

        <Modal open={addAccountOpen} title="Add Chart of Account" onClose={() => setAddAccountOpen(false)}>
          <form onSubmit={(e) => void handleAddAccount(e)}>
            <div className="form-grid">
              <div className="form-field"><label>Account Code *</label><input name="account_code" placeholder="e.g. 4050" required /></div>
              <div className="form-field"><label>Account Name *</label><input name="account_name" placeholder="e.g. Rehabilitation Equipment Sales" required /></div>
              <div className="form-field">
                <label>Account Type *</label>
                <select name="account_type">
                  <option>Income</option><option>Expense</option><option>Asset</option><option>Liability</option><option>Equity</option>
                </select>
              </div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setAddAccountOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Create Account</button>
            </div>
          </form>
        </Modal>

        <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
      </>
    );
  }

  return (
    <>
      <div className="kpi-grid">
        <StatCard label="Total Income" value={formatCurrency(ledger.summary.income)} color="var(--green)" />
        <StatCard label="Total Expenses" value={formatCurrency(ledger.summary.expense)} color="var(--red)" />
        <StatCard label="Net Clinic Balance" value={formatCurrency(ledger.summary.netBalance)} color="var(--primary)" />
      </div>

      <DataTable
        rows={ledger.items}
        rowKey={(t) => t.id}
        loading={loading}
        search={search}
        searchPlaceholder="Search tx #, category, mode..."
        onSearchChange={(v) => { setPage(1); setSearch(v); }}
        filters={
          <select value={typeFilter} onChange={(e) => { setPage(1); setTypeFilter(e.target.value); }}>
            <option value="ALL">All Types</option>
            <option value="Income">Income</option>
            <option value="Expense">Expense</option>
            <option value="Transfer">Transfer</option>
          </select>
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "financial_ledger.csv",
                  ["Tx #", "Date", "Type", "Account", "Category", "Mode", "Amount"],
                  ledger.items.map((t) => [
                    t.transaction_number,
                    t.transaction_date,
                    t.transaction_type,
                    t.account.account_name,
                    t.category,
                    t.payment_mode,
                    t.amount
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!can("finance", "manage")}
              onClick={() => setAddOpen(true)}
            >
              + Add Income / Expense
            </button>
          </>
        }
        page={ledger.page}
        totalPages={ledger.totalPages}
        total={ledger.total}
        onPageChange={setPage}
        columns={[
          { header: "Tx #", render: (t) => <span className="mono">{t.transaction_number}</span> },
          { header: "Date", render: (t) => formatDateTime(t.transaction_date) },
          { header: "Type", render: (t) => <StatusBadge status={t.transaction_type} /> },
          { header: "Account", render: (t) => t.account.account_name },
          { header: "Category", render: (t) => t.category },
          { header: "Mode", render: (t) => t.payment_mode },
          { header: "Amount", render: (t) => <strong>{formatCurrency(t.amount)}</strong> },
          {
            header: "Last Updated",
            render: (t) => (
              <LastUpdatedCell
                activity={t.last_activity}
                onClick={() => void openAuditHistory("financial_transactions", t.id, `${t.transaction_number}`)}
              />
            )
          },
          {
            header: "Actions",
            render: (t) => (
              <div className="action-group">
                <IconViewButton
                  title="View Entry Audit"
                  onClick={() => void openAuditHistory("financial_transactions", t.id, `${t.transaction_number}`)}
                />
                <IconDeleteButton
                  title="Delete Manual Entry"
                  disabled={!can("finance", "manage")}
                  onClick={() => void deleteTransaction(t)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal open={addOpen} title="Record Clinic Income / Expense" onClose={() => setAddOpen(false)}>
        <form onSubmit={(e) => void handleAddTx(e)}>
          <div className="form-grid">
            <div className="form-field">
              <label>Type</label>
              <select name="transaction_type"><option>Expense</option><option>Income</option><option>Transfer</option></select>
            </div>
            <div className="form-field">
              <label>Account</label>
              <select name="account_id">
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.account_code} — {a.account_name}</option>
                ))}
              </select>
            </div>
            <div className="form-field"><label>Amount (₹) *</label><input name="amount" type="number" min={1} required /></div>
            <div className="form-field">
              <label>Mode</label>
              <select name="payment_mode"><option>Bank</option><option>Cash</option><option>UPI</option><option>Card</option><option>Cheque</option></select>
            </div>
            <div className="form-field"><label>Category *</label><input name="category" defaultValue="Clinic-Utilities" required /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setAddOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Post Entry</button>
          </div>
        </form>
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
