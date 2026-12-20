// ============================================================================
// Physiotherapy & Hospital ERP (Single Clinic) — MongoDB Setup & Indexes
// Run with: mongosh "<MONGODB_URI>" mongodb_audit_and_notes_setup.js
// ============================================================================

// 1. audit_events — Role-Filterable Create, Update & Delete History (7-year retention)
db.createCollection("audit_events", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["event_id", "actor_role", "entity_type", "action", "timestamp"],
      properties: {
        event_id: { bsonType: "string" },
        actor_id: { bsonType: ["string", "null"] },
        actor_role: {
          enum: ["Doctor", "Nurse", "Patient", "Biller", "Receptionist", "Watchman", "HR", "Accountant", "Admin", "System"]
        },
        actor_name: { bsonType: ["string", "null"] },
        entity_type: { bsonType: "string" },
        entity_id: { bsonType: ["string", "null"] },
        patient_id: { bsonType: ["string", "null"] },
        treatment_id: { bsonType: ["string", "null"] },
        billing_id: { bsonType: ["string", "null"] },
        action: { bsonType: "string" },
        changed_fields: { bsonType: "array", items: { bsonType: "string" } },
        old_values: { bsonType: ["object", "null"] },
        new_values: { bsonType: ["object", "null"] },
        timestamp: { bsonType: "date" },
        request_id: { bsonType: ["string", "null"] },
        additional_metadata: { bsonType: ["object", "null"] }
      }
    }
  }
});

db.audit_events.createIndex({ event_id: 1 }, { unique: true });
db.audit_events.createIndex({ actor_role: 1, timestamp: -1 });
db.audit_events.createIndex({ actor_role: 1, entity_type: 1, timestamp: -1 });
db.audit_events.createIndex({ entity_type: 1, entity_id: 1, timestamp: -1 });
db.audit_events.createIndex({ patient_id: 1, timestamp: -1 });
db.audit_events.createIndex({ treatment_id: 1, timestamp: -1 });
db.audit_events.createIndex({ billing_id: 1, timestamp: -1 });

// 2. clinical_and_general_notes — All Notes Taking (Linked to SQL IDs)
db.createCollection("clinical_and_general_notes", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["note_id", "note_type", "author_role", "content", "created_at"],
      properties: {
        note_id: { bsonType: "string" },
        note_type: {
          enum: ["physio_session", "consultation", "nursing", "discharge", "appointment", "billing", "shift"]
        },
        patient_id: { bsonType: ["string", "null"] },
        doctor_id: { bsonType: ["string", "null"] },
        nurse_id: { bsonType: ["string", "null"] },
        treatment_id: { bsonType: ["string", "null"] },
        session_id: { bsonType: ["string", "null"] },
        billing_id: { bsonType: ["string", "null"] },
        opd_visit_id: { bsonType: ["string", "null"] },
        ipd_admission_id: { bsonType: ["string", "null"] },
        author_id: { bsonType: ["string", "null"] },
        author_role: { bsonType: "string" },
        title: { bsonType: ["string", "null"] },
        content: { bsonType: "string" },
        attachments: { bsonType: "array" },
        created_by: { bsonType: ["string", "null"] },
        updated_by: { bsonType: ["string", "null"] },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  }
});

db.clinical_and_general_notes.createIndex({ note_id: 1 }, { unique: true });
db.clinical_and_general_notes.createIndex({ patient_id: 1, note_type: 1, created_at: -1 });
db.clinical_and_general_notes.createIndex({ treatment_id: 1, session_id: 1 });
db.clinical_and_general_notes.createIndex({ ipd_admission_id: 1, created_at: -1 });

// 3. patient_medical_histories — Patient Medical History & Extended Details
db.createCollection("patient_medical_histories", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["history_id", "patient_id", "uhid", "created_at"],
      properties: {
        history_id: { bsonType: "string" },
        patient_id: { bsonType: "string" },
        uhid: { bsonType: "string" },
        allergies: { bsonType: "array" },
        chronic_conditions: { bsonType: "array" },
        past_surgeries: { bsonType: "array" },
        current_medications: { bsonType: "array" },
        family_history: { bsonType: "array" },
        immunizations: { bsonType: "array" },
        extended_profile: { bsonType: ["object", "null"] },
        summary_notes: { bsonType: ["string", "null"] },
        recorded_by: { bsonType: ["string", "null"] },
        updated_by: { bsonType: ["string", "null"] },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  }
});

db.patient_medical_histories.createIndex({ history_id: 1 }, { unique: true });
db.patient_medical_histories.createIndex({ patient_id: 1 }, { unique: true });
db.patient_medical_histories.createIndex({ uhid: 1 });

// 4. ipd_daily_care_logs — 10-Day Bed Stay Daily Nursing & Treatment Logs
db.createCollection("ipd_daily_care_logs", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: ["log_id", "ipd_admission_id", "patient_id", "day_number", "log_date", "created_at"],
      properties: {
        log_id: { bsonType: "string" },
        ipd_admission_id: { bsonType: "string" },
        bed_id: { bsonType: ["string", "null"] },
        patient_id: { bsonType: "string" },
        day_number: { bsonType: "int", minimum: 1 },
        log_date: { bsonType: "date" },
        shift_name: { bsonType: ["string", "null"] },
        nurse_id: { bsonType: ["string", "null"] },
        doctor_id: { bsonType: ["string", "null"] },
        observations: { bsonType: ["string", "null"] },
        treatments_given: { bsonType: "array" },
        intake_ml: { bsonType: ["number", "null"] },
        output_ml: { bsonType: ["number", "null"] },
        pain_score: { bsonType: ["int", "null"] },
        created_by: { bsonType: ["string", "null"] },
        updated_by: { bsonType: ["string", "null"] },
        created_at: { bsonType: "date" },
        updated_at: { bsonType: "date" }
      }
    }
  }
});

db.ipd_daily_care_logs.createIndex({ log_id: 1 }, { unique: true });
db.ipd_daily_care_logs.createIndex({ ipd_admission_id: 1, day_number: 1, created_at: -1 });
db.ipd_daily_care_logs.createIndex({ patient_id: 1, log_date: -1 });

// 5. user_activity_logs — Login, Logout & Module Access (2-year retention)
db.createCollection("user_activity_logs");
db.user_activity_logs.createIndex({ event_id: 1 }, { unique: true });
db.user_activity_logs.createIndex({ user_id: 1, timestamp: -1 });
db.user_activity_logs.createIndex({ actor_role: 1, action: 1, timestamp: -1 });

// 6. system_event_logs — Worker Syncs & Background Jobs (180-day TTL)
db.createCollection("system_event_logs");
db.system_event_logs.createIndex({ event_id: 1 }, { unique: true });
db.system_event_logs.createIndex({ timestamp: 1 }, { expireAfterSeconds: 15552000 });

// 7. error_logs — Failed Operations & Exceptions (180-day TTL)
db.createCollection("error_logs");
db.error_logs.createIndex({ event_id: 1 }, { unique: true });
db.error_logs.createIndex({ request_id: 1 });
db.error_logs.createIndex({ timestamp: 1 }, { expireAfterSeconds: 15552000 });

// NOTE 1: Create a dedicated MongoDB application/worker role with insert + find only on audit_events
// so audit history cannot be updated or deleted by normal application services.
//
// NOTE 2 (MongoDB-Only Edits): PostgreSQL audit_outbox captures SQL table changes automatically.
// Whenever the backend creates/updates a MongoDB-only document in:
//   - clinical_and_general_notes
//   - patient_medical_histories
//   - ipd_daily_care_logs
// the backend service should also insert a corresponding document into audit_events
// (with entity_type = collection name, entity_id = note_id/history_id/log_id, actor_id, actor_role,
//  changed_fields, old_values, new_values, timestamp, request_id) in the same API request.
