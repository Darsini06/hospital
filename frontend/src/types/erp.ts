export type PermissionMap = Record<string, string[]>;

export type HierarchyTier =
  | "EMPLOYEE"
  | "SUPERVISOR"
  | "TEAM_LEADER"
  | "DOCTOR_JUNIOR"
  | "DOCTOR_SENIOR"
  | "DOCTOR_CHIEF"
  | "MANAGER"
  | "DEPT_HEAD"
  | "MEDICAL_OPS_MANAGER"
  | "HOSPITAL_OPS_MANAGER"
  | "HOSPITAL_ADMIN"
  | "SUPER_ADMIN";

export type DashboardKind =
  | "admin"
  | "hospital_ops"
  | "medical_ops"
  | "doctor"
  | "nurse"
  | "billing"
  | "receptionist"
  | "accountant"
  | "hr"
  | "watchman";

export interface HierarchyProfile {
  tier: HierarchyTier;
  rank: number;
  track: "Doctor" | "Departmental" | "Executive";
  title: string;
  reportingToLabel: string;
  auditScope: "NONE" | "TEAM" | "DEPARTMENT" | "OPERATIONAL" | "ADMIN" | "ALL";
  dashboardKind: DashboardKind;
  dashboardTitle: string;
  canDirectDelete: boolean;
  canRequestDelete: boolean;
  canApproveDeletion: boolean;
  canManageLogins: boolean;
  canManageRoles: boolean;
  canManageShifts: boolean;
}

export interface PermissionModuleDef {
  key: string;
  label: string;
  actions: string[];
  description: string;
}

export interface AuthUser {
  userId: string;
  hospitalId?: string;
  hospitalCode?: string;
  hospitalName?: string;
  hospitalSize?: string;
  employeeId: string;
  employeeCode: string;
  employeeType?: string;
  fullName: string;
  username: string;
  email: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  actorRole: string;
  departmentId?: string;
  departmentCode?: string;
  departmentName: string;
  designation: string;
  hierarchy?: HierarchyProfile;
  permissions: PermissionMap;
  extraPermissions: PermissionMap;
  revokedPermissions: PermissionMap;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface LastActivitySummary {
  actor_name: string;
  actor_role: string;
  action: string;
  timestamp: string;
}

export interface PatientRecord {
  id: string;
  uhid: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  gender: string;
  blood_group?: string | null;
  phone: string;
  email?: string | null;
  insurance_provider?: string | null;
  insurance_policy_no?: string | null;
  is_active: boolean;
  created_at: string;
  last_activity?: LastActivitySummary | null;
}

export interface TreatmentReportItem {
  report_id: string;
  title: string;
  photo_data: string;
  file_name?: string | null;
  source?: string | null;
  uploaded_at?: string;
  uploaded_by?: string | null;
}

export interface PatientHistoryRecord {
  history_id: string;
  patient_id: string;
  uhid: string;
  patient_name?: string;
  allergies: string[];
  chronic_conditions: string[];
  past_surgeries: string[];
  current_medications: string[];
  treatment_reports?: TreatmentReportItem[];
  summary_notes?: string | null;
  extended_profile?: Record<string, unknown> | null;
  updated_at?: string;
}

export interface DoctorRecord {
  id: string;
  employee_id: string;
  department_id: string;
  registration_number: string;
  specialization: string;
  qualification: string;
  experience_years: number;
  consultation_fee: string | number;
  follow_up_fee: string | number;
  avg_consultation_minutes: number;
  is_available_for_booking: boolean;
  on_leave_now?: boolean;
  active_leave?: { unavailable_from: string; unavailable_to: string } | null;
  employee: { first_name: string; last_name: string; phone: string; employee_code: string };
  department: { id: string; name: string; code: string };
  last_activity?: LastActivitySummary | null;
}

export interface AppointmentRecord {
  id: string;
  appointment_number: string;
  patient_id: string;
  doctor_id: string;
  appointment_date: string;
  slot_start_time: string;
  booking_channel: string;
  visit_type: string;
  token_number: number;
  status: string;
  patient: PatientRecord;
  doctor: DoctorRecord;
  department: { name: string };
  opd_visit?: { id: string; opd_number: string } | null;
  last_activity?: LastActivitySummary | null;
}

export interface PhysioSessionRecord {
  id: string;
  treatment_id: string;
  patient_id: string;
  doctor_id: string;
  billing_id?: string | null;
  session_number: number;
  scheduled_date: string;
  attended_at?: string | null;
  attendance_status: string;
  mongo_note_id?: string | null;
  invoice?: InvoiceRecord | null;
  patient?: PatientRecord;
  doctor?: DoctorRecord;
  treatment_plan?: { id: string; plan_number: string; treatment_name: string };
  clinical_note?: { note_id: string; content: string; title?: string } | null;
}

export interface PhysioPlanRecord {
  id: string;
  plan_number: string;
  patient_id: string;
  doctor_id: string;
  billing_id?: string | null;
  treatment_name: string;
  total_sessions: number;
  session_gap_days: number;
  skip_sundays: boolean;
  attended_sessions: number;
  package_fee: string | number;
  discount_amount: string | number;
  payment_type: string;
  status: string;
  patient: PatientRecord;
  doctor: DoctorRecord;
  invoice?: InvoiceRecord | null;
  sessions: PhysioSessionRecord[];
  last_activity?: LastActivitySummary | null;
}

export interface InvoiceItemRecord {
  id: string;
  charge_category?: string;
  description: string;
  quantity: string | number;
  unit_price: string | number;
  discount_amount: string | number;
  tax_amount?: string | number;
  line_total: string | number;
  physio_plan?: {
    id: string;
    plan_number: string;
    treatment_name: string;
    total_sessions: number;
    payment_type: string;
  } | null;
}

export interface InvoicePaymentItem {
  id: string;
  payment_number: string;
  amount: string | number;
  payment_method: string;
  transaction_reference?: string | null;
  payment_date: string;
  status?: string;
  receiver?: { first_name: string; last_name: string } | null;
}

export interface InvoiceRefundItem {
  id: string;
  refund_number: string;
  refund_amount: string | number;
  refund_method: string;
  status: string;
  processed_at?: string | null;
  created_at?: string;
  processor?: { first_name: string; last_name: string } | null;
}

export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  patient_id: string;
  billing_type: string;
  invoice_date: string;
  subtotal_amount: string | number;
  discount_amount: string | number;
  tax_amount?: string | number;
  total_amount: string | number;
  paid_amount: string | number;
  refunded_amount: string | number;
  balance_amount: number;
  status: string;
  patient?: PatientRecord;
  generator?: { first_name: string; last_name: string } | null;
  items?: InvoiceItemRecord[];
  payments?: InvoicePaymentItem[];
  refunds?: InvoiceRefundItem[];
  last_activity?: LastActivitySummary | null;
}
