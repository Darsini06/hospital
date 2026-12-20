import { useCallback, useEffect, useState } from "react";
import { DataTable } from "../components/DataTable";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatDateTime, paginateList } from "../services/api";
import type { PaginatedResult } from "../types/erp";

interface AuditEventRow {
  event_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  patient_label?: string;
  changed_fields: string[];
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
  timestamp: string;
}

interface NoteRow {
  note_id: string;
  note_type: string;
  title?: string | null;
  author_name?: string | null;
  author_role: string;
  patient_label?: string;
  content: string;
  created_at: string;
}

interface ActivityData {
  userActivity: Array<{
    event_id: string;
    user_name?: string | null;
    actor_role: string;
    action: string;
    module?: string | null;
    timestamp: string;
  }>;
  systemEvents: Array<{
    event_id: string;
    entity_type: string;
    action: string;
    additional_metadata?: Record<string, unknown> | null;
    timestamp: string;
  }>;
}

const ROLES = ["ALL", "Doctor", "Nurse", "Biller", "Receptionist", "Admin", "HR", "Accountant", "Watchman"];

export function AuditPage({ mode }: { mode: "events" | "notes" | "logs" }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isCrossDept = ["SUPER_ADMIN", "HOSPITAL_ADMIN", "HOSPITAL_OPS_MANAGER"].includes(
    user?.hierarchy?.tier ?? ""
  );
  const scopeLabel =
    user?.hierarchy?.tier === "MEDICAL_OPS_MANAGER"
      ? "Doctor Track Only"
      : `${user?.employeeType ?? "My Role"} Only`;
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [events, setEvents] = useState<PaginatedResult<AuditEventRow>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [noteTypeFilter, setNoteTypeFilter] = useState("ALL");
  const [noteSearch, setNoteSearch] = useState("");
  const [notePage, setNotePage] = useState(1);

  const [activity, setActivity] = useState<ActivityData>({ userActivity: [], systemEvents: [] });
  const [logTab, setLogTab] = useState<"activity" | "system">("activity");
  const [actSearch, setActSearch] = useState("");
  const [actRoleFilter, setActRoleFilter] = useState("ALL");
  const [actPage, setActPage] = useState(1);
  const [sysSearch, setSysSearch] = useState("");
  const [sysPage, setSysPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === "events") {
        const qs = new URLSearchParams({ page: String(page), pageSize: "10", search, role: roleFilter });
        setEvents(await api.get<PaginatedResult<AuditEventRow>>(`/audit/events?${qs.toString()}`));
      } else if (mode === "notes") {
        const res = await api.get<{ items: NoteRow[] }>("/audit/notes");
        setNotes(res.items);
      } else {
        setActivity(await api.get<ActivityData>("/audit/activity"));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  }, [mode, page, search, roleFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  if (mode === "notes") {
    const noteTypes = Array.from(new Set(notes.map((n) => n.note_type)));
    const filteredNotes = notes.filter((n) => {
      if (noteTypeFilter !== "ALL" && n.note_type !== noteTypeFilter) return false;
      const q = noteSearch.trim().toLowerCase();
      if (!q) return true;
      return `${n.title ?? ""} ${n.author_name ?? ""} ${n.patient_label ?? ""} ${n.content}`.toLowerCase().includes(q);
    });
    const pagedNotes = paginateList(filteredNotes, notePage, 10);
    return (
      <DataTable
        rows={pagedNotes.items}
        rowKey={(n) => n.note_id}
        loading={loading}
        search={noteSearch}
        searchPlaceholder="Search title, patient, author, content..."
        onSearchChange={(v) => { setNotePage(1); setNoteSearch(v); }}
        filters={
          <select value={noteTypeFilter} onChange={(e) => { setNotePage(1); setNoteTypeFilter(e.target.value); }}>
            <option value="ALL">All Note Types</option>
            {noteTypes.map((nt) => (
              <option key={nt}>{nt}</option>
            ))}
          </select>
        }
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              downloadCsv(
                "clinical_notes.csv",
                ["Type", "Title", "Author", "Role", "Patient", "Content", "Created"],
                filteredNotes.map((n) => [
                  n.note_type,
                  n.title || "Note",
                  n.author_name || "Staff",
                  n.author_role,
                  n.patient_label || "",
                  n.content,
                  formatDateTime(n.created_at)
                ])
              )
            }
          >
            Download CSV
          </button>
        }
        page={pagedNotes.page}
        totalPages={pagedNotes.totalPages}
        total={pagedNotes.total}
        onPageChange={setNotePage}
        columns={[
          { header: "Type", render: (n) => <StatusBadge status={n.note_type} tone="badge-primary" /> },
          { header: "Title", render: (n) => <strong>{n.title || "Note"}</strong> },
          {
            header: "Author (Role)",
            render: (n) => (
              <>
                {n.author_name || "Staff"} <StatusBadge status={n.author_role} tone="badge-purple" />
              </>
            )
          },
          { header: "Patient", render: (n) => n.patient_label || "—" },
          { header: "Content", render: (n) => n.content },
          { header: "Created", render: (n) => formatDateTime(n.created_at) }
        ]}
      />
    );
  }

  if (mode === "logs") {
    const filteredActivity = activity.userActivity.filter((a) => {
      if (actRoleFilter !== "ALL" && a.actor_role !== actRoleFilter) return false;
      const q = actSearch.trim().toLowerCase();
      if (!q) return true;
      return `${a.user_name ?? ""} ${a.actor_role} ${a.action} ${a.module ?? ""}`.toLowerCase().includes(q);
    });
    const pagedActivity = paginateList(filteredActivity, actPage, 10);

    const filteredSystem = activity.systemEvents.filter((s) => {
      const q = sysSearch.trim().toLowerCase();
      if (!q) return true;
      return `${s.action} ${s.entity_type} ${JSON.stringify(s.additional_metadata ?? {})}`.toLowerCase().includes(q);
    });
    const pagedSystem = paginateList(filteredSystem, sysPage, 10);

    return (
      <>
        <div className="tabs" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`tab-pill ${logTab === "activity" ? "active" : ""}`}
            onClick={() => setLogTab("activity")}
          >
            User Activity Logs ({activity.userActivity.length})
          </button>
          {isCrossDept && (
            <button
              type="button"
              className={`tab-pill ${logTab === "system" ? "active" : ""}`}
              onClick={() => setLogTab("system")}
            >
              System Event Logs ({activity.systemEvents.length})
            </button>
          )}
        </div>

        {logTab === "activity" ? (
          <DataTable
            rows={pagedActivity.items}
            rowKey={(a) => a.event_id}
            loading={loading}
            search={actSearch}
            searchPlaceholder="Search user, action, module..."
            onSearchChange={(v) => { setActPage(1); setActSearch(v); }}
            filters={
              isCrossDept ? (
                <select value={actRoleFilter} onChange={(e) => { setActPage(1); setActRoleFilter(e.target.value); }}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r === "ALL" ? "All Roles" : `Role: ${r}`}</option>
                  ))}
                </select>
              ) : (
                <StatusBadge status={`Showing: ${scopeLabel}`} tone="badge-primary" />
              )
            }
            actions={
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadCsv(
                    "user_activity_logs.csv",
                    ["User", "Role", "Action", "Module", "Time"],
                    filteredActivity.map((a) => [a.user_name || "Staff", a.actor_role, a.action, a.module || "", formatDateTime(a.timestamp)])
                  )
                }
              >
                Download CSV
              </button>
            }
            page={pagedActivity.page}
            totalPages={pagedActivity.totalPages}
            total={pagedActivity.total}
            onPageChange={setActPage}
            columns={[
              { header: "User", render: (a) => <strong>{a.user_name || "Staff"}</strong> },
              { header: "Role", render: (a) => <StatusBadge status={a.actor_role} tone="badge-purple" /> },
              { header: "Action", render: (a) => <StatusBadge status={a.action} tone="badge-blue" /> },
              { header: "Module", render: (a) => <span className="mono">{a.module || "—"}</span> },
              { header: "Time", render: (a) => <span style={{ fontSize: 12, color: "var(--muted)" }}>{formatDateTime(a.timestamp)}</span> }
            ]}
          />
        ) : (
          <DataTable
            rows={pagedSystem.items}
            rowKey={(s) => s.event_id}
            loading={loading}
            search={sysSearch}
            searchPlaceholder="Search event, source, metadata..."
            onSearchChange={(v) => { setSysPage(1); setSysSearch(v); }}
            actions={
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadCsv(
                    "system_event_logs.csv",
                    ["Event", "Source", "Details", "Time"],
                    filteredSystem.map((s) => [s.action, s.entity_type, JSON.stringify(s.additional_metadata ?? {}), formatDateTime(s.timestamp)])
                  )
                }
              >
                Download CSV
              </button>
            }
            page={pagedSystem.page}
            totalPages={pagedSystem.totalPages}
            total={pagedSystem.total}
            onPageChange={setSysPage}
            columns={[
              { header: "Event", render: (s) => <StatusBadge status={s.action} tone="badge-green" /> },
              { header: "Source", render: (s) => <span className="mono">{s.entity_type}</span> },
              { header: "Details", render: (s) => <span className="mono" style={{ fontSize: 11 }}>{JSON.stringify(s.additional_metadata ?? {})}</span> },
              { header: "Time", render: (s) => <span style={{ fontSize: 12, color: "var(--muted)" }}>{formatDateTime(s.timestamp)}</span> }
            ]}
          />
        )}
      </>
    );
  }

  return (
    <DataTable
      rows={events.items}
      rowKey={(e) => e.event_id}
      loading={loading}
      search={search}
      searchPlaceholder="Search actor, entity, action..."
      onSearchChange={(v) => { setPage(1); setSearch(v); }}
      filters={
        isCrossDept ? (
          <select value={roleFilter} onChange={(e) => { setPage(1); setRoleFilter(e.target.value); }}>
            {ROLES.map((r) => (
              <option key={r} value={r}>{r === "ALL" ? "All Roles" : `Role: ${r}`}</option>
            ))}
          </select>
        ) : (
          <StatusBadge status={`Showing: ${scopeLabel}`} tone="badge-primary" />
        )
      }
      actions={
        <button
          type="button"
          className="btn btn-outline"
          onClick={() =>
            downloadCsv(
              "audit_events.csv",
              ["Event ID", "Actor", "Role", "Action", "Entity", "Patient", "Fields", "Timestamp"],
              events.items.map((e) => [
                e.event_id,
                e.actor_name,
                e.actor_role,
                e.action,
                e.entity_type,
                e.patient_label ?? "",
                e.changed_fields.join("; "),
                e.timestamp
              ])
            )
          }
        >
          Download CSV
        </button>
      }
      page={events.page}
      totalPages={events.totalPages}
      total={events.total}
      onPageChange={setPage}
      columns={[
        {
          header: "Who (Role)",
          render: (e) => (
            <>
              <strong>{e.actor_name}</strong> <StatusBadge status={e.actor_role} tone="badge-purple" />
            </>
          )
        },
        { header: "Action", render: (e) => <StatusBadge status={e.action} tone="badge-blue" /> },
        { header: "Entity", render: (e) => <span className="mono">{e.entity_type}</span> },
        { header: "Patient", render: (e) => e.patient_label || "—" },
        {
          header: "Changed Fields & Diff",
          render: (e) => (
            <div className="mono" style={{ fontSize: 11 }}>
              <div><strong>Fields:</strong> {e.changed_fields.join(", ") || "—"}</div>
              {e.old_values && <div><strong>Old:</strong> {JSON.stringify(e.old_values)}</div>}
              {e.new_values && <div><strong>New:</strong> {JSON.stringify(e.new_values)}</div>}
            </div>
          )
        },
        { header: "Timestamp", render: (e) => <span style={{ fontSize: 12, color: "var(--muted)" }}>{formatDateTime(e.timestamp)}</span> }
      ]}
    />
  );
}
