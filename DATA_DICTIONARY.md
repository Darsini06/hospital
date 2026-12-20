# Hospital Management ERP — Complete Table & Field Data Dictionary

This reference documents **every table and every field (column)** in [supabase_full_schema.sql](file:///d:/Hospital_ERP/supabase_full_schema.sql) (53 tables + 7 reporting views), including data types, constraints, foreign keys, and business descriptions.

---

## Module 0 & RBAC: Departments, Roles, Permissions & Security

### 1. `departments`
Master directory of clinical and administrative hospital departments.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique department identifier. |
| `code` | `VARCHAR(20) NOT NULL UNIQUE` | Short department code (e.g., `CARD`, `LAB`, `BILL`). |
| `name` | `VARCHAR(120) NOT NULL UNIQUE` | Full department name (e.g., `Cardiology`). |
| `description` | `TEXT` | Optional overview of department scope. |
| `is_clinical` | `BOOLEAN NOT NULL DEFAULT TRUE` | Distinguishes clinical units (`TRUE`) from back-office units (`FALSE`). |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Soft-active flag to hide retired departments without breaking history. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Record creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated via trigger on modification. |

### 2. `roles`
System and custom RBAC roles defining employee access tiers.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique role identifier. |
| `code` | `VARCHAR(50) NOT NULL UNIQUE` | Machine code (`SUPER_ADMIN`, `DOCTOR`, `NURSE`, etc.). |
| `name` | `VARCHAR(100) NOT NULL UNIQUE` | Human-readable role title. |
| `description` | `TEXT` | Summary of the role's responsibilities. |
| `is_system_role` | `BOOLEAN NOT NULL DEFAULT TRUE` | Marks built-in required ERP roles. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Record creation timestamp. |

### 3. `permissions`
Atomic module-action permissions assigned to roles.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique permission identifier. |
| `module` | `VARCHAR(60) NOT NULL` | Module key (`patients`, `opd`, `ipd`, `billing`, etc.). |
| `action` | `VARCHAR(40) NOT NULL` | Action key (`view`, `create`, `edit`, `consult`, etc.); unique with `module`. |
| `code` | `VARCHAR(100) NOT NULL UNIQUE` | Canonical permission code (e.g., `patients.create`). |
| `description` | `TEXT` | Explanation of what the permission grants. |

### 4. `role_permissions`
Many-to-many junction linking `roles` to `permissions`.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `role_id` | `UUID PK/FK -> roles(id) ON DELETE CASCADE` | Target role. |
| `permission_id` | `UUID PK/FK -> permissions(id) ON DELETE CASCADE` | Granted permission. |

### 5. `user_accounts`
Application login profiles linked 1:1 to staff records.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique user account identifier. |
| `auth_user_id` | `UUID UNIQUE` | Optional link to Supabase `auth.users(id)`. |
| `employee_id` | `UUID NOT NULL UNIQUE FK -> employees(id) ON DELETE CASCADE` | 1:1 link to the employee record. |
| `username` | `VARCHAR(80) NOT NULL UNIQUE` | Login username. |
| `email` | `VARCHAR(150) NOT NULL UNIQUE` | Login email address. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Enables/suspends login access. |
| `last_login_at` | `TIMESTAMPTZ` | Timestamp of last successful sign-in. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Account creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated via trigger on modification. |

### 6. `user_roles`
Assigns one or more roles to a `user_accounts` record.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `user_id` | `UUID PK/FK -> user_accounts(id) ON DELETE CASCADE` | Target user account. |
| `role_id` | `UUID PK/FK -> roles(id) ON DELETE CASCADE` | Assigned role. |
| `assigned_by` | `UUID FK -> user_accounts(id) ON DELETE SET NULL` | Admin who granted the role. |
| `assigned_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Timestamp when role was assigned. |

### 7. `audit_logs`
Security and compliance trail of critical actions and data changes.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique audit entry ID. |
| `user_id` | `UUID FK -> user_accounts(id) ON DELETE SET NULL` | User who performed the action. |
| `action` | `VARCHAR(50) NOT NULL` | Action type (`INSERT`, `UPDATE`, `DELETE`, `LOGIN`, etc.). |
| `entity_table` | `VARCHAR(80) NOT NULL` | Table affected. |
| `entity_id` | `UUID` | Primary key of affected row. |
| `old_values` | `JSONB` | Snapshot of values before change. |
| `new_values` | `JSONB` | Snapshot of values after change. |
| `ip_address` | `INET` | Client IP address. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Timestamp of the event. |

---

## Module 7: Staff & Employee Management

### 8. `employees`
Central HR master for all staff (doctors, nurses, receptionists, technicians, admin, etc.).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique employee ID. |
| `employee_code` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('EMP-' \|\| LPAD(nextval('emp_code_seq')::TEXT, 5, '0'))` | Auto-generated HR code (`EMP-01001`). |
| `department_id` | `UUID NOT NULL FK -> departments(id) ON DELETE RESTRICT` | Assigned department. |
| `designation` | `VARCHAR(120) NOT NULL` | Job title (e.g., `Senior Nurse`, `Lab Tech`). |
| `first_name` | `VARCHAR(80) NOT NULL` | Staff first name. |
| `last_name` | `VARCHAR(80) NOT NULL` | Staff last name. |
| `gender` | `VARCHAR(20) CHECK ('Male','Female','Other')` | Gender. |
| `date_of_birth` | `DATE` | Birth date. |
| `phone` | `VARCHAR(30) NOT NULL` | Primary contact number. |
| `email` | `VARCHAR(150) UNIQUE` | Official/contact email. |
| `address` | `TEXT` | Residential address. |
| `emergency_contact_name` | `VARCHAR(120)` | Emergency contact person. |
| `emergency_contact_phone` | `VARCHAR(30)` | Emergency contact phone. |
| `employment_type` | `VARCHAR(30) NOT NULL DEFAULT 'Full-Time' CHECK ('Full-Time','Part-Time','Contract','Visiting')` | Engagement type. |
| `date_of_joining` | `DATE NOT NULL` | Start date at the hospital. |
| `date_of_leaving` | `DATE` | Exit date if resigned/terminated. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Active' CHECK ('Active','On-Leave','Suspended','Resigned','Terminated')` | Current employment status. |
| `basic_salary` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Base monthly salary for payroll. |
| `bank_account_no` | `VARCHAR(50)` | Salary disbursement account number. |
| `bank_name` | `VARCHAR(100)` | Bank name. |
| `tax_identifier` | `VARCHAR(50)` | Tax/PAN/SSN identifier for payroll compliance. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 9. `shifts`
Reusable duty shift definitions.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique shift ID. |
| `code` | `VARCHAR(20) NOT NULL UNIQUE` | Short code (`MORN`, `EVE`, `NIGHT`, `GEN`). |
| `name` | `VARCHAR(80) NOT NULL` | Shift name. |
| `start_time` | `TIME NOT NULL` | Shift start time. |
| `end_time` | `TIME NOT NULL` | Shift end time. |
| `break_minutes` | `INT NOT NULL DEFAULT 0 CHECK (>= 0)` | Scheduled break duration in minutes. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |

### 10. `shift_schedules`
Daily employee duty roster (`UNIQUE (employee_id, shift_date, shift_id)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique schedule ID. |
| `employee_id` | `UUID NOT NULL FK -> employees(id) ON DELETE CASCADE` | Scheduled employee. |
| `shift_id` | `UUID NOT NULL FK -> shifts(id) ON DELETE RESTRICT` | Assigned shift template. |
| `department_id` | `UUID NOT NULL FK -> departments(id) ON DELETE RESTRICT` | Department/ward covered. |
| `shift_date` | `DATE NOT NULL` | Date of duty. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Scheduled' CHECK ('Scheduled','Completed','Swapped','Absent','Cancelled')` | Roster status. |
| `notes` | `TEXT` | Handover or swap remarks. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

### 11. `employee_attendance`
Daily attendance log (`UNIQUE (employee_id, attendance_date)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique attendance ID. |
| `employee_id` | `UUID NOT NULL FK -> employees(id) ON DELETE CASCADE` | Employee. |
| `attendance_date` | `DATE NOT NULL` | Calendar date. |
| `shift_id` | `UUID FK -> shifts(id) ON DELETE SET NULL` | Shift worked. |
| `check_in_time` | `TIMESTAMPTZ` | Actual clock-in timestamp. |
| `check_out_time` | `TIMESTAMPTZ` | Actual clock-out timestamp. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Present' CHECK ('Present','Absent','Half-Day','Late','On-Leave','Holiday')` | Attendance classification. |
| `remarks` | `TEXT` | Late/absence notes. |

### 12. `leave_types`
Leave categories and annual quotas.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique leave type ID. |
| `code` | `VARCHAR(20) NOT NULL UNIQUE` | Code (`CL`, `SL`, `EL`, `LWP`). |
| `name` | `VARCHAR(80) NOT NULL UNIQUE` | Leave name. |
| `max_days_per_year` | `INT NOT NULL DEFAULT 12 CHECK (>= 0)` | Annual entitlement. |
| `is_paid` | `BOOLEAN NOT NULL DEFAULT TRUE` | Determines if leave is paid during payroll. |

### 13. `leave_requests`
Employee leave applications and approvals (`CHECK (end_date >= start_date)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique request ID. |
| `employee_id` | `UUID NOT NULL FK -> employees(id) ON DELETE CASCADE` | Applicant employee. |
| `leave_type_id` | `UUID NOT NULL FK -> leave_types(id) ON DELETE RESTRICT` | Leave category. |
| `start_date` | `DATE NOT NULL` | Leave start date. |
| `end_date` | `DATE NOT NULL` | Leave end date. |
| `total_days` | `NUMERIC(5,1) NOT NULL CHECK (> 0)` | Number of days (supports half-days like `0.5`). |
| `reason` | `TEXT` | Reason for leave. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK ('Pending','Approved','Rejected','Cancelled')` | Approval state. |
| `approved_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Approving manager/HR. |
| `approved_at` | `TIMESTAMPTZ` | Approval timestamp. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Submission timestamp. |

### 14. `payroll_runs`
Monthly payroll processing batch (`UNIQUE (payroll_month, payroll_year)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique payroll run ID. |
| `payroll_month` | `SMALLINT NOT NULL CHECK (1..12)` | Month number. |
| `payroll_year` | `SMALLINT NOT NULL CHECK (>= 2020)` | Calendar year. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Draft' CHECK ('Draft','Processed','Paid','Cancelled')` | Run status. |
| `processed_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | HR/finance officer who processed payroll. |
| `processed_at` | `TIMESTAMPTZ` | Processing timestamp. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

### 15. `payroll_items`
Per-employee salary lines inside a payroll run (`UNIQUE (payroll_run_id, employee_id)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique payslip line ID. |
| `payroll_run_id` | `UUID NOT NULL FK -> payroll_runs(id) ON DELETE CASCADE` | Parent payroll batch. |
| `employee_id` | `UUID NOT NULL FK -> employees(id) ON DELETE RESTRICT` | Paid employee. |
| `basic_salary` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Base pay for the period. |
| `allowances` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Housing, medical, shift allowances. |
| `overtime_pay` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Overtime earnings. |
| `deductions` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Unpaid leave / loan deductions. |
| `tax_deduction` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Income tax / statutory withholding. |
| `net_salary` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Final payable amount. |
| `payment_status` | `VARCHAR(20) NOT NULL DEFAULT 'Pending' CHECK ('Pending','Paid')` | Disbursement status. |
| `paid_at` | `TIMESTAMPTZ` | Salary payout timestamp. |

---

## Module 2: Doctor Management

### 16. `doctors`
Clinical profile for physicians, extending `employees` 1:1.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique doctor ID. |
| `employee_id` | `UUID NOT NULL UNIQUE FK -> employees(id) ON DELETE CASCADE` | Links 1:1 to HR profile. |
| `department_id` | `UUID NOT NULL FK -> departments(id) ON DELETE RESTRICT` | Primary clinical department. |
| `registration_number` | `VARCHAR(80) NOT NULL UNIQUE` | Official medical license/council number. |
| `specialization` | `VARCHAR(120) NOT NULL` | Clinical specialty (e.g., `Cardiology`). |
| `qualification` | `VARCHAR(200) NOT NULL` | Degrees (e.g., `MBBS, MD`). |
| `experience_years` | `SMALLINT NOT NULL DEFAULT 0 CHECK (>= 0)` | Years of practice. |
| `consultation_fee` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Standard new-visit fee. |
| `follow_up_fee` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Follow-up visit fee. |
| `avg_consultation_minutes` | `SMALLINT NOT NULL DEFAULT 15 CHECK (> 0)` | Average consult duration for scheduling. |
| `is_available_for_booking` | `BOOLEAN NOT NULL DEFAULT TRUE` | Master toggle to allow/pause bookings. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 17. `doctor_schedules`
Recurring weekly consultation hours (`CHECK (end_time > start_time)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique schedule row ID. |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE CASCADE` | Doctor. |
| `day_of_week` | `SMALLINT NOT NULL CHECK (0..6)` | Day (`0` = Sunday … `6` = Saturday). |
| `start_time` | `TIME NOT NULL` | Session start time. |
| `end_time` | `TIME NOT NULL` | Session end time. |
| `slot_duration_minutes` | `SMALLINT NOT NULL DEFAULT 15 CHECK (> 0)` | Appointment slot length. |
| `max_patients_per_slot` | `SMALLINT NOT NULL DEFAULT 1 CHECK (> 0)` | Capacity per time slot. |
| `consultation_room` | `VARCHAR(40)` | OPD room number/name. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active toggle for this session. |

### 18. `doctor_leaves`
Specific time-window unavailability overrides (`CHECK (unavailable_to > unavailable_from)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique block ID. |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE CASCADE` | Doctor unavailable during window. |
| `unavailable_from` | `TIMESTAMPTZ NOT NULL` | Start timestamp of unavailability. |
| `unavailable_to` | `TIMESTAMPTZ NOT NULL` | End timestamp of unavailability. |
| `reason` | `TEXT` | Reason (OT surgery, conference, leave). |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

---

## Module 1: Patient Management

### 19. `patients`
Master patient registry with auto-generated UHID (`trg_patients_uhid`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Internal unique patient UUID. |
| `uhid` | `VARCHAR(30) NOT NULL UNIQUE` | Unique Hospital ID (`UHID-YYYY-XXXXXX`), auto-generated on insert if omitted. |
| `first_name` | `VARCHAR(80) NOT NULL` | Patient first name. |
| `last_name` | `VARCHAR(80) NOT NULL` | Patient last name. |
| `date_of_birth` | `DATE NOT NULL` | Date of birth. |
| `gender` | `VARCHAR(20) NOT NULL CHECK ('Male','Female','Other')` | Gender. |
| `blood_group` | `VARCHAR(10) CHECK ('A+','A-','B+','B-','AB+','AB-','O+','O-','Unknown')` | Blood group. |
| `marital_status` | `VARCHAR(20) CHECK ('Single','Married','Divorced','Widowed','Other')` | Marital status. |
| `phone` | `VARCHAR(30) NOT NULL` | Primary phone (indexed for fast lookup). |
| `email` | `VARCHAR(150)` | Email address. |
| `address` | `TEXT` | Street address. |
| `city` | `VARCHAR(80)` | City. |
| `state` | `VARCHAR(80)` | State/province. |
| `postal_code` | `VARCHAR(20)` | ZIP/postal code. |
| `country` | `VARCHAR(80) DEFAULT 'India'` | Country. |
| `national_id_type` | `VARCHAR(40)` | ID type (Aadhaar, Passport, SSN, etc.). |
| `national_id_number` | `VARCHAR(80)` | Government ID number. |
| `emergency_contact_name` | `VARCHAR(120)` | Next-of-kin / emergency contact name. |
| `emergency_contact_relation` | `VARCHAR(50)` | Relationship to patient. |
| `emergency_contact_phone` | `VARCHAR(30)` | Emergency phone number. |
| `insurance_provider` | `VARCHAR(120)` | Insurer/TPA name. |
| `insurance_policy_no` | `VARCHAR(80)` | Insurance policy/member number. |
| `registered_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Receptionist/staff who registered patient. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active patient record flag. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Registration timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 20. `patient_medical_history`
Longitudinal patient allergies, chronic illnesses, surgeries, and medications.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique history record ID. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE CASCADE` | Patient. |
| `record_type` | `VARCHAR(40) NOT NULL CHECK ('Allergy','Chronic-Condition','Past-Surgery','Family-History','Immunization','Current-Medication')` | Category of medical history. |
| `title` | `VARCHAR(200) NOT NULL` | Condition/allergy/surgery name. |
| `details` | `TEXT` | Detailed clinical notes. |
| `severity` | `VARCHAR(20) CHECK ('Mild','Moderate','Severe')` | Severity indicator. |
| `diagnosed_date` | `DATE` | Date recorded/diagnosed. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Whether condition/medication is still active. |
| `recorded_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Clinician who logged it. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

---

## Module 3: Appointment Management

### 21. `appointments`
Doctor-wise online & offline appointment scheduling and daily token queue (`UNIQUE (doctor_id, appointment_date, token_number)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique appointment ID. |
| `appointment_number` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('APT-' \|\| LPAD(nextval('appt_no_seq')::TEXT, 6, '0'))` | Auto-generated booking reference (`APT-100001`). |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Booked patient. |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Assigned doctor. |
| `department_id` | `UUID NOT NULL FK -> departments(id) ON DELETE RESTRICT` | Clinical department. |
| `appointment_date` | `DATE NOT NULL` | Date of appointment. |
| `slot_start_time` | `TIME NOT NULL` | Scheduled slot start. |
| `slot_end_time` | `TIME` | Scheduled slot end. |
| `booking_channel` | `VARCHAR(20) NOT NULL DEFAULT 'Walk-In' CHECK ('Online','Walk-In','Phone','Referral')` | Booking source. |
| `visit_type` | `VARCHAR(20) NOT NULL DEFAULT 'New' CHECK ('New','Follow-Up','Emergency')` | Visit classification (affects fee). |
| `token_number` | `INT NOT NULL CHECK (> 0)` | Queue token number per doctor per day. |
| `status` | `VARCHAR(25) NOT NULL DEFAULT 'Scheduled' CHECK ('Scheduled','Checked-In','In-Consultation','Completed','Cancelled','No-Show','Rescheduled')` | Appointment lifecycle status. |
| `cancellation_reason` | `TEXT` | Reason recorded when cancelled. |
| `cancelled_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff who cancelled. |
| `booked_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff who created booking (`NULL` for self-online). |
| `notes` | `TEXT` | Front-desk remarks. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

---

## Module 4: OPD Management & Shared Clinical Records

### 22. `opd_visits`
Outpatient encounter tracking from registration to consultation completion or IPD referral.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique OPD visit ID. |
| `opd_number` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('OPD-' \|\| LPAD(nextval('opd_no_seq')::TEXT, 6, '0'))` | Auto-generated OPD number (`OPD-100001`). |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient. |
| `appointment_id` | `UUID UNIQUE FK -> appointments(id) ON DELETE SET NULL` | Optional 1:1 link to originating appointment (`NULL` for direct walk-ins). |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Consulting doctor. |
| `department_id` | `UUID NOT NULL FK -> departments(id) ON DELETE RESTRICT` | OPD department. |
| `visit_date` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Visit check-in timestamp. |
| `chief_complaint` | `TEXT` | Patient's primary reason for visit. |
| `visit_status` | `VARCHAR(25) NOT NULL DEFAULT 'Waiting' CHECK ('Waiting','Vitals-Recorded','In-Consultation','Completed','Referred-To-IPD','Cancelled')` | Clinical workflow stage. |
| `follow_up_date` | `DATE` | Recommended next visit date. |
| `registered_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Receptionist who checked in the patient. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 23. `patient_vitals`
Vitals recorded by nurses/doctors for either OPD or IPD (`CHECK (opd_visit_id IS NOT NULL OR ipd_admission_id IS NOT NULL)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique vitals reading ID. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE CASCADE` | Patient. |
| `opd_visit_id` | `UUID FK -> opd_visits(id) ON DELETE CASCADE` | Linked OPD visit (if outpatient). |
| `ipd_admission_id` | `UUID FK -> ipd_admissions(id) ON DELETE CASCADE` | Linked IPD admission (if inpatient). |
| `recorded_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Nurse/doctor who recorded vitals. |
| `recorded_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Measurement timestamp. |
| `temperature_c` | `NUMERIC(4,1)` | Body temperature (°C). |
| `blood_pressure_systolic` | `SMALLINT` | Systolic BP (mmHg). |
| `blood_pressure_diastolic` | `SMALLINT` | Diastolic BP (mmHg). |
| `pulse_bpm` | `SMALLINT` | Heart rate (beats/min). |
| `respiratory_rate` | `SMALLINT` | Breaths per minute. |
| `spo2_percent` | `NUMERIC(5,2)` | Oxygen saturation (%). |
| `weight_kg` | `NUMERIC(6,2)` | Weight (kg). |
| `height_cm` | `NUMERIC(5,2)` | Height (cm). |
| `bmi` | `NUMERIC(5,2)` | Body Mass Index. |
| `blood_glucose_mgdl` | `NUMERIC(6,2)` | Blood sugar (mg/dL). |
| `notes` | `TEXT` | Additional clinical remarks. |

### 24. `consultations`
Doctor clinical examination, diagnosis, and treatment plan for OPD or IPD (`CHECK (opd_visit_id IS NOT NULL OR ipd_admission_id IS NOT NULL)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique consultation ID. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient. |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Examining doctor. |
| `opd_visit_id` | `UUID FK -> opd_visits(id) ON DELETE CASCADE` | Linked OPD visit. |
| `ipd_admission_id` | `UUID FK -> ipd_admissions(id) ON DELETE CASCADE` | Linked IPD admission (daily rounds/consults). |
| `consultation_date` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Consultation timestamp. |
| `symptoms` | `TEXT` | Reported symptoms. |
| `clinical_examination` | `TEXT` | Physical exam findings. |
| `diagnosis_code` | `VARCHAR(30)` | Standardized code (e.g., ICD-10). |
| `diagnosis_summary` | `TEXT NOT NULL` | Clinical diagnosis text. |
| `treatment_plan` | `TEXT` | Recommended treatment/procedures. |
| `advice` | `TEXT` | Diet, lifestyle, or precaution advice. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

---

## Module 5: IPD Management (Wards, Rooms, Beds, Admissions, Nursing, Discharge)

### 25. `wards`
Hospital inpatient wings/wards.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique ward ID. |
| `code` | `VARCHAR(20) NOT NULL UNIQUE` | Short ward code (`ICU-1`, `GEN-M`). |
| `name` | `VARCHAR(100) NOT NULL UNIQUE` | Ward name. |
| `department_id` | `UUID FK -> departments(id) ON DELETE SET NULL` | Owning department. |
| `ward_type` | `VARCHAR(30) NOT NULL CHECK ('General','Semi-Private','Private','ICU','NICU','Emergency','Maternity')` | Ward classification. |
| `floor_number` | `VARCHAR(20)` | Building floor. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |

### 26. `rooms`
Rooms within wards (`UNIQUE (ward_id, room_number)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique room ID. |
| `ward_id` | `UUID NOT NULL FK -> wards(id) ON DELETE RESTRICT` | Parent ward. |
| `room_number` | `VARCHAR(30) NOT NULL` | Room label/number. |
| `room_type` | `VARCHAR(30) NOT NULL CHECK ('Single','Double','Shared','ICU-Bay','Suite')` | Room category. |
| `daily_charge` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Default daily room/bed tariff. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |

### 27. `beds`
Individual beds inside rooms (`UNIQUE (room_id, bed_number)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique bed ID. |
| `room_id` | `UUID NOT NULL FK -> rooms(id) ON DELETE RESTRICT` | Parent room. |
| `bed_number` | `VARCHAR(30) NOT NULL` | Bed identifier (`B1`, `B2`). |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Available' CHECK ('Available','Occupied','Maintenance','Reserved','Cleaning')` | Real-time bed availability status. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |

### 28. `ipd_admissions`
Inpatient admission lifecycle record.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique admission ID. |
| `ipd_number` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('IPD-' \|\| LPAD(nextval('ipd_no_seq')::TEXT, 6, '0'))` | Auto-generated IPD number (`IPD-100001`). |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Admitted patient. |
| `admitting_doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Primary attending/admitting doctor. |
| `department_id` | `UUID NOT NULL FK -> departments(id) ON DELETE RESTRICT` | Admitting department. |
| `source_opd_visit_id` | `UUID FK -> opd_visits(id) ON DELETE SET NULL` | Originating OPD visit if referred from OPD. |
| `current_bed_id` | `UUID FK -> beds(id) ON DELETE SET NULL` | Current occupied bed. |
| `admission_date` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Admission timestamp. |
| `admission_type` | `VARCHAR(20) NOT NULL DEFAULT 'Planned' CHECK ('Planned','Emergency','Transfer')` | Admission mode. |
| `admission_reason` | `TEXT NOT NULL` | Clinical reason for admission. |
| `provisional_diagnosis` | `TEXT` | Initial working diagnosis. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Admitted' CHECK ('Admitted','Discharged','Transferred','LAMA','Deceased')` | Admission status. |
| `expected_discharge_date` | `DATE` | Estimated discharge date. |
| `actual_discharge_date` | `TIMESTAMPTZ` | Actual discharge timestamp. |
| `admitted_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff who processed admission. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 29. `bed_allocations`
Historical timeline of beds occupied during an admission (supports bed transfers and accurate daily room billing).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique allocation ID. |
| `ipd_admission_id` | `UUID NOT NULL FK -> ipd_admissions(id) ON DELETE CASCADE` | IPD admission. |
| `bed_id` | `UUID NOT NULL FK -> beds(id) ON DELETE RESTRICT` | Allocated bed. |
| `allocated_from` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Check-in time to this bed. |
| `allocated_to` | `TIMESTAMPTZ` | Check-out/transfer time (`NULL` while current). |
| `daily_rate` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Locked daily charge rate at allocation time. |
| `allocated_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff who assigned/transferred bed. |
| `notes` | `TEXT` | Transfer/allocation notes. |

### 30. `nursing_notes`
Shift-wise inpatient nursing observations and fluid charting.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique note ID. |
| `ipd_admission_id` | `UUID NOT NULL FK -> ipd_admissions(id) ON DELETE CASCADE` | IPD admission. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient. |
| `nurse_id` | `UUID NOT NULL FK -> employees(id) ON DELETE RESTRICT` | Recording nurse. |
| `shift_id` | `UUID FK -> shifts(id) ON DELETE SET NULL` | Duty shift. |
| `note_time` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Observation timestamp. |
| `observations` | `TEXT NOT NULL` | Clinical nursing notes. |
| `intake_ml` | `NUMERIC(8,2) CHECK (>= 0)` | Fluid intake (mL). |
| `output_ml` | `NUMERIC(8,2) CHECK (>= 0)` | Fluid output (mL). |
| `pain_score` | `SMALLINT CHECK (0..10)` | Patient pain scale (0–10). |

### 31. `ipd_treatments`
Inpatient procedures, medications, therapies, and surgeries ordered and tracked during stay.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique treatment ID. |
| `ipd_admission_id` | `UUID NOT NULL FK -> ipd_admissions(id) ON DELETE CASCADE` | IPD admission. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient. |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Ordering doctor. |
| `administered_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Nurse/clinician who executed treatment. |
| `treatment_name` | `VARCHAR(200) NOT NULL` | Procedure/therapy/medication description. |
| `treatment_type` | `VARCHAR(30) NOT NULL CHECK ('Procedure','Medication','Therapy','Observation','Surgery')` | Category. |
| `scheduled_at` | `TIMESTAMPTZ` | Planned execution time. |
| `administered_at` | `TIMESTAMPTZ` | Actual execution time. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Ordered' CHECK ('Ordered','In-Progress','Completed','Skipped','Cancelled')` | Execution status. |
| `charge_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Billable amount for IPD billing. |
| `notes` | `TEXT` | Administration remarks. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Order timestamp. |

### 32. `discharge_summaries`
1:1 final clinical summary upon inpatient discharge.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique summary ID. |
| `ipd_admission_id` | `UUID NOT NULL UNIQUE FK -> ipd_admissions(id) ON DELETE CASCADE` | 1:1 link to IPD admission. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Discharged patient. |
| `discharging_doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Authorizing doctor. |
| `discharge_type` | `VARCHAR(20) NOT NULL DEFAULT 'Normal' CHECK ('Normal','Referred','LAMA','Expired')` | Outcome/type of discharge. |
| `final_diagnosis` | `TEXT NOT NULL` | Confirmed final diagnosis. |
| `treatment_given` | `TEXT NOT NULL` | Summary of inpatient course & treatments. |
| `condition_at_discharge` | `TEXT` | Patient stability at discharge. |
| `discharge_medications` | `TEXT` | Take-home medication summary. |
| `follow_up_instructions` | `TEXT` | Care & warning instructions. |
| `follow_up_date` | `DATE` | Scheduled follow-up date. |
| `discharged_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Discharge timestamp. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

---

## Module 8 (18): Inventory, Pharmacy Stock & Purchase Management

### 33. `inventory_categories`
Top-level classification for medicines, consumables, and medical equipment.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique category ID. |
| `name` | `VARCHAR(100) NOT NULL UNIQUE` | Category name (e.g., `Antibiotics`, `Surgical Gloves`, `ICU Monitors`). |
| `item_type` | `VARCHAR(30) NOT NULL CHECK ('Medicine','Consumable','Medical-Equipment')` | Inventory class. |
| `description` | `TEXT` | Category description. |

### 34. `suppliers`
Vendors supplying medicines, consumables, and hospital equipment.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique supplier ID. |
| `supplier_code` | `VARCHAR(30) NOT NULL UNIQUE` | Vendor code. |
| `name` | `VARCHAR(150) NOT NULL` | Supplier company name. |
| `contact_person` | `VARCHAR(120)` | Account representative. |
| `phone` | `VARCHAR(30) NOT NULL` | Contact phone. |
| `email` | `VARCHAR(150)` | Contact email. |
| `address` | `TEXT` | Vendor address. |
| `tax_registration_no` | `VARCHAR(60)` | GST/VAT/tax ID. |
| `payment_terms` | `VARCHAR(100)` | Credit terms (e.g., `Net 30`). |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active vendor flag. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 35. `inventory_items`
Master catalog of medicines, consumables, and medical equipment.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique item ID. |
| `sku` | `VARCHAR(50) NOT NULL UNIQUE` | Unique stock-keeping unit code. |
| `name` | `VARCHAR(180) NOT NULL` | Brand/item name. |
| `generic_name` | `VARCHAR(180)` | Generic molecule/equipment family. |
| `category_id` | `UUID NOT NULL FK -> inventory_categories(id) ON DELETE RESTRICT` | Inventory category. |
| `item_type` | `VARCHAR(30) NOT NULL CHECK ('Medicine','Consumable','Medical-Equipment')` | Item class. |
| `unit_of_measure` | `VARCHAR(30) NOT NULL` | Unit (`Tablet`, `Vial`, `Box`, `Piece`). |
| `reorder_level` | `NUMERIC(10,2) NOT NULL DEFAULT 10 CHECK (>= 0)` | Minimum threshold triggering low-stock alerts. |
| `current_stock` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Aggregated available stock. |
| `unit_cost` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Default purchase cost. |
| `selling_price` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Standard patient billing price. |
| `manufacturer` | `VARCHAR(150)` | Manufacturer name. |
| `requires_prescription` | `BOOLEAN NOT NULL DEFAULT FALSE` | Whether Rx is mandatory to dispense. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 36. `inventory_batches`
Lot/batch expiry tracking for medicines and serial/maintenance tracking for equipment (`UNIQUE (inventory_item_id, batch_or_serial_no)`).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique batch/asset ID. |
| `inventory_item_id` | `UUID NOT NULL FK -> inventory_items(id) ON DELETE RESTRICT` | Parent item. |
| `supplier_id` | `UUID FK -> suppliers(id) ON DELETE SET NULL` | Source supplier. |
| `batch_or_serial_no` | `VARCHAR(80) NOT NULL` | Batch number (medicines) or serial number (equipment). |
| `expiry_date` | `DATE` | Expiration date (`NULL` for equipment). |
| `quantity_received` | `NUMERIC(12,2) NOT NULL CHECK (>= 0)` | Original received quantity. |
| `quantity_available` | `NUMERIC(12,2) NOT NULL CHECK (>= 0)` | Remaining stock in this batch. |
| `unit_cost` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Actual batch purchase unit cost. |
| `selling_price` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Batch MRP/selling price. |
| `storage_location` | `VARCHAR(80)` | Shelf/store/room location. |
| `equipment_status` | `VARCHAR(30) CHECK ('Operational','Under-Maintenance','Calibration-Due','Retired')` | Asset condition for medical equipment. |
| `received_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Stock receipt timestamp. |

### 37. `purchase_orders`
Procurement orders placed with suppliers.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique PO ID. |
| `po_number` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('PO-' \|\| LPAD(nextval('po_no_seq')::TEXT, 6, '0'))` | Auto-generated PO number (`PO-100001`). |
| `supplier_id` | `UUID NOT NULL FK -> suppliers(id) ON DELETE RESTRICT` | Target supplier. |
| `department_id` | `UUID FK -> departments(id) ON DELETE SET NULL` | Requesting department. |
| `order_date` | `DATE NOT NULL DEFAULT CURRENT_DATE` | PO issue date. |
| `expected_delivery_date` | `DATE` | Expected arrival date. |
| `status` | `VARCHAR(25) NOT NULL DEFAULT 'Draft' CHECK ('Draft','Submitted','Approved','Partially-Received','Received','Cancelled')` | PO lifecycle status. |
| `subtotal_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Pre-tax total. |
| `tax_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Total purchase tax. |
| `total_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Grand PO total. |
| `created_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff who created PO. |
| `approved_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Manager who approved PO. |
| `notes` | `TEXT` | Delivery/PO instructions. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 38. `purchase_order_items`
Line items within a purchase order.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique PO line ID. |
| `purchase_order_id` | `UUID NOT NULL FK -> purchase_orders(id) ON DELETE CASCADE` | Parent PO. |
| `inventory_item_id` | `UUID NOT NULL FK -> inventory_items(id) ON DELETE RESTRICT` | Ordered item. |
| `quantity_ordered` | `NUMERIC(12,2) NOT NULL CHECK (> 0)` | Ordered quantity. |
| `quantity_received` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Received-to-date quantity. |
| `unit_cost` | `NUMERIC(12,2) NOT NULL CHECK (>= 0)` | Agreed purchase price per unit. |
| `line_total` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Line total cost. |

### 39. `stock_movements`
Audit ledger of every stock increase or decrease.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique movement ID. |
| `inventory_item_id` | `UUID NOT NULL FK -> inventory_items(id) ON DELETE RESTRICT` | Item moved. |
| `batch_id` | `UUID FK -> inventory_batches(id) ON DELETE SET NULL` | Specific batch affected. |
| `movement_type` | `VARCHAR(30) NOT NULL CHECK ('Purchase-In','Pharmacy-Dispense','Department-Issue','Adjustment','Expired-Writeoff','Return')` | Reason for stock change. |
| `quantity_change` | `NUMERIC(12,2) NOT NULL` | Signed delta (`+` in, `-` out). |
| `reference_type` | `VARCHAR(40)` | Source entity name (`PO`, `Dispense`, etc.). |
| `reference_id` | `UUID` | Source record UUID. |
| `performed_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff executing movement. |
| `notes` | `TEXT` | Adjustment/write-off explanation. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Movement timestamp. |

### 40. `stock_alerts`
Actionable alerts for low stock, expiry, or equipment maintenance.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique alert ID. |
| `inventory_item_id` | `UUID NOT NULL FK -> inventory_items(id) ON DELETE CASCADE` | Flagged item. |
| `batch_id` | `UUID FK -> inventory_batches(id) ON DELETE CASCADE` | Flagged batch/equipment (optional). |
| `alert_type` | `VARCHAR(30) NOT NULL CHECK ('Low-Stock','Out-Of-Stock','Near-Expiry','Expired','Maintenance-Due')` | Alert classification. |
| `message` | `TEXT NOT NULL` | Human-readable alert message. |
| `is_resolved` | `BOOLEAN NOT NULL DEFAULT FALSE` | Resolution flag (indexed for active alerts). |
| `resolved_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Staff who resolved the alert. |
| `resolved_at` | `TIMESTAMPTZ` | Resolution timestamp. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Alert creation timestamp. |

---

## Prescriptions, Pharmacy Dispensing & Laboratory

### 41. `prescriptions`
Doctor-issued medication orders linked to a consultation.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique prescription ID. |
| `prescription_number` | `VARCHAR(30) NOT NULL UNIQUE` | Prescription reference number. |
| `consultation_id` | `UUID NOT NULL FK -> consultations(id) ON DELETE CASCADE` | Originating consultation. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient. |
| `doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Prescribing doctor. |
| `prescribed_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Timestamp prescribed. |
| `status` | `VARCHAR(25) NOT NULL DEFAULT 'Active' CHECK ('Active','Partially-Dispensed','Dispensed','Cancelled')` | Fulfillment status. |
| `notes` | `TEXT` | Pharmacist/patient instructions. |

### 42. `prescription_items`
Individual drug lines inside a prescription.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique line ID. |
| `prescription_id` | `UUID NOT NULL FK -> prescriptions(id) ON DELETE CASCADE` | Parent prescription. |
| `inventory_item_id` | `UUID FK -> inventory_items(id) ON DELETE SET NULL` | Optional link to in-house pharmacy catalog. |
| `medicine_name` | `VARCHAR(180) NOT NULL` | Prescribed drug name (supports external drugs too). |
| `dosage` | `VARCHAR(60) NOT NULL` | Strength/dose (e.g., `500mg`). |
| `frequency` | `VARCHAR(60) NOT NULL` | Regimen (e.g., `1-0-1`, `BD`). |
| `route` | `VARCHAR(40) DEFAULT 'Oral'` | Route (`Oral`, `IV`, `IM`, `Topical`). |
| `duration_days` | `INT NOT NULL CHECK (> 0)` | Number of days. |
| `quantity_prescribed` | `NUMERIC(10,2) NOT NULL CHECK (> 0)` | Total units prescribed. |
| `instructions` | `TEXT` | Timing notes (e.g., `After food`). |

### 43. `pharmacy_dispenses`
Pharmacy issue/sale transactions to OPD or IPD patients.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique dispense ID. |
| `dispense_number` | `VARCHAR(30) NOT NULL UNIQUE` | Pharmacy issue/receipt number. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient receiving medicines. |
| `prescription_id` | `UUID FK -> prescriptions(id) ON DELETE SET NULL` | Linked doctor prescription (nullable for OTC). |
| `opd_visit_id` | `UUID FK -> opd_visits(id) ON DELETE SET NULL` | Linked OPD visit. |
| `ipd_admission_id` | `UUID FK -> ipd_admissions(id) ON DELETE SET NULL` | Linked IPD admission. |
| `pharmacist_id` | `UUID NOT NULL FK -> employees(id) ON DELETE RESTRICT` | Dispensing pharmacist. |
| `dispensed_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Dispense timestamp. |
| `total_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Total value dispensed. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Dispensed' CHECK ('Pending','Dispensed','Returned','Cancelled')` | Dispense status. |

### 44. `pharmacy_dispense_items`
Batch-level dispensed items for inventory deduction and billing.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique dispense line ID. |
| `dispense_id` | `UUID NOT NULL FK -> pharmacy_dispenses(id) ON DELETE CASCADE` | Parent dispense header. |
| `prescription_item_id` | `UUID FK -> prescription_items(id) ON DELETE SET NULL` | Fulfilled prescription line. |
| `inventory_item_id` | `UUID NOT NULL FK -> inventory_items(id) ON DELETE RESTRICT` | Dispensed medicine/consumable. |
| `batch_id` | `UUID FK -> inventory_batches(id) ON DELETE SET NULL` | Specific batch dispensed (expiry tracking). |
| `quantity` | `NUMERIC(10,2) NOT NULL CHECK (> 0)` | Quantity dispensed. |
| `unit_price` | `NUMERIC(12,2) NOT NULL CHECK (>= 0)` | Selling price per unit. |
| `line_total` | `NUMERIC(12,2) NOT NULL CHECK (>= 0)` | Line subtotal. |

### 45. `lab_tests_catalog`
Master catalog of diagnostic/pathology/radiology tests.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique test catalog ID. |
| `test_code` | `VARCHAR(30) NOT NULL UNIQUE` | Lab code (e.g., `CBC`, `LFT`). |
| `test_name` | `VARCHAR(160) NOT NULL` | Full test name. |
| `category` | `VARCHAR(80) NOT NULL` | Lab section (`Hematology`, `Biochemistry`, `Radiology`). |
| `department_id` | `UUID FK -> departments(id) ON DELETE SET NULL` | Performing department. |
| `sample_type` | `VARCHAR(60)` | Required specimen (`Blood`, `Urine`, `Swab`). |
| `normal_range` | `VARCHAR(120)` | Reference normal range. |
| `unit` | `VARCHAR(40)` | Measurement unit (`mg/dL`, `g/dL`). |
| `price` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Standard test fee. |
| `turnaround_hours` | `INT NOT NULL DEFAULT 24 CHECK (> 0)` | Expected reporting SLA in hours. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |

### 46. `lab_orders`
Doctor test requisitions for OPD or IPD patients.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique lab order ID. |
| `order_number` | `VARCHAR(30) NOT NULL UNIQUE` | Lab requisition number. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Patient. |
| `ordered_by_doctor_id` | `UUID NOT NULL FK -> doctors(id) ON DELETE RESTRICT` | Ordering doctor. |
| `opd_visit_id` | `UUID FK -> opd_visits(id) ON DELETE SET NULL` | Linked OPD visit. |
| `ipd_admission_id` | `UUID FK -> ipd_admissions(id) ON DELETE SET NULL` | Linked IPD admission. |
| `ordered_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Order timestamp. |
| `priority` | `VARCHAR(20) NOT NULL DEFAULT 'Routine' CHECK ('Routine','Urgent','STAT')` | Urgency level. |
| `status` | `VARCHAR(25) NOT NULL DEFAULT 'Ordered' CHECK ('Ordered','Sample-Collected','In-Progress','Completed','Cancelled')` | Overall order state. |
| `notes` | `TEXT` | Clinical instructions for lab. |

### 47. `lab_order_items`
Individual test execution, technician assignment, and verified results.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique test item ID. |
| `lab_order_id` | `UUID NOT NULL FK -> lab_orders(id) ON DELETE CASCADE` | Parent lab order. |
| `lab_test_id` | `UUID NOT NULL FK -> lab_tests_catalog(id) ON DELETE RESTRICT` | Requested test from catalog. |
| `technician_id` | `UUID FK -> employees(id) ON DELETE SET NULL` | Lab technician processing sample. |
| `sample_collected_at` | `TIMESTAMPTZ` | Specimen collection timestamp. |
| `result_value` | `VARCHAR(200)` | Measured result value. |
| `result_unit` | `VARCHAR(40)` | Result unit. |
| `reference_range` | `VARCHAR(120)` | Reference range used for this test. |
| `is_abnormal` | `BOOLEAN NOT NULL DEFAULT FALSE` | Flags out-of-range critical/abnormal results. |
| `remarks` | `TEXT` | Pathologist/technician notes. |
| `verified_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Senior tech/doctor verifying result. |
| `completed_at` | `TIMESTAMPTZ` | Result release timestamp. |
| `status` | `VARCHAR(25) NOT NULL DEFAULT 'Pending' CHECK ('Pending','Sample-Collected','Processing','Completed','Cancelled')` | Individual test status. |

---

## Module 6: Billing & Payment Management

### 48. `invoices`
Unified patient billing header covering OPD, IPD, Pharmacy, Lab, or Combined bills.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique invoice ID. |
| `invoice_number` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('INV-' \|\| LPAD(nextval('invoice_no_seq')::TEXT, 6, '0'))` | Auto-generated invoice number (`INV-100001`). |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Billed patient. |
| `opd_visit_id` | `UUID FK -> opd_visits(id) ON DELETE SET NULL` | Linked OPD visit. |
| `ipd_admission_id` | `UUID FK -> ipd_admissions(id) ON DELETE SET NULL` | Linked IPD admission. |
| `billing_type` | `VARCHAR(20) NOT NULL CHECK ('OPD','IPD','Pharmacy','Lab','Combined')` | Bill category. |
| `invoice_date` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Billing timestamp. |
| `due_date` | `DATE` | Payment due date. |
| `subtotal_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Sum before discounts/taxes. |
| `discount_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Invoice-level discount. |
| `discount_reason` | `TEXT` | Justification for discount. |
| `tax_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (>= 0)` | Total tax. |
| `total_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Net payable amount. |
| `paid_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Total collected payments. |
| `refunded_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Total refunded back to patient. |
| `balance_amount` | `NUMERIC(12,2) GENERATED ALWAYS AS (total_amount - paid_amount + refunded_amount) STORED` | Auto-computed outstanding balance. |
| `status` | `VARCHAR(25) NOT NULL DEFAULT 'Draft' CHECK ('Draft','Issued','Partially-Paid','Paid','Cancelled','Refunded')` | Invoice payment state. |
| `pdf_storage_path` | `TEXT` | Storage path/URL for generated invoice PDF. |
| `generated_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Billing staff who generated invoice. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Auto-updated on edit. |

### 49. `invoice_items`
Itemized bill lines with direct foreign keys back to the clinical/service source.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique line item ID. |
| `invoice_id` | `UUID NOT NULL FK -> invoices(id) ON DELETE CASCADE` | Parent invoice. |
| `charge_category` | `VARCHAR(30) NOT NULL CHECK ('Consultation','Treatment','Lab-Test','Pharmacy','Bed-Room','Nursing','Other')` | Charge classification. |
| `description` | `VARCHAR(250) NOT NULL` | Line description printed on invoice PDF. |
| `quantity` | `NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (> 0)` | Quantity/days/units. |
| `unit_price` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Unit charge. |
| `discount_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Line discount. |
| `tax_amount` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Line tax. |
| `line_total` | `NUMERIC(12,2) NOT NULL DEFAULT 0` | Net line total. |
| `consultation_id` | `UUID FK -> consultations(id) ON DELETE SET NULL` | Links consultation billing. |
| `ipd_treatment_id` | `UUID FK -> ipd_treatments(id) ON DELETE SET NULL` | Links treatment/procedure billing. |
| `lab_order_item_id` | `UUID FK -> lab_order_items(id) ON DELETE SET NULL` | Links lab test billing. |
| `pharmacy_dispense_id` | `UUID FK -> pharmacy_dispenses(id) ON DELETE SET NULL` | Links pharmacy billing. |
| `bed_allocation_id` | `UUID FK -> bed_allocations(id) ON DELETE SET NULL` | Links IPD ward/bed stay billing. |

### 50. `payments`
Individual payment receipts against invoices (supports split/partial payments).
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique payment ID. |
| `payment_number` | `VARCHAR(30) NOT NULL UNIQUE DEFAULT ('PAY-' \|\| LPAD(nextval('payment_no_seq')::TEXT, 6, '0'))` | Auto-generated receipt number (`PAY-100001`). |
| `invoice_id` | `UUID NOT NULL FK -> invoices(id) ON DELETE RESTRICT` | Paid invoice. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Paying patient. |
| `payment_date` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Payment timestamp. |
| `amount` | `NUMERIC(12,2) NOT NULL CHECK (> 0)` | Amount collected. |
| `payment_method` | `VARCHAR(30) NOT NULL CHECK ('Cash','Card','UPI','Bank-Transfer','Insurance','Cheque')` | Payment mode. |
| `transaction_reference` | `VARCHAR(120)` | Gateway/UTR/cheque reference number. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Completed' CHECK ('Completed','Pending','Failed','Reversed')` | Transaction status. |
| `received_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Billing cashier. |
| `notes` | `TEXT` | Payment remarks. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

### 51. `refunds`
Controlled refund request, approval, and payout workflow.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique refund ID. |
| `refund_number` | `VARCHAR(30) NOT NULL UNIQUE` | Refund voucher number. |
| `invoice_id` | `UUID NOT NULL FK -> invoices(id) ON DELETE RESTRICT` | Related invoice. |
| `payment_id` | `UUID FK -> payments(id) ON DELETE SET NULL` | Original payment being refunded. |
| `patient_id` | `UUID NOT NULL FK -> patients(id) ON DELETE RESTRICT` | Recipient patient. |
| `refund_amount` | `NUMERIC(12,2) NOT NULL CHECK (> 0)` | Refunded amount. |
| `reason` | `TEXT NOT NULL` | Mandatory refund justification. |
| `refund_method` | `VARCHAR(30) NOT NULL CHECK ('Cash','Card','Bank-Transfer','UPI')` | Payout method. |
| `status` | `VARCHAR(20) NOT NULL DEFAULT 'Requested' CHECK ('Requested','Approved','Processed','Rejected')` | Approval workflow status. |
| `approved_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Authorizing manager. |
| `processed_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Cashier/accountant who issued refund. |
| `processed_at` | `TIMESTAMPTZ` | Refund payout timestamp. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Request timestamp. |

---

## Module 9 (19): Accounts & Finance Management

### 52. `financial_accounts`
Hierarchical Chart of Accounts for hospital accounting.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique ledger account ID. |
| `account_code` | `VARCHAR(30) NOT NULL UNIQUE` | Accounting code (`1000`, `4000`, `5000`). |
| `account_name` | `VARCHAR(120) NOT NULL` | Ledger name (`OPD Consultation Revenue`, `Staff Salaries & Payroll`). |
| `account_type` | `VARCHAR(20) NOT NULL CHECK ('Asset','Liability','Equity','Income','Expense')` | Accounting classification. |
| `parent_account_id` | `UUID FK -> financial_accounts(id) ON DELETE SET NULL` | Self-referencing parent account for sub-ledgers. |
| `is_active` | `BOOLEAN NOT NULL DEFAULT TRUE` | Active flag. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

### 53. `financial_transactions`
Unified income, expense, and internal transfer ledger linking billing, procurement, refunds, and payroll.
| Field | Type & Constraints | Description |
| :--- | :--- | :--- |
| `id` | `UUID PK DEFAULT gen_random_uuid()` | Unique transaction ID. |
| `transaction_number` | `VARCHAR(40) NOT NULL UNIQUE` | Voucher/journal number. |
| `transaction_date` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Accounting date/time (indexed). |
| `transaction_type` | `VARCHAR(20) NOT NULL CHECK ('Income','Expense','Transfer')` | Cashflow direction. |
| `account_id` | `UUID NOT NULL FK -> financial_accounts(id) ON DELETE RESTRICT` | Target ledger account. |
| `department_id` | `UUID FK -> departments(id) ON DELETE SET NULL` | Cost/revenue center department. |
| `amount` | `NUMERIC(12,2) NOT NULL CHECK (> 0)` | Transaction amount. |
| `payment_mode` | `VARCHAR(30) NOT NULL CHECK ('Cash','Bank','Card','UPI','Cheque','Internal')` | Settlement mode. |
| `category` | `VARCHAR(60) NOT NULL` | Reporting category (`Patient-Billing`, `Payroll`, `Supplier-Purchase`, etc.). |
| `invoice_id` | `UUID FK -> invoices(id) ON DELETE SET NULL` | Optional linked patient invoice. |
| `payment_id` | `UUID FK -> payments(id) ON DELETE SET NULL` | Optional linked payment receipt. |
| `refund_id` | `UUID FK -> refunds(id) ON DELETE SET NULL` | Optional linked refund. |
| `purchase_order_id` | `UUID FK -> purchase_orders(id) ON DELETE SET NULL` | Optional linked supplier PO. |
| `payroll_run_id` | `UUID FK -> payroll_runs(id) ON DELETE SET NULL` | Optional linked payroll batch. |
| `description` | `TEXT` | Voucher narration. |
| `recorded_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Accountant who posted entry. |
| `approved_by` | `UUID FK -> employees(id) ON DELETE SET NULL` | Finance approver. |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT NOW()` | Creation timestamp. |

---

## Module 10: Admin Dashboard & Reporting Views

| View Name | Fields Returned & Description |
| :--- | :--- |
| **`v_dashboard_overview`** | `total_active_patients`, `todays_appointments`, `todays_opd_visits`, `active_ipd_admissions`, `available_beds`, `todays_collections`, `active_stock_alerts` — single-row live executive KPI snapshot. |
| **`v_doctor_availability_today`** | `doctor_id`, `doctor_name`, `specialization`, `department_name`, `day_of_week`, `start_time`, `end_time`, `consultation_room`, `is_available_for_booking`, `is_currently_on_leave`, `todays_booked_count`. |
| **`v_daily_financial_report`** | `report_date`, `total_income`, `total_expense`, `net_cashflow`, `transaction_count` grouped by day. |
| **`v_monthly_financial_report`** | `report_month`, `total_income`, `total_expense`, `net_balance`, `transaction_count` grouped by month. |
| **`v_department_revenue_report`** | `department_id`, `department_code`, `department_name`, `total_opd_visits`, `total_ipd_admissions`, `total_income`, `total_expense`. |
| **`v_staff_attendance_summary`** | `department_name`, `employee_id`, `employee_code`, `employee_name`, `designation`, `employment_status`, `present_days`, `absent_days`, `leave_days`, `late_days`. |
| **`v_pharmacy_inventory_alerts`** | `inventory_item_id`, `sku`, `item_name`, `item_type`, `current_stock`, `reorder_level`, `batch_or_serial_no`, `expiry_date`, `batch_quantity`, `is_low_stock`, `is_near_expiry`, `is_expired`. |
