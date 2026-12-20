import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Edit2,
  History,
  Loader2,
  Plus,
  Power,
  RefreshCw,
  Search,
  Stethoscope,
} from 'lucide-react';
import { useBillingAuth as useAuth } from '../../hooks/useBillingAuth';
import {
  createTreatment,
  getTreatments,
  setTreatmentActiveStatus,
  updateTreatment,
} from '../../services/treatmentService';
import { formatBillDateTime, formatINR, getTodayDateString } from '../../utils/billingFormatters';
import { downloadCsv } from '../../utils/csv';
import TreatmentFormModal from '../../components/billing/TreatmentFormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ToastBanner from '../../components/common/ToastBanner';
import Pagination from '../../components/common/Pagination';
import AuditHistoryModal from '../../components/common/AuditHistoryModal';

const ITEMS_PER_PAGE = 10;

export default function TreatmentsPage() {
  const { user } = useAuth();
  const [treatments, setTreatments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // 'ALL' | 'ACTIVE' | 'INACTIVE'
  const [currentPage, setCurrentPage] = useState(1);
  const [toast, setToast] = useState(null);

  const [modalState, setModalState] = useState({ open: false, mode: 'create', item: null });
  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggling, setToggling] = useState(false);
  const [auditItem, setAuditItem] = useState(null);

  const loadTreatments = async () => {
    setLoading(true);
    try {
      const data = await getTreatments();
      setTreatments(data);
    } catch (err) {
      setToast({ type: 'error', message: err?.message || 'Failed to load treatments.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTreatments();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return treatments.filter((t) => {
      if (statusFilter === 'ACTIVE' && !t.isActive) return false;
      if (statusFilter === 'INACTIVE' && t.isActive) return false;
      if (q) {
        const matchName = t.treatmentName.toLowerCase().includes(q);
        const matchCode = String(t.treatmentCode || t.treatmentId || '').toLowerCase().includes(q);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });
  }, [treatments, search, statusFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter]);

  const paginatedTreatments = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filtered.slice(start, start + ITEMS_PER_PAGE);
  }, [filtered, currentPage]);

  const handleSaveTreatment = async (payload) => {
    if (modalState.mode === 'edit' && modalState.item) {
      const updated = await updateTreatment(
        modalState.item.docId || modalState.item.treatmentId,
        payload,
        user
      );
      setTreatments((prev) =>
        prev.map((t) =>
          (t.docId || t.treatmentId) === (updated.docId || updated.treatmentId) ? updated : t
        )
      );
      setToast({
        type: 'success',
        message: `Updated ${updated.treatmentCode} — "${updated.treatmentName}" (${formatINR(updated.fee)}).`,
      });
    } else {
      const created = await createTreatment(payload, user);
      setTreatments((prev) =>
        [...prev, created].sort((a, b) => a.treatmentName.localeCompare(b.treatmentName))
      );
      setToast({
        type: 'success',
        message: `Added ${created.treatmentCode} — "${created.treatmentName}" (${formatINR(created.fee)}).`,
      });
    }
  };

  const handleConfirmToggle = async () => {
    if (!toggleTarget) return;
    setToggling(true);
    try {
      const nextStatus = !toggleTarget.isActive;
      const updated = await setTreatmentActiveStatus(
        toggleTarget.docId || toggleTarget.treatmentId,
        nextStatus,
        user
      );
      setTreatments((prev) =>
        prev.map((t) =>
          (t.docId || t.treatmentId) === (updated.docId || updated.treatmentId) ? updated : t
        )
      );
      setToast({
        type: 'success',
        message: `"${updated.treatmentName}" (${updated.treatmentCode}) ${updated.isActive ? 'activated' : 'deactivated'}.`,
      });
      setToggleTarget(null);
    } catch (err) {
      setToast({ type: 'error', message: err?.message || 'Unable to change status.' });
    } finally {
      setToggling(false);
    }
  };

  const handleDownloadCsv = () => {
    if (filtered.length === 0) {
      setToast({ type: 'error', message: 'No treatments available to export.' });
      return;
    }
    const headers = [
      'Treatment ID',
      'Treatment Name',
      'Fee (INR)',
      'Status',
      'Added By',
      'Created At',
      'Last Updated',
    ];
    const rows = filtered.map((t) => [
      t.treatmentCode || t.treatmentId,
      t.treatmentName,
      t.fee,
      t.isActive ? 'Active' : 'Inactive',
      t.createdByName || 'Staff',
      formatBillDateTime(t.createdAt),
      formatBillDateTime(t.updatedAt),
    ]);
    downloadCsv(headers, rows, `clinic-treatments-${getTodayDateString()}.csv`);
    setToast({ type: 'success', message: `Downloaded ${filtered.length} treatment(s) to CSV.` });
  };

  return (
    <div className="space-y-6">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-slate-900">
            Treatment Management
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadTreatments}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={loading || filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>Download CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setModalState({ open: true, mode: 'create', item: null })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 hover:bg-clinic-800 text-white text-sm font-semibold shadow-sm"
          >
            <Plus className="w-4 h-4" />
            <span>Add Treatment</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by treatment name or ID (e.g. laser_01)..."
            className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-clinic-600/30 focus:border-clinic-700"
          />
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { key: 'ALL', label: `All (${treatments.length})` },
            { key: 'ACTIVE', label: `Active (${treatments.filter((t) => t.isActive).length})` },
            { key: 'INACTIVE', label: `Inactive (${treatments.filter((t) => !t.isActive).length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${statusFilter === tab.key
                ? 'bg-clinic-700 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Treatments Table */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 flex flex-col items-center justify-center text-slate-500 gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-clinic-700" />
          <p className="text-sm font-medium">Loading treatments...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center">
            <Stethoscope className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">No Treatments Found</h3>
          <p className="text-sm text-slate-500">
            Add your first clinic treatment so staff can select it while creating bills.
          </p>
          <button
            type="button"
            onClick={() => setModalState({ open: true, mode: 'create', item: null })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-clinic-700 text-white text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            Add First Treatment
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3.5 px-5">Treatment ID</th>
                  <th className="py-3.5 px-4">Treatment Name</th>
                  <th className="py-3.5 px-4 text-right">Fee</th>
                  <th className="py-3.5 px-4">Status</th>
                  <th className="py-3.5 px-4">Added By</th>
                  <th className="py-3.5 px-4">Last Updated</th>
                  <th className="py-3.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginatedTreatments.map((t) => (
                  <tr key={t.docId || t.treatmentId} className="hover:bg-slate-50/80">
                    <td className="py-3.5 px-5">
                      <span className="inline-block px-2.5 py-1 rounded-lg bg-clinic-50 border border-clinic-200 text-clinic-800 font-mono text-xs font-bold">
                        {t.treatmentCode || t.treatmentId}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      {t.treatmentName}
                    </td>
                    <td className="py-3.5 px-4 text-right font-bold text-slate-900">
                      {formatINR(t.fee)}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${t.isActive
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-600'
                          }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {t.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-600">
                      {t.createdByName || 'Staff'}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <button
                        type="button"
                        onClick={() => setAuditItem(t)}
                        title="Click to view full update history (who, how, when, what changed)"
                        className="text-left group inline-flex flex-col rounded-lg px-2 py-1 -mx-2 -my-1 hover:bg-clinic-50 transition"
                      >
                        <span className="inline-flex items-center gap-1 font-semibold text-clinic-700 group-hover:underline">
                          <History className="w-3.5 h-3.5" />
                          {formatBillDateTime(t.updatedAt)}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          By {t.updatedByName || t.createdByName || 'Staff'}
                        </span>
                      </button>
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setModalState({ open: true, mode: 'edit', item: t })}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setToggleTarget(t)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${t.isActive
                            ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                            }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                          {t.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={currentPage}
            totalItems={filtered.length}
            itemsPerPage={ITEMS_PER_PAGE}
            onPageChange={setCurrentPage}
            itemLabel="treatments"
          />
        </div>
      )}

      <TreatmentFormModal
        isOpen={modalState.open}
        mode={modalState.mode}
        initialTreatment={modalState.item}
        onClose={() => setModalState({ open: false, mode: 'create', item: null })}
        onSave={handleSaveTreatment}
      />

      <ConfirmDialog
        isOpen={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate Treatment?' : 'Activate Treatment?'}
        message={
          toggleTarget?.isActive
            ? `Deactivating "${toggleTarget?.treatmentName}" (${toggleTarget?.treatmentCode}) hides it from the New Bill dropdown. Previous bills keep their saved snapshots.`
            : `Activating "${toggleTarget?.treatmentName}" (${toggleTarget?.treatmentCode}) makes it selectable in the New Bill dropdown.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate' : 'Activate'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
        loading={toggling}
        onCancel={() => setToggleTarget(null)}
        onConfirm={handleConfirmToggle}
      />

      <AuditHistoryModal
        isOpen={Boolean(auditItem)}
        title={
          auditItem
            ? `Update History — ${auditItem.treatmentName} (${auditItem.treatmentCode})`
            : 'Treatment Update History'
        }
        subtitle="Tracks who updated, how it was updated, when, and exact field changes."
        entries={auditItem?.auditLog || []}
        onClose={() => setAuditItem(null)}
      />
    </div>
  );
}
