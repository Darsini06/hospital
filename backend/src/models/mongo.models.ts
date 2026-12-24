import mongoose, { Schema, type Document } from "mongoose";

export const ACTOR_ROLES = [
  "Doctor",
  "Nurse",
  "Patient",
  "Biller",
  "Receptionist",
  "Watchman",
  "HR",
  "Accountant",
  "Admin",
  "System"
] as const;

export const NOTE_TYPES = [
  "physio_session",
  "consultation",
  "nursing",
  "discharge",
  "appointment",
  "billing",
  "shift"
] as const;

// 1. audit_events — Role-Filterable Create, Update & Delete History
export interface IAuditEvent extends Document {
  hospital_id?: string | null;
  event_id: string;
  actor_id?: string | null;
  actor_role: (typeof ACTOR_ROLES)[number];
  actor_name?: string | null;
  entity_type: string;
  entity_id?: string | null;
  patient_id?: string | null;
  treatment_id?: string | null;
  billing_id?: string | null;
  action: string;
  changed_fields: string[];
  old_values?: Record<string, unknown> | null;
  new_values?: Record<string, unknown> | null;
  timestamp: Date;
  request_id?: string | null;
  additional_metadata?: Record<string, unknown> | null;
}

const auditEventSchema = new Schema<IAuditEvent>(
  {
    hospital_id: { type: String, default: null, index: true },
    event_id: { type: String, required: true, unique: true },
    actor_id: { type: String, default: null },
    actor_role: { type: String, enum: ACTOR_ROLES, required: true },
    actor_name: { type: String, default: null },
    entity_type: { type: String, required: true },
    entity_id: { type: String, default: null },
    patient_id: { type: String, default: null },
    treatment_id: { type: String, default: null },
    billing_id: { type: String, default: null },
    action: { type: String, required: true },
    changed_fields: { type: [String], default: [] },
    old_values: { type: Schema.Types.Mixed, default: null },
    new_values: { type: Schema.Types.Mixed, default: null },
    timestamp: { type: Date, required: true, default: Date.now },
    request_id: { type: String, default: null },
    additional_metadata: { type: Schema.Types.Mixed, default: null }
  },
  { collection: "audit_events", versionKey: false }
);
auditEventSchema.index({ actor_role: 1, timestamp: -1 });
auditEventSchema.index({ actor_role: 1, entity_type: 1, timestamp: -1 });
auditEventSchema.index({ entity_type: 1, entity_id: 1, timestamp: -1 });
auditEventSchema.index({ patient_id: 1, timestamp: -1 });
auditEventSchema.index({ treatment_id: 1, timestamp: -1 });
auditEventSchema.index({ billing_id: 1, timestamp: -1 });

// 2. clinical_and_general_notes — All Clinical, Physio & General Notes
export interface IClinicalNote extends Document {
  hospital_id?: string | null;
  note_id: string;
  note_type: (typeof NOTE_TYPES)[number];
  patient_id?: string | null;
  doctor_id?: string | null;
  nurse_id?: string | null;
  treatment_id?: string | null;
  session_id?: string | null;
  billing_id?: string | null;
  opd_visit_id?: string | null;
  ipd_admission_id?: string | null;
  author_id?: string | null;
  author_name?: string | null;
  author_role: string;
  title?: string | null;
  content: string;
  attachments: unknown[];
  created_by?: string | null;
  updated_by?: string | null;
  created_at: Date;
  updated_at: Date;
}

const clinicalNoteSchema = new Schema<IClinicalNote>(
  {
    hospital_id: { type: String, default: null, index: true },
    note_id: { type: String, required: true, unique: true },
    note_type: { type: String, enum: NOTE_TYPES, required: true },
    patient_id: { type: String, default: null },
    doctor_id: { type: String, default: null },
    nurse_id: { type: String, default: null },
    treatment_id: { type: String, default: null },
    session_id: { type: String, default: null },
    billing_id: { type: String, default: null },
    opd_visit_id: { type: String, default: null },
    ipd_admission_id: { type: String, default: null },
    author_id: { type: String, default: null },
    author_name: { type: String, default: null },
    author_role: { type: String, required: true },
    title: { type: String, default: null },
    content: { type: String, required: true },
    attachments: { type: [Schema.Types.Mixed], default: [] },
    created_by: { type: String, default: null },
    updated_by: { type: String, default: null }
  },
  {
    collection: "clinical_and_general_notes",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false
  }
);
clinicalNoteSchema.index({ patient_id: 1, note_type: 1, created_at: -1 });
clinicalNoteSchema.index({ treatment_id: 1, session_id: 1 });
clinicalNoteSchema.index({ ipd_admission_id: 1, created_at: -1 });

// 3. patient_medical_histories — Patient Medical History & Extended Details
export interface ITreatmentReportItem {
  report_id: string;
  title: string;
  photo_data: string;
  file_name?: string | null;
  source?: string | null;
  uploaded_at: Date;
  uploaded_by?: string | null;
}

export interface IPatientMedicalHistory extends Document {
  hospital_id?: string | null;
  history_id: string;
  patient_id: string;
  uhid: string;
  allergies: string[];
  chronic_conditions: string[];
  past_surgeries: string[];
  current_medications: string[];
  family_history: string[];
  immunizations: string[];
  treatment_reports: ITreatmentReportItem[];
  extended_profile?: Record<string, unknown> | null;
  summary_notes?: string | null;
  recorded_by?: string | null;
  updated_by?: string | null;
  created_at: Date;
  updated_at: Date;
}

const treatmentReportSubSchema = new Schema<ITreatmentReportItem>(
  {
    report_id: { type: String, required: true },
    title: { type: String, required: true },
    photo_data: { type: String, required: true },
    file_name: { type: String, default: null },
    source: { type: String, default: null },
    uploaded_at: { type: Date, required: true, default: Date.now },
    uploaded_by: { type: String, default: null }
  },
  { _id: false }
);

const patientMedicalHistorySchema = new Schema<IPatientMedicalHistory>(
  {
    hospital_id: { type: String, default: null, index: true },
    history_id: { type: String, required: true, unique: true },
    patient_id: { type: String, required: true, unique: true },
    uhid: { type: String, required: true, index: true },
    allergies: { type: [String], default: [] },
    chronic_conditions: { type: [String], default: [] },
    past_surgeries: { type: [String], default: [] },
    current_medications: { type: [String], default: [] },
    family_history: { type: [String], default: [] },
    immunizations: { type: [String], default: [] },
    treatment_reports: { type: [treatmentReportSubSchema], default: [] },
    extended_profile: { type: Schema.Types.Mixed, default: {} },
    summary_notes: { type: String, default: null },
    recorded_by: { type: String, default: null },
    updated_by: { type: String, default: null }
  },
  {
    collection: "patient_medical_histories",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false
  }
);

// 4. ipd_daily_care_logs — Multi-day Bed Stay Nursing & Treatment Logs
export interface IIpdDailyCareLog extends Document {
  hospital_id?: string | null;
  log_id: string;
  ipd_admission_id: string;
  bed_id?: string | null;
  patient_id: string;
  day_number: number;
  log_date: Date;
  shift_name?: string | null;
  nurse_id?: string | null;
  nurse_name?: string | null;
  doctor_id?: string | null;
  observations?: string | null;
  treatments_given: string[];
  intake_ml?: number | null;
  output_ml?: number | null;
  pain_score?: number | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: Date;
  updated_at: Date;
}

const ipdDailyCareLogSchema = new Schema<IIpdDailyCareLog>(
  {
    hospital_id: { type: String, default: null, index: true },
    log_id: { type: String, required: true, unique: true },
    ipd_admission_id: { type: String, required: true },
    bed_id: { type: String, default: null },
    patient_id: { type: String, required: true },
    day_number: { type: Number, required: true, min: 1 },
    log_date: { type: Date, required: true },
    shift_name: { type: String, default: null },
    nurse_id: { type: String, default: null },
    nurse_name: { type: String, default: null },
    doctor_id: { type: String, default: null },
    observations: { type: String, default: null },
    treatments_given: { type: [String], default: [] },
    intake_ml: { type: Number, default: null },
    output_ml: { type: Number, default: null },
    pain_score: { type: Number, default: null },
    created_by: { type: String, default: null },
    updated_by: { type: String, default: null }
  },
  {
    collection: "ipd_daily_care_logs",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false
  }
);
ipdDailyCareLogSchema.index({ ipd_admission_id: 1, day_number: 1, created_at: -1 });
ipdDailyCareLogSchema.index({ patient_id: 1, log_date: -1 });

// 5. user_activity_logs — Login, Logout & Module Access
export interface IUserActivityLog extends Document {
  hospital_id?: string | null;
  event_id: string;
  user_id?: string | null;
  user_name?: string | null;
  actor_role: string;
  action: string;
  module?: string | null;
  entity_id?: string | null;
  timestamp: Date;
  request_id?: string | null;
  additional_metadata?: Record<string, unknown> | null;
}

const userActivityLogSchema = new Schema<IUserActivityLog>(
  {
    hospital_id: { type: String, default: null, index: true },
    event_id: { type: String, required: true, unique: true },
    user_id: { type: String, default: null },
    user_name: { type: String, default: null },
    actor_role: { type: String, required: true },
    action: { type: String, required: true },
    module: { type: String, default: null },
    entity_id: { type: String, default: null },
    timestamp: { type: Date, required: true, default: Date.now },
    request_id: { type: String, default: null },
    additional_metadata: { type: Schema.Types.Mixed, default: null }
  },
  { collection: "user_activity_logs", versionKey: false }
);
userActivityLogSchema.index({ user_id: 1, timestamp: -1 });
userActivityLogSchema.index({ actor_role: 1, action: 1, timestamp: -1 });

// 6. system_event_logs — Worker Syncs & Background Jobs (180-day TTL)
export interface ISystemEventLog extends Document {
  hospital_id?: string | null;
  event_id: string;
  entity_type: string;
  entity_id?: string | null;
  action: string;
  timestamp: Date;
  request_id?: string | null;
  additional_metadata?: Record<string, unknown> | null;
}

const systemEventLogSchema = new Schema<ISystemEventLog>(
  {
    hospital_id: { type: String, default: null, index: true },
    event_id: { type: String, required: true, unique: true },
    entity_type: { type: String, required: true },
    entity_id: { type: String, default: null },
    action: { type: String, required: true },
    timestamp: { type: Date, required: true, default: Date.now, expires: 15552000 },
    request_id: { type: String, default: null },
    additional_metadata: { type: Schema.Types.Mixed, default: null }
  },
  { collection: "system_event_logs", versionKey: false }
);

// 7. error_logs — Failed Operations & Exceptions (180-day TTL)
export interface IErrorLog extends Document {
  hospital_id?: string | null;
  event_id: string;
  user_id?: string | null;
  actor_role?: string | null;
  entity_type?: string | null;
  entity_id?: string | null;
  action: string;
  timestamp: Date;
  request_id?: string | null;
  additional_metadata?: Record<string, unknown> | null;
}

const errorLogSchema = new Schema<IErrorLog>(
  {
    hospital_id: { type: String, default: null, index: true },
    event_id: { type: String, required: true, unique: true },
    user_id: { type: String, default: null },
    actor_role: { type: String, default: null },
    entity_type: { type: String, default: null },
    entity_id: { type: String, default: null },
    action: { type: String, required: true },
    timestamp: { type: Date, required: true, default: Date.now, expires: 15552000 },
    request_id: { type: String, default: null, index: true },
    additional_metadata: { type: Schema.Types.Mixed, default: null }
  },
  { collection: "error_logs", versionKey: false }
);

export const APPROVAL_REQUEST_TYPES = [
  "LEAVE_REQUEST",
  "ATTENDANCE_CORRECTION",
  "SHIFT_CHANGE",
  "STAFF_ADDITION",
  "PROMOTION",
  "DELETION",
  "ACCOUNT_CHANGE"
] as const;

export interface IApprovalStepRecord {
  step: number;
  tier: string;
  role_label: string;
  action_label: string;
  expected_approver_id?: string | null;
  expected_approver_name?: string | null;
  escalated_from_id?: string | null;
  status: "Pending" | "Recommended" | "Approved" | "Rejected";
  acted_by_id?: string | null;
  acted_by_name?: string | null;
  comment?: string | null;
  acted_at?: Date | null;
}

export interface IApprovalRequest extends Document {
  hospital_id?: string | null;
  request_id: string;
  request_type: (typeof APPROVAL_REQUEST_TYPES)[number];
  requester_employee_id: string;
  requester_name: string;
  requester_tier: string;
  requester_designation: string;
  department_id: string;
  department_name: string;
  target_entity_type?: string | null;
  target_entity_id?: string | null;
  target_label?: string | null;
  reason: string;
  payload?: Record<string, unknown> | null;
  approval_chain: IApprovalStepRecord[];
  current_step: number;
  next_approver_id?: string | null;
  next_approver_name?: string | null;
  status: "Pending" | "Recommended" | "Approved" | "Rejected";
  created_at: Date;
  updated_at: Date;
}

const approvalStepSchema = new Schema<IApprovalStepRecord>(
  {
    step: { type: Number, required: true },
    tier: { type: String, required: true },
    role_label: { type: String, required: true },
    action_label: { type: String, required: true },
    expected_approver_id: { type: String, default: null },
    expected_approver_name: { type: String, default: null },
    escalated_from_id: { type: String, default: null },
    status: {
      type: String,
      enum: ["Pending", "Recommended", "Approved", "Rejected"],
      default: "Pending"
    },
    acted_by_id: { type: String, default: null },
    acted_by_name: { type: String, default: null },
    comment: { type: String, default: null },
    acted_at: { type: Date, default: null }
  },
  { _id: false }
);

const approvalRequestSchema = new Schema<IApprovalRequest>(
  {
    hospital_id: { type: String, default: null, index: true },
    request_id: { type: String, required: true, unique: true },
    request_type: { type: String, enum: APPROVAL_REQUEST_TYPES, required: true },
    requester_employee_id: { type: String, required: true },
    requester_name: { type: String, required: true },
    requester_tier: { type: String, required: true },
    requester_designation: { type: String, required: true },
    department_id: { type: String, required: true },
    department_name: { type: String, required: true },
    target_entity_type: { type: String, default: null },
    target_entity_id: { type: String, default: null },
    target_label: { type: String, default: null },
    reason: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: null },
    approval_chain: { type: [approvalStepSchema], default: [] },
    current_step: { type: Number, default: 1 },
    next_approver_id: { type: String, default: null },
    next_approver_name: { type: String, default: null },
    status: {
      type: String,
      enum: ["Pending", "Recommended", "Approved", "Rejected"],
      default: "Pending"
    }
  },
  {
    collection: "approval_requests",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false
  }
);
approvalRequestSchema.index({ status: 1, department_id: 1, created_at: -1 });
approvalRequestSchema.index({ requester_employee_id: 1, created_at: -1 });

export const CONSULTATION_STATUSES = [
  "SCHEDULED",
  "ARRIVED",
  "COMPLETED",
  "NEEDS_FOLLOW_UP",
  "RESCHEDULED",
  "CANCELLED"
] as const;

export interface IConsultationBooking extends Document {
  hospital_id?: string | null;
  consultation_id: string;
  consultation_code: string;
  lead_id?: string | null;
  lead_code?: string | null;
  patient_id?: string | null;
  name: string;
  date_of_birth?: string | null;
  gender?: string | null;
  native_place?: string | null;
  phone: string;
  alternate_phone?: string | null;
  email?: string | null;
  source_channel: string;
  doctor: string;
  consultation_type: string;
  consultation_date: string;
  time_slot: string;
  condition: string;
  treatments_planned?: string | null;
  consultation_fee?: string | null;
  notes?: string | null;
  treatment_history_photo?: string | null;
  treatment_history_photo_name?: string | null;
  treatment_history_photo_uploaded_at?: Date | null;
  treatment_history_photos: Array<{
    photo_id: string;
    photo_data: string;
    file_name?: string | null;
    uploaded_at: Date;
  }>;
  status: (typeof CONSULTATION_STATUSES)[number];
  is_deleted: boolean;
  created_by?: string | null;
  created_by_name?: string | null;
  updated_by?: string | null;
  updated_by_name?: string | null;
  created_at: Date;
  updated_at: Date;
}

const consultationBookingSchema = new Schema<IConsultationBooking>(
  {
    hospital_id: { type: String, default: null, index: true },
    consultation_id: { type: String, required: true, unique: true },
    consultation_code: { type: String, required: true, unique: true },
    lead_id: { type: String, default: null },
    lead_code: { type: String, default: null },
    patient_id: { type: String, default: null },
    name: { type: String, required: true },
    date_of_birth: { type: String, default: null },
    gender: { type: String, default: null },
    native_place: { type: String, default: null },
    phone: { type: String, required: true },
    alternate_phone: { type: String, default: null },
    email: { type: String, default: null },
    source_channel: { type: String, default: "Call" },
    doctor: { type: String, required: true },
    consultation_type: { type: String, default: "In-Clinic Consultation" },
    consultation_date: { type: String, required: true },
    time_slot: { type: String, default: "Morning (9:30 AM - 12:30 PM)" },
    condition: { type: String, required: true },
    treatments_planned: { type: String, default: null },
    consultation_fee: { type: String, default: null },
    notes: { type: String, default: null },
    treatment_history_photo: { type: String, default: null },
    treatment_history_photo_name: { type: String, default: null },
    treatment_history_photo_uploaded_at: { type: Date, default: null },
    treatment_history_photos: {
      type: [
        new Schema(
          {
            photo_id: { type: String, required: true },
            photo_data: { type: String, required: true },
            file_name: { type: String, default: null },
            uploaded_at: { type: Date, required: true, default: Date.now }
          },
          { _id: false }
        )
      ],
      default: []
    },
    status: { type: String, enum: CONSULTATION_STATUSES, default: "SCHEDULED" },
    is_deleted: { type: Boolean, default: false },
    created_by: { type: String, default: null },
    created_by_name: { type: String, default: null },
    updated_by: { type: String, default: null },
    updated_by_name: { type: String, default: null }
  },
  {
    collection: "consultation_bookings",
    timestamps: { createdAt: "created_at", updatedAt: "updated_at" },
    versionKey: false
  }
);
consultationBookingSchema.index({ is_deleted: 1, consultation_date: -1 });
consultationBookingSchema.index({ status: 1, doctor: 1 });
consultationBookingSchema.index({ phone: 1 });

export const AuditEventModel = mongoose.model<IAuditEvent>("AuditEvent", auditEventSchema);
export const ClinicalNoteModel = mongoose.model<IClinicalNote>("ClinicalNote", clinicalNoteSchema);
export const PatientMedicalHistoryModel = mongoose.model<IPatientMedicalHistory>(
  "PatientMedicalHistory",
  patientMedicalHistorySchema
);
export const IpdDailyCareLogModel = mongoose.model<IIpdDailyCareLog>("IpdDailyCareLog", ipdDailyCareLogSchema);
export const UserActivityLogModel = mongoose.model<IUserActivityLog>("UserActivityLog", userActivityLogSchema);
export const SystemEventLogModel = mongoose.model<ISystemEventLog>("SystemEventLog", systemEventLogSchema);
export const ErrorLogModel = mongoose.model<IErrorLog>("ErrorLog", errorLogSchema);
export const ApprovalRequestModel = mongoose.model<IApprovalRequest>(
  "ApprovalRequest",
  approvalRequestSchema
);
export const ConsultationBookingModel = mongoose.model<IConsultationBooking>(
  "ConsultationBooking",
  consultationBookingSchema
);
