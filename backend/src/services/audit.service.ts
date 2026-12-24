import crypto from "crypto";
import { Prisma } from "@prisma/client";
import mongoose from "mongoose";
import { prisma } from "../config/databases";
import { env } from "../config/env";
import {
  AuditEventModel,
  SystemEventLogModel,
  UserActivityLogModel
} from "../models/mongo.models";
import type { AuthenticatedUser } from "../types/auth.types";

export interface AuditInput {
  hospitalId?: string | null;
  actor?: AuthenticatedUser | null;
  entityType: string;
  entityId?: string | null;
  patientId?: string | null;
  treatmentId?: string | null;
  billingId?: string | null;
  action: string;
  changedFields?: string[];
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
}

/**
 * Inserts an audit event into PostgreSQL audit_outbox inside the active transaction.
 */
export async function queueOutboxEvent(
  tx: Prisma.TransactionClient,
  input: AuditInput
): Promise<string> {
  const row = await tx.auditOutbox.create({
    data: {
      hospital_id: input.hospitalId ?? input.actor?.hospitalId ?? null,
      actor_id: input.actor?.userId ?? null,
      actor_role: input.actor?.actorRole ?? "System",
      actor_name: input.actor?.fullName ?? "System",
      entity_type: input.entityType,
      entity_id: input.entityId ?? null,
      patient_id: input.patientId ?? null,
      treatment_id: input.treatmentId ?? null,
      billing_id: input.billingId ?? null,
      action: input.action,
      changed_fields: input.changedFields ?? [],
      old_values: (input.oldValues ?? Prisma.DbNull) as Prisma.InputJsonValue,
      new_values: (input.newValues ?? Prisma.DbNull) as Prisma.InputJsonValue,
      request_id: input.requestId ?? null,
      additional_metadata: (input.metadata ?? Prisma.DbNull) as Prisma.InputJsonValue,
      status: "Pending"
    },
    select: { event_id: true }
  });

  return row.event_id;
}

/**
 * Directly writes audit_events for MongoDB-only document writes (clinical notes, medical histories, care logs).
 */
export async function recordMongoAudit(input: AuditInput): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  await AuditEventModel.create({
    hospital_id: input.hospitalId ?? input.actor?.hospitalId ?? null,
    event_id: crypto.randomUUID(),
    actor_id: input.actor?.userId ?? null,
    actor_role: input.actor?.actorRole ?? "System",
    actor_name: input.actor?.fullName ?? "System",
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    patient_id: input.patientId ?? null,
    treatment_id: input.treatmentId ?? null,
    billing_id: input.billingId ?? null,
    action: input.action,
    changed_fields: input.changedFields ?? [],
    old_values: input.oldValues ?? null,
    new_values: input.newValues ?? null,
    timestamp: new Date(),
    request_id: input.requestId ?? null,
    additional_metadata: input.metadata ?? null
  });
}

export async function logUserActivity(params: {
  hospitalId?: string | null;
  userId?: string | null;
  userName?: string | null;
  actorRole: string;
  action: string;
  module?: string | null;
  entityId?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown> | null;
}): Promise<void> {
  if (mongoose.connection.readyState !== 1) return;
  await UserActivityLogModel.create({
    hospital_id: params.hospitalId ?? null,
    event_id: crypto.randomUUID(),
    user_id: params.userId ?? null,
    user_name: params.userName ?? null,
    actor_role: params.actorRole,
    action: params.action,
    module: params.module ?? null,
    entity_id: params.entityId ?? null,
    timestamp: new Date(),
    request_id: params.requestId ?? null,
    additional_metadata: params.metadata ?? null
  });
}

let isFlushing = false;

/**
 * Background worker batch processor: delivers pending audit_outbox rows to MongoDB idempotently
 * and deletes processed rows from PostgreSQL.
 */
export async function flushOutboxBatch(): Promise<number> {
  if (isFlushing || mongoose.connection.readyState !== 1) return 0;
  isFlushing = true;
  let syncedCount = 0;

  try {
    const pending = await prisma.auditOutbox.findMany({
      where: {
        status: { in: ["Pending", "Failed"] },
        next_retry_at: { lte: new Date() }
      },
      orderBy: { created_at: "asc" },
      take: 50
    });

    for (const evt of pending) {
      try {
        await AuditEventModel.findOneAndUpdate(
          { event_id: evt.event_id },
          {
            $setOnInsert: {
              hospital_id: evt.hospital_id ?? null,
              event_id: evt.event_id,
              actor_id: evt.actor_id,
              actor_role: evt.actor_role,
              actor_name: evt.actor_name,
              entity_type: evt.entity_type,
              entity_id: evt.entity_id,
              patient_id: evt.patient_id,
              treatment_id: evt.treatment_id,
              billing_id: evt.billing_id,
              action: evt.action,
              changed_fields: evt.changed_fields,
              old_values: evt.old_values ?? null,
              new_values: evt.new_values ?? null,
              timestamp: evt.created_at,
              request_id: evt.request_id,
              additional_metadata: evt.additional_metadata ?? null
            }
          },
          { upsert: true }
        );

        await prisma.auditOutbox.delete({ where: { event_id: evt.event_id } });
        syncedCount += 1;
      } catch (err) {
        const retries = evt.retry_count + 1;
        const backoffMs = Math.min(60000, 2000 * 2 ** Math.min(retries, 5));
        await prisma.auditOutbox.update({
          where: { event_id: evt.event_id },
          data: {
            status: "Failed",
            retry_count: retries,
            next_retry_at: new Date(Date.now() + backoffMs),
            last_error: err instanceof Error ? err.message : "Mongo sync failed"
          }
        });
      }
    }

    if (syncedCount > 0) {
      await SystemEventLogModel.create({
        event_id: crypto.randomUUID(),
        entity_type: "audit_sync",
        action: "AUDIT_BATCH_SYNCED",
        timestamp: new Date(),
        additional_metadata: { synced_count: syncedCount }
      });
    }
  } finally {
    isFlushing = false;
  }

  return syncedCount;
}

export function startOutboxWorker(): NodeJS.Timeout {
  return setInterval(() => {
    void flushOutboxBatch();
  }, env.OUTBOX_POLL_MS);
}

export interface LastActivitySummary {
  actor_name: string;
  actor_role: string;
  action: string;
  timestamp: string;
}

export interface EntityAuditEvent {
  event_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  changed_fields: string[];
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  timestamp: string;
}

export async function attachLastActivity<T extends Record<string, any>>(
  entityType: string,
  rows: T[],
  getFallbackEmployeeId?: (row: T) => string | null | undefined
): Promise<Array<T & { last_activity: LastActivitySummary | null }>> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => String(r.id)).filter(Boolean);

  const [mongoEvents, outboxEvents] = await Promise.all([
    mongoose.connection.readyState === 1 && ids.length > 0
      ? AuditEventModel.find({ entity_type: entityType, entity_id: { $in: ids } })
          .sort({ timestamp: -1 })
          .lean()
      : Promise.resolve([]),
    ids.length > 0
      ? prisma.auditOutbox.findMany({
          where: { entity_type: entityType, entity_id: { in: ids } },
          orderBy: { created_at: "desc" }
        })
      : Promise.resolve([])
  ]);

  const latestMap = new Map<string, LastActivitySummary>();
  for (const evt of outboxEvents) {
    if (!evt.entity_id || latestMap.has(evt.entity_id)) continue;
    latestMap.set(evt.entity_id, {
      actor_name: evt.actor_name || "System",
      actor_role: evt.actor_role || "System",
      action: evt.action,
      timestamp: evt.created_at.toISOString()
    });
  }
  for (const evt of mongoEvents) {
    if (!evt.entity_id) continue;
    const prev = latestMap.get(evt.entity_id);
    const ts = new Date(evt.timestamp).toISOString();
    if (!prev || ts > prev.timestamp) {
      latestMap.set(evt.entity_id, {
        actor_name: evt.actor_name || "System",
        actor_role: evt.actor_role || "System",
        action: evt.action,
        timestamp: ts
      });
    }
  }

  const fallbackEmpIds = Array.from(
    new Set(
      rows
        .filter((r) => !latestMap.has(String(r.id)))
        .map((r) =>
          getFallbackEmployeeId
            ? getFallbackEmployeeId(r)
            : (r.updated_by ?? r.created_by ?? null)
        )
        .filter((id): id is string => Boolean(id))
    )
  );
  const empMap = new Map<string, { name: string; role: string }>();
  if (fallbackEmpIds.length > 0) {
    const emps = await prisma.employee.findMany({
      where: { id: { in: fallbackEmpIds } },
      select: { id: true, first_name: true, last_name: true, employee_type: true }
    });
    for (const e of emps) {
      empMap.set(e.id, { name: `${e.first_name} ${e.last_name}`, role: e.employee_type });
    }
  }

  return rows.map((r) => {
    const id = String(r.id);
    let summary = latestMap.get(id) ?? null;
    if (!summary) {
      const empId = getFallbackEmployeeId
        ? getFallbackEmployeeId(r)
        : (r.updated_by ?? r.created_by ?? null);
      const emp = empId ? empMap.get(empId) : undefined;
      if (emp) {
        const tsVal = r.updated_at ?? r.created_at ?? new Date();
        summary = {
          actor_name: emp.name,
          actor_role: emp.role,
          action: r.updated_at && r.created_at && new Date(r.updated_at) > new Date(r.created_at) ? "UPDATE" : "CREATE",
          timestamp: new Date(tsVal).toISOString()
        };
      }
    }
    return { ...r, last_activity: summary };
  });
}

export async function getEntityAuditTimeline(
  entityType: string,
  entityId: string
): Promise<EntityAuditEvent[]> {
  const [mongoEvents, outboxEvents] = await Promise.all([
    mongoose.connection.readyState === 1
      ? AuditEventModel.find({ entity_type: entityType, entity_id: entityId })
          .sort({ timestamp: -1 })
          .lean()
      : Promise.resolve([]),
    prisma.auditOutbox.findMany({
      where: { entity_type: entityType, entity_id: entityId },
      orderBy: { created_at: "desc" }
    })
  ]);

  const byId = new Map<string, EntityAuditEvent>();
  for (const evt of outboxEvents) {
    byId.set(evt.event_id, {
      event_id: evt.event_id,
      actor_name: evt.actor_name || "System",
      actor_role: evt.actor_role || "System",
      action: evt.action,
      changed_fields: evt.changed_fields ?? [],
      old_values: (evt.old_values as Record<string, unknown> | null) ?? null,
      new_values: (evt.new_values as Record<string, unknown> | null) ?? null,
      timestamp: evt.created_at.toISOString()
    });
  }
  for (const evt of mongoEvents) {
    byId.set(evt.event_id, {
      event_id: evt.event_id,
      actor_name: evt.actor_name || "System",
      actor_role: evt.actor_role || "System",
      action: evt.action,
      changed_fields: evt.changed_fields ?? [],
      old_values: (evt.old_values as Record<string, unknown> | null) ?? null,
      new_values: (evt.new_values as Record<string, unknown> | null) ?? null,
      timestamp: new Date(evt.timestamp).toISOString()
    });
  }

  return Array.from(byId.values()).sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1));
}
