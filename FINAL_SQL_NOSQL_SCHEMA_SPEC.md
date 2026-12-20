# Physiotherapy & Hospital ERP — Complete SQL & NoSQL Specification (All Tables, Fields, PKs, FKs & Connections)

---

# PART 1: SQL DATABASE — PostgreSQL / Supabase (**33 Tables**)

## 1. Organization & RBAC (`4 Tables`)

### 1. `departments`
Master list of clinical and administrative hospital/clinic departments.
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique department identifier; referenced by `employees`, `shift_schedules`, `doctors`, `appointments`, `opd_visits`, `wards`, `ipd_admissions`, `financial_transactions` |
| `code` | `UNIQUE VARCHAR(20)` | Short department code (`PHYSIO`, `ORTHO`, `BILL`, `ADMIN`) |
| `name` | `UNIQUE VARCHAR(120)` | Department display name |
| `is_clinical` | `BOOLEAN` | `TRUE` for clinical/physio units, `FALSE` for back-office |
| `is_active` | `BOOLEAN` | Active status flag |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and auto-updated modification timestamps |

### 2. `roles` *(Merged `roles` + `permissions` + `role_permissions`)*
Defines user roles and default allowed module actions in one table.
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique role ID; referenced by `user_accounts.role_id` |
| `code` | `UNIQUE VARCHAR(50)` | Role code (`SUPER_ADMIN`, `DOCTOR`, `NURSE`, `BILLING_STAFF`, `RECEPTIONIST`, `WATCHMAN`, `HR`, `ACCOUNTANT`) |
| `name` | `UNIQUE VARCHAR(100)` | Human-readable role title |
| `permissions` | `JSONB` | Default allowed module actions for the role (e.g. `{"patients":["view","create"],"physio":["session","view"]}`) |
| `is_system_role` | `BOOLEAN` | Marks built-in ERP roles |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 3. `employees` *(All Staff Types: Doctor, Nurse, Watchman, Biller, Receptionist, HR, Accountant, Admin)*
Central HR master for every staff member.
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique employee ID; referenced by `user_accounts`, `doctors`, HR tables, and all `*_by` staff accountability FKs |
| `employee_code` | `UNIQUE VARCHAR(30)` | Auto-generated HR code (`EMP-01001`) |
| `department_id` | **FK** → `departments(id)` | Assigned department |
| `employee_type` | `CHECK` | `Doctor`, `Nurse`, `Watchman`, `Biller`, `Receptionist`, `HR`, `Accountant`, `Admin`, `Other` |
| `designation` | `VARCHAR(120)` | Official job title |
| `first_name`, `last_name` | `VARCHAR(80)` | Employee name |
| `gender`, `date_of_birth` | `VARCHAR(20)` / `DATE` | Personal demographics |
| `phone` | `VARCHAR(30)` | Contact phone |
| `email` | `VARCHAR(150)` | Optional HR contact email (login email lives uniquely in `user_accounts`) |
| `employment_type` | `CHECK` | `Full-Time`, `Part-Time`, `Contract`, `Visiting` |
| `date_of_joining`, `date_of_leaving` | `DATE` | Start and exit dates (`date_of_leaving >= date_of_joining`) |
| `status` | `CHECK` | `Active`, `On-Leave`, `Suspended`, `Resigned`, `Terminated` |
| `basic_salary` | `NUMERIC(12,2)` | Base monthly salary |
| `created_by`, `updated_by` | **FK** → `employees(id)` | Staff who created/updated this employee record |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 4. `user_accounts`
Application login profile linked 1:1 to `employees`, with per-user permission overrides.
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique login account ID; referenced by `audit_outbox.actor_id` and MongoDB `audit_events.actor_id` / `user_activity_logs.user_id` |
| `auth_user_id` | `UNIQUE UUID` | Optional link to Supabase `auth.users(id)` |
| `employee_id` | **FK** (`UNIQUE`) → `employees(id)` | 1:1 link to employee record |
| `role_id` | **FK** → `roles(id)` | Active login role |
| `extra_permissions` | `JSONB NOT NULL DEFAULT '{}'::jsonb` | Per-user extra permissions granted beyond their base role (e.g., giving one Nurse `{"billing":["view"]}` without changing other nurses) |
| `revoked_permissions` | `JSONB NOT NULL DEFAULT '{}'::jsonb` | Per-user permissions explicitly removed from their base role (`Effective = (role.permissions + extra_permissions) - revoked_permissions`) |
| `username`, `email` | `UNIQUE` | Login credentials |
| `is_active` | `BOOLEAN` | Enables/suspends sign-in |
| `last_login_at` | `TIMESTAMPTZ` | Minimal last-login timestamp (full history in MongoDB `user_activity_logs`) |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

---

## 2. Transactional Audit Sync Queue (`1 Table`)

### 5. `audit_outbox`
Temporary delivery buffer in PostgreSQL guaranteeing zero lost audit events to MongoDB. Rows are deleted once delivered.
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `event_id` | **PK** (`UUID`) | Unique event ID (matches MongoDB `audit_events.event_id` for idempotency) |
| `actor_id` | **FK** → `user_accounts(id)` | User who performed the action |
| `actor_role` | `VARCHAR(40)` | Role label (`Doctor`, `Nurse`, `Biller`, `Receptionist`, `Patient`, etc.) for role-filtered audits |
| `actor_name` | `VARCHAR(120)` | Actor display name snapshot |
| `entity_type` | `VARCHAR(80)` | Target PostgreSQL table name (`invoices`, `physio_sessions`, `patients`, etc.) |
| `entity_id` | `UUID` | Primary key of affected PostgreSQL row |
| `patient_id` | **FK** → `patients(id)` (nullable) | Linked patient for patient-wise audit lookup |
| `treatment_id` | **FK** → `physio_treatment_plans(id)` (nullable) | Linked physiotherapy plan |
| `billing_id` | **FK** → `invoices(id)` (nullable) | Linked invoice/bill |
| `action` | `VARCHAR(40)` | `CREATE`, `UPDATE`, `DELETE`, `DEACTIVATE`, `DISCOUNT`, `SESSION_ATTENDED` |
| `changed_fields` | `TEXT[]` | Names of modified fields |
| `old_values`, `new_values` | `JSONB` | Previous and new values of changed fields only |
| `request_id` | `VARCHAR(80)` | API correlation ID |
| `additional_metadata` | `JSONB` | IP address, browser, endpoint |
| `status` | `CHECK` | `Pending`, `Processed`, `Failed` |
| `retry_count`, `next_retry_at`, `last_error` | `INT` / `TIMESTAMPTZ` / `TEXT` | Retry tracking if MongoDB is temporarily unreachable |
| `created_at`, `processed_at` | `TIMESTAMPTZ` | Queued and delivered timestamps |

---

## 3. Staff Shifts, Attendance, Leave & Payroll (`7 Tables`)

### 6. `shifts`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique shift ID; referenced by `shift_schedules.shift_id`, `employee_attendance.shift_id` |
| `code`, `name` | `UNIQUE` / `VARCHAR` | Shift code (`MORN`, `EVE`, `NIGHT`, `GEN`) and name |
| `start_time`, `end_time`, `break_minutes` | `TIME` / `INT` | Shift window and break length |
| `is_active` | `BOOLEAN` | Active flag |

### 7. `shift_schedules`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique schedule ID (linked by MongoDB `clinical_and_general_notes` if notes added) |
| `employee_id` | **FK** → `employees(id)` | Scheduled staff member |
| `shift_id` | **FK** → `shifts(id)` | Assigned shift |
| `department_id` | **FK** → `departments(id)` | Department covered |
| `shift_date`, `status`, `created_at` | `DATE` / `CHECK` / `TIMESTAMPTZ` | Duty date, `Scheduled`/`Completed`/`Swapped`/`Absent`/`Cancelled`, creation time |

### 8. `employee_attendance`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique attendance ID |
| `employee_id` | **FK** → `employees(id)` | Staff member (`UNIQUE (employee_id, attendance_date)`) |
| `attendance_date` | `DATE` | Calendar date |
| `shift_id` | **FK** → `shifts(id)` | Shift worked |
| `check_in_time`, `check_out_time` | `TIMESTAMPTZ` | Clock-in/out (`check_out_time >= check_in_time`) |
| `status` | `CHECK` | `Present`, `Absent`, `Half-Day`, `Late`, `On-Leave`, `Holiday` |

### 9. `leave_types`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique leave type ID; referenced by `leave_requests.leave_type_id` |
| `code`, `name` | `UNIQUE` | Leave code (`CL`, `SL`, `EL`, `LWP`) and name |
| `max_days_per_year`, `is_paid` | `INT` / `BOOLEAN` | Annual entitlement and paid/unpaid flag |

### 10. `leave_requests`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique leave request ID |
| `employee_id` | **FK** → `employees(id)` | Requesting staff |
| `leave_type_id` | **FK** → `leave_types(id)` | Leave category |
| `start_date`, `end_date`, `total_days` | `DATE` / `NUMERIC(5,1)` | Leave range and day count |
| `status` | `CHECK` | `Pending`, `Approved`, `Rejected`, `Cancelled` |
| `approved_by` | **FK** → `employees(id)` | Approving manager/HR |
| `approved_at`, `created_at` | `TIMESTAMPTZ` | Approval and submission timestamps |

### 11. `payroll_runs`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique batch ID; referenced by `payroll_items.payroll_run_id`, `financial_transactions.payroll_run_id` |
| `payroll_month`, `payroll_year` | `SMALLINT` | Period (`UNIQUE (payroll_month, payroll_year)`) |
| `status` | `CHECK` | `Draft`, `Processed`, `Paid`, `Cancelled` |
| `processed_by` | **FK** → `employees(id)` | HR/finance processor |
| `processed_at`, `created_at` | `TIMESTAMPTZ` | Processing and creation timestamps |

### 12. `payroll_items`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique payslip row ID |
| `payroll_run_id` | **FK** → `payroll_runs(id)` | Parent payroll run (`UNIQUE (payroll_run_id, employee_id)`) |
| `employee_id` | **FK** → `employees(id)` | Paid employee |
| `basic_salary`, `allowances`, `overtime_pay`, `deductions`, `tax_deduction`, `net_salary` | `NUMERIC(12,2)` | Salary calculation components |
| `payment_status`, `paid_at` | `CHECK` / `TIMESTAMPTZ` | `Pending`/`Paid` and payout time |

---

## 4. Doctors, Patients & Appointments (`5 Tables`)

### 13. `doctors` *(Physiotherapists & Doctors)*
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique doctor ID; referenced by `doctor_schedules`, `doctor_leaves`, `appointments`, `opd_visits`, `consultations`, `physio_treatment_plans`, `physio_sessions`, `ipd_admissions` |
| `employee_id` | **FK** (`UNIQUE`) → `employees(id)` | 1:1 link to `employees` |
| `department_id` | **FK** → `departments(id)` | Primary department |
| `registration_number` | `UNIQUE VARCHAR(80)` | Medical/physio council license number |
| `specialization`, `qualification`, `experience_years` | `VARCHAR` / `SMALLINT` | Clinical credentials |
| `consultation_fee`, `follow_up_fee` | `NUMERIC(12,2)` | Visit fee rates |
| `avg_consultation_minutes`, `is_available_for_booking` | `SMALLINT` / `BOOLEAN` | Slot duration & booking toggle |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 14. `doctor_schedules`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique schedule session ID |
| `doctor_id` | **FK** → `doctors(id)` | Doctor |
| `day_of_week`, `start_time`, `end_time` | `SMALLINT` / `TIME` | Day (`0–6`) and clinic hours (`end_time > start_time`) |
| `slot_duration_minutes`, `max_patients_per_slot`, `consultation_room`, `is_active` | `SMALLINT` / `VARCHAR` / `BOOLEAN` | Slot capacity, room, and active toggle |

### 15. `doctor_leaves`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique unavailability block ID |
| `doctor_id` | **FK** → `doctors(id)` | Doctor |
| `unavailable_from`, `unavailable_to`, `created_at` | `TIMESTAMPTZ` | Blocked timestamp window (`unavailable_to > unavailable_from`) |

### 16. `patients` *(Strictly Separate from `employees`)*
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique patient ID; referenced by `appointments`, `opd_visits`, `patient_vitals`, `consultations`, `physio_treatment_plans`, `physio_sessions`, `ipd_admissions`, `invoices`, `payments`, `refunds`, `audit_outbox`, and MongoDB `patient_medical_histories`, `clinical_and_general_notes`, `ipd_daily_care_logs` |
| `uhid` | `UNIQUE VARCHAR(30)` | Auto-generated Unique Hospital ID (`UHID-YYYY-XXXXXX`) |
| `first_name`, `last_name`, `date_of_birth`, `gender`, `blood_group` | `VARCHAR` / `DATE` | Core patient demographics |
| `phone`, `email` | `VARCHAR` | Contact info (`(phone, date_of_birth)` indexed for duplicate-patient detection) |
| `insurance_provider`, `insurance_policy_no` | `VARCHAR` | Insurance details |
| `registered_by`, `updated_by` | **FK** → `employees(id)` | Staff who registered/updated |
| `is_active` | `BOOLEAN` | Active patient flag |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Registration and update timestamps |

### 17. `appointments`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique appointment ID; referenced by `opd_visits.appointment_id` |
| `appointment_number` | `UNIQUE VARCHAR(30)` | Auto-generated code (`APT-100001`) |
| `patient_id` | **FK** → `patients(id)` | Patient |
| `doctor_id` | **FK** → `doctors(id)` | Doctor |
| `department_id` | **FK** → `departments(id)` | Department |
| `appointment_date`, `slot_start_time`, `slot_end_time` | `DATE` / `TIME` | Date and slot window |
| `booking_channel`, `visit_type` | `CHECK` | `Online`/`Walk-In`/`Phone`/`Referral` & `New`/`Follow-Up`/`Emergency` |
| `token_number` | `INT` | Queue token (`UNIQUE (doctor_id, appointment_date, token_number)`) |
| `status` | `CHECK` | `Scheduled`, `Checked-In`, `In-Consultation`, `Completed`, `Cancelled`, `No-Show`, `Rescheduled` |
| `booked_by`, `cancelled_by`, `updated_by` | **FK** → `employees(id)` | Staff accountability |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

---

## 5. Physiotherapy Packages & Sessions (`2 Tables`)

### 18. `physio_treatment_plans`
Tracks physiotherapy treatment packages (full upfront payment or per-session).
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`, `treatment_id`) | Unique treatment plan ID; referenced by `physio_sessions.treatment_id`, `invoice_items.physio_plan_id`, `audit_outbox.treatment_id`, MongoDB `clinical_and_general_notes.treatment_id` |
| `plan_number` | `UNIQUE VARCHAR(30)` | Auto-generated plan code (`PHY-100001`) |
| `patient_id` | **FK** → `patients(id)` | Patient receiving physiotherapy |
| `doctor_id` | **FK** → `doctors(id)` | Assigned physiotherapist/doctor |
| `billing_id` | **FK** → `invoices(id)` | Linked package invoice (for full-package billing) |
| `treatment_name` | `VARCHAR(160)` | Therapy program (e.g., `ACL Knee Rehab`) |
| `total_sessions` | `INT CHECK (> 0)` | Total sessions purchased/prescribed |
| `attended_sessions` | `INT CHECK (0..total_sessions)` | Auto-synced count of `Attended` rows in `physio_sessions` via trigger |
| `remaining_sessions` | `GENERATED` (`total_sessions - attended_sessions`) | Auto-computed remaining sessions |
| `package_fee`, `discount_amount`, `net_amount` | `NUMERIC(12,2)` | Package pricing & discount |
| `payment_type` | `CHECK` | `Full-Package` or `Per-Session` |
| `status` | `CHECK` | `Active`, `Completed`, `Paused`, `Cancelled` |
| `created_by`, `updated_by` | **FK** → `employees(id)` | Who created/updated plan |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 19. `physio_sessions`
Tracks each individual physiotherapy session attended or scheduled.
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`, `session_id`) | Unique session ID; linked by `invoice_items.physio_session_id` and MongoDB `clinical_and_general_notes.session_id` |
| `treatment_id` | **FK** → `physio_treatment_plans(id)` | Parent treatment plan (`UNIQUE (treatment_id, session_number)`) |
| `patient_id` | **FK** → `patients(id)` | Patient |
| `doctor_id` | **FK** → `doctors(id)` | Physiotherapist/doctor conducting session |
| `appointment_id` | **FK (`UNIQUE`)** → `appointments(id)` (nullable) | Optional 1:1 booked slot/token link preventing doctor double-booking |
| `billing_id` | **FK** → `invoices(id)` | Linked invoice (package bill or single-session bill) |
| `session_number` | `INT CHECK (> 0)` | Sequence number (`1, 2, 3...`) |
| `scheduled_date`, `attended_at` | `DATE` / `TIMESTAMPTZ` | Planned date & actual attendance timestamp |
| `attendance_status` | `CHECK` | `Scheduled`, `Attended`, `Missed`, `Rescheduled`, `Cancelled` |
| `mongo_note_id` | `VARCHAR(64)` | Cross-DB link to session progress notes in MongoDB `clinical_and_general_notes` |
| `created_by`, `updated_by` | **FK** → `employees(id)` | Who recorded/updated session attendance |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

---

## 6. OPD & IPD Core Records (`8 Tables` — Daily Care Logs & Notes in MongoDB)

### 20. `opd_visits`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique OPD visit ID; referenced by `patient_vitals`, `consultations`, `ipd_admissions`, `invoices`, MongoDB `clinical_and_general_notes` |
| `opd_number` | `UNIQUE VARCHAR(30)` | Auto-generated `OPD-100001` |
| `patient_id` | **FK** → `patients(id)` | Patient |
| `appointment_id` | **FK** (`UNIQUE`) → `appointments(id)` | Optional 1:1 link to originating booking |
| `doctor_id`, `department_id` | **FK** → `doctors(id)` / `departments(id)` | Consulting doctor & department |
| `visit_date`, `visit_status`, `follow_up_date` | `TIMESTAMPTZ` / `CHECK` / `DATE` | Visit timestamp, status, and follow-up |
| `registered_by`, `updated_by` | **FK** → `employees(id)` | Staff accountability |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 21. `patient_vitals`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique vitals reading ID |
| `patient_id` | **FK** → `patients(id)` | Patient |
| `opd_visit_id`, `ipd_admission_id` | **FK** → `opd_visits(id)` / `ipd_admissions(id)` | Exactly one encounter link (`num_nonnulls = 1`) |
| `temperature_c`, `blood_pressure_systolic`, `blood_pressure_diastolic`, `pulse_bpm`, `respiratory_rate`, `spo2_percent`, `weight_kg`, `height_cm`, `bmi`, `blood_glucose_mgdl` | `NUMERIC` / `SMALLINT` | Structured vital signs |
| `recorded_by` | **FK** → `employees(id)` | Nurse/doctor who recorded vitals |
| `recorded_at` | `TIMESTAMPTZ` | Measurement timestamp |

### 22. `consultations`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique consultation ID; referenced by `invoice_items.consultation_id` |
| `patient_id`, `doctor_id` | **FK** → `patients(id)` / `doctors(id)` | Patient and doctor |
| `opd_visit_id`, `ipd_admission_id` | **FK** → `opd_visits(id)` / `ipd_admissions(id)` | Encounter link |
| `consultation_date`, `diagnosis_code`, `diagnosis_summary` | `TIMESTAMPTZ` / `VARCHAR` / `TEXT` | Date, ICD-10 code, and diagnosis summary |
| `mongo_note_id` | `VARCHAR(64)` | Cross-DB link to symptoms/exam/plan in MongoDB `clinical_and_general_notes` |
| `updated_by` | **FK** → `employees(id)` | Editor staff ID |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 23. `wards`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique ward ID; referenced by `rooms.ward_id` |
| `code`, `name` | `UNIQUE` | Ward code and name |
| `department_id` | **FK** → `departments(id)` | Owning department |
| `ward_type`, `floor_number`, `is_active` | `CHECK` / `VARCHAR` / `BOOLEAN` | Ward class, floor, active flag |

### 24. `rooms`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique room ID; referenced by `beds.room_id` |
| `ward_id` | **FK** → `wards(id)` | Parent ward (`UNIQUE (ward_id, room_number)`) |
| `room_number`, `room_type`, `daily_charge`, `is_active` | `VARCHAR` / `CHECK` / `NUMERIC` / `BOOLEAN` | Room label, type, daily tariff, active flag |

### 25. `beds`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique bed ID; referenced by `ipd_admissions.current_bed_id`, `bed_allocations.bed_id`, MongoDB `ipd_daily_care_logs.bed_id` |
| `room_id` | **FK** → `rooms(id)` | Parent room (`UNIQUE (room_id, bed_number)`) |
| `bed_number`, `status`, `is_active` | `VARCHAR` / `CHECK` / `BOOLEAN` | Bed label, `Available`/`Occupied`/`Maintenance`/`Reserved`/`Cleaning` |

### 26. `ipd_admissions` *(1 Row per Stay — 10-Day Care Details in MongoDB)*
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique admission ID; referenced by `bed_allocations`, `patient_vitals`, `consultations`, `invoices`, and MongoDB `ipd_daily_care_logs.ipd_admission_id` |
| `ipd_number` | `UNIQUE VARCHAR(30)` | Auto-generated `IPD-100001` |
| `patient_id`, `admitting_doctor_id`, `department_id` | **FK** → `patients`, `doctors`, `departments` | Core admission links |
| `source_opd_visit_id`, `current_bed_id` | **FK** → `opd_visits(id)` / `beds(id)` | Optional OPD referral and current bed |
| `admission_date`, `admission_type`, `status` | `TIMESTAMPTZ` / `CHECK` | Admission time, type, `Admitted`/`Discharged`/`Transferred`/`LAMA`/`Deceased` |
| `expected_discharge_date`, `actual_discharge_date` | `DATE` / `TIMESTAMPTZ` | Planned and actual discharge (`>= admission_date`) |
| `mongo_discharge_doc_id` | `VARCHAR(64)` | Cross-DB link to discharge summary in MongoDB `clinical_and_general_notes` |
| `admitted_by`, `updated_by` | **FK** → `employees(id)` | Staff accountability |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 27. `bed_allocations` *(1 Row per Bed Stay for Billing — Only Splits on Bed Transfer)*
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique allocation ID; referenced by `invoice_items.bed_allocation_id` |
| `ipd_admission_id` | **FK** → `ipd_admissions(id)` | Parent admission |
| `bed_id` | **FK** → `beds(id)` | Allocated bed (partial `UNIQUE` where `allocated_to IS NULL`) |
| `allocated_from`, `allocated_to`, `daily_rate` | `TIMESTAMPTZ` / `NUMERIC(12,2)` | Stay start/end timestamps & locked daily rate |
| `allocated_by` | **FK** → `employees(id)` | Staff who allocated bed |

---

## 7. Billing, Payments & Finance (`6 Tables`)

### 28. `invoices`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`, `billing_id`) | Unique invoice ID; referenced by `invoice_items`, `payments`, `refunds`, `physio_treatment_plans`, `physio_sessions`, `financial_transactions`, `audit_outbox` |
| `invoice_number` | `UNIQUE VARCHAR(30)` | Auto-generated `INV-100001` |
| `patient_id` | **FK** → `patients(id)` | Billed patient |
| `opd_visit_id`, `ipd_admission_id` | **FK** → `opd_visits(id)` / `ipd_admissions(id)` | Optional visit/admission link |
| `billing_type` | `CHECK` | `Physiotherapy-Package`, `Physiotherapy-Session`, `OPD`, `IPD`, `Combined` |
| `invoice_date`, `due_date` | `TIMESTAMPTZ` / `DATE` | Issue and due dates |
| `subtotal_amount`, `discount_amount`, `tax_amount`, `total_amount` | `NUMERIC(12,2) >= 0` | Billing totals |
| `paid_amount`, `refunded_amount`, `balance_amount` | `NUMERIC(12,2)` | Auto-synced from `payments`/`refunds` via trigger + auto-computed `balance_amount` |
| `status`, `pdf_storage_path` | `CHECK` / `TEXT` | Payment state and PDF path |
| `generated_by`, `updated_by` | **FK** → `employees(id)` | **Who billed** and **who updated** |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 29. `invoice_items`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique bill line ID |
| `invoice_id` | **FK** → `invoices(id)` | Parent invoice |
| `charge_category`, `description`, `quantity`, `unit_price`, `discount_amount`, `tax_amount`, `line_total` | `CHECK` / `VARCHAR` / `NUMERIC` | `Physio-Package`, `Physio-Session`, `Consultation`, `Bed-Room`, `Other` + line math |
| `consultation_id`, `physio_plan_id`, `physio_session_id`, `bed_allocation_id` | **FK** → `consultations`, `physio_treatment_plans`, `physio_sessions`, `bed_allocations` | Source billable record links (supports Full-Package and Per-Session billing) |

### 30. `payments`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique payment ID; referenced by `refunds.payment_id`, `financial_transactions.payment_id` |
| `payment_number` | `UNIQUE VARCHAR(30)` | Auto-generated `PAY-100001` |
| `invoice_id`, `patient_id` | **FK** → `invoices`, `patients` | Invoice & paying patient |
| `payment_date`, `amount`, `payment_method`, `transaction_reference`, `status` | `TIMESTAMPTZ` / `NUMERIC` / `CHECK` / `VARCHAR` | Receipt details |
| `received_by`, `created_by`, `updated_by` | **FK** → `employees(id)` | Cashier & audit staff IDs |
| `created_at`, `updated_at` | `TIMESTAMPTZ` | Creation and update timestamps |

### 31. `refunds`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique refund ID; referenced by `financial_transactions.refund_id` |
| `refund_number` | `UNIQUE VARCHAR(30)` | Refund voucher number |
| `invoice_id`, `payment_id`, `patient_id` | **FK** → `invoices`, `payments`, `patients` | Linked invoice, payment, patient |
| `refund_amount`, `refund_method`, `status` | `NUMERIC` / `CHECK` | Amount, method, approval state |
| `approved_by`, `processed_by`, `processed_at`, `created_at` | **FK** → `employees(id)` / `TIMESTAMPTZ` | Approver/processor IDs & timestamps |

### 32. `financial_accounts`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique account ID; referenced by `financial_transactions.account_id` |
| `account_code`, `account_name`, `account_type`, `parent_account_id`, `is_active`, `created_at` | `UNIQUE` / `CHECK` / **FK** → `financial_accounts(id)` | Chart of Accounts with self-referencing parent hierarchy |

### 33. `financial_transactions`
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `id` | **PK** (`UUID`) | Unique ledger entry ID |
| `transaction_number`, `transaction_date`, `transaction_type`, `amount`, `payment_mode`, `category` | `UNIQUE` / `TIMESTAMPTZ` / `CHECK` / `NUMERIC` / `VARCHAR` | Ledger entry details |
| `account_id`, `department_id` | **FK** → `financial_accounts`, `departments` | Account & department |
| `invoice_id`, `payment_id`, `refund_id`, `payroll_run_id` | **FK** → `invoices`, `payments`, `refunds`, `payroll_runs` | Source operational transaction links |
| `recorded_by`, `approved_by`, `created_at` | **FK** → `employees(id)` / `TIMESTAMPTZ` | Accountant/approver IDs & timestamp |

---

# PART 2: NoSQL DATABASE — MongoDB (**7 Collections**)

### 1. `audit_events` — Role-Filterable Create, Update & Delete History
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `event_id` | `UNIQUE UUID` | Matches SQL `audit_outbox.event_id` |
| `actor_id` | **Link** → SQL `user_accounts(id)` | Staff/user who performed action |
| `actor_role` | **Indexed** (`String`) | `Doctor`, `Nurse`, `Patient`, `Biller`, `Receptionist`, `Watchman`, `HR`, `Accountant`, `Admin` |
| `actor_name` | `String` | Display name snapshot |
| `entity_type`, `entity_id` | **Indexed** (`String`) / **Link** → SQL row `id` or Mongo doc ID | SQL table or MongoDB collection (`clinical_and_general_notes`, `ipd_daily_care_logs`, `patient_medical_histories`) & record ID changed |
| `patient_id`, `treatment_id`, `billing_id` | **Links** → SQL `patients(id)`, `physio_treatment_plans(id)`, `invoices(id)` | Direct filter links |
| `action` | `String` | `CREATE`, `UPDATE`, `DELETE`, `DEACTIVATE`, `DISCOUNT`, `SESSION_ATTENDED` |
| `changed_fields`, `old_values`, `new_values` | `Array` / `Object` / `Object` | Field-level change diffs |
| `timestamp`, `request_id`, `additional_metadata` | **Indexed** `ISODate` / `String` / `Object` | UTC time (7-year retention), trace ID, IP/browser |

### 2. `clinical_and_general_notes` — All Notes Taking
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `note_id` | `UNIQUE UUID` | Referenced by SQL `consultations.mongo_note_id`, `physio_sessions.mongo_note_id`, `ipd_admissions.mongo_discharge_doc_id` |
| `note_type` | **Indexed** (`String`) | `physio_session`, `consultation`, `nursing`, `discharge`, `appointment`, `billing`, `shift` |
| `patient_id`, `doctor_id`, `nurse_id` | **Links** → SQL `patients(id)`, `doctors(id)`, `employees(id)` | Patient & clinicians |
| `treatment_id`, `session_id`, `billing_id`, `opd_visit_id`, `ipd_admission_id` | **Links** → SQL `physio_treatment_plans`, `physio_sessions`, `invoices`, `opd_visits`, `ipd_admissions` | Context links |
| `author_id`, `author_role` | **Link** → SQL `employees(id)` / `String` | Author & role |
| `title`, `content`, `attachments` | `String` / `Array` | Rich notes, exercise instructions, file attachments |
| `created_by`, `updated_by`, `created_at`, `updated_at` | **Links** → SQL `employees(id)` / `ISODate` | Creator/editor & timestamps |

### 3. `patient_medical_histories` — Patient Medical History (Moved Out of SQL)
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `history_id` | `UNIQUE UUID` | Unique document ID |
| `patient_id` | **UNIQUE Link** → SQL `patients(id)` | 1:1 link to SQL patient |
| `uhid` | **Indexed** (`String`) | Patient UHID |
| `allergies`, `chronic_conditions`, `past_surgeries`, `current_medications`, `family_history`, `immunizations` | `Array<Object>` | Flexible clinical history arrays |
| `extended_profile`, `summary_notes` | `Object` / `String` | Extended address, national ID, emergency contact, clinical summary |
| `recorded_by`, `updated_by`, `created_at`, `updated_at` | **Links** → SQL `employees(id)` / `ISODate` | Clinicians & timestamps |

### 4. `ipd_daily_care_logs` — 10-Day Bed Stay Daily Details (Moved Out of SQL)
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `log_id` | `UNIQUE UUID` | Unique daily care log ID |
| `ipd_admission_id`, `bed_id`, `patient_id` | **Links** → SQL `ipd_admissions(id)`, `beds(id)`, `patients(id)` | Parent admission, bed, and patient |
| `day_number`, `log_date`, `shift_name` | `Int` / `Date` / `String` | Stay day (`1..10`), calendar date, shift |
| `nurse_id`, `doctor_id` | **Links** → SQL `employees(id)`, `doctors(id)` | Attending nurse & doctor |
| `observations`, `treatments_given`, `intake_ml`, `output_ml`, `pain_score` | `String` / `Array` / `Number` | Daily shift observations, procedures, I/O chart, pain score |
| `created_by`, `updated_by`, `created_at`, `updated_at` | **Links** → SQL `employees(id)` / `ISODate` | Accountability & timestamps |

### 5. `user_activity_logs` — Login, Logout & Module Access
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `event_id` | `UNIQUE UUID` | Unique activity ID |
| `user_id`, `actor_role` | **Link** → SQL `user_accounts(id)` / `String` | User and role |
| `action`, `module`, `entity_id` | `String` / `UUID` | `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `MODULE_VIEW`, `PDF_EXPORT` |
| `timestamp`, `request_id`, `additional_metadata` | **Indexed** `ISODate` / `String` / `Object` | Time (2-year retention), trace ID, IP & device |

### 6. `system_event_logs` — Worker & System Jobs
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `event_id` | `UNIQUE UUID` | Unique system event ID |
| `entity_type`, `entity_id`, `action` | `String` / `UUID` | `outbox_worker`, `invoice_pdf`, `payroll_run` & action |
| `timestamp`, `request_id`, `additional_metadata` | **TTL** `ISODate` / `String` / `Object` | Time (180-day TTL), trace ID, job metrics |

### 7. `error_logs` — Failed Operations & Exceptions
| Field | Key / Link | Description |
| :--- | :--- | :--- |
| `_id` | **PK** (`ObjectId`) | MongoDB internal ID |
| `event_id` | `UNIQUE UUID` | Unique error ID |
| `user_id`, `actor_role`, `entity_type`, `entity_id` | **Link** → SQL `user_accounts(id)` / `String` / `UUID` | User, role, and target module |
| `action`, `timestamp`, `request_id`, `additional_metadata` | `String` / **TTL** `ISODate` / **Indexed** `String` / `Object` | `OPERATION_FAILED`, 90–180-day TTL, error code/message/endpoint (no PHI/secrets) |
