-- ============================================================================
-- Physiotherapy & Hospital ERP (Single Clinic) — PostgreSQL / Supabase Schema
-- 33 Relational Tables (Operational, Clinical, Physio Packages/Sessions, Billing, HR, Outbox)
-- Companion NoSQL (MongoDB) Setup: mongodb_audit_and_notes_setup.js
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Sequences & Helper Functions
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS uhid_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS emp_code_seq START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS appt_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS opd_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS ipd_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS physio_plan_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS invoice_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS payment_no_seq START WITH 100001 INCREMENT BY 1;

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION generate_uhid()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.uhid IS NULL OR NEW.uhid = '' THEN
        NEW.uhid := 'UHID-' || TO_CHAR(NOW(), 'YYYY') || '-' || LPAD(nextval('uhid_seq')::TEXT, 6, '0');
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 1. ORGANIZATION, MERGED ROLES & EMPLOYEES
-- ============================================================================

CREATE TABLE departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL UNIQUE,
    is_clinical BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL UNIQUE,
    permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_system_role BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE employees (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_code VARCHAR(30) NOT NULL UNIQUE DEFAULT ('EMP-' || LPAD(nextval('emp_code_seq')::TEXT, 5, '0')),
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    employee_type VARCHAR(30) NOT NULL
        CHECK (employee_type IN ('Doctor', 'Nurse', 'Watchman', 'Biller', 'Receptionist', 'HR', 'Accountant', 'Admin', 'Other')),
    designation VARCHAR(120) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    gender VARCHAR(20) CHECK (gender IN ('Male', 'Female', 'Other')),
    date_of_birth DATE,
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150),
    employment_type VARCHAR(30) NOT NULL DEFAULT 'Full-Time'
        CHECK (employment_type IN ('Full-Time', 'Part-Time', 'Contract', 'Visiting')),
    date_of_joining DATE NOT NULL,
    date_of_leaving DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'On-Leave', 'Suspended', 'Resigned', 'Terminated')),
    basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
    created_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (date_of_leaving IS NULL OR date_of_leaving >= date_of_joining)
);

CREATE TABLE user_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID UNIQUE,
    employee_id UUID NOT NULL UNIQUE REFERENCES employees(id) ON DELETE RESTRICT,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    extra_permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    revoked_permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    username VARCHAR(80) NOT NULL UNIQUE,
    email VARCHAR(150) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. STAFF SHIFTS, ATTENDANCE, LEAVE & PAYROLL
-- ============================================================================

CREATE TABLE shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    break_minutes INT NOT NULL DEFAULT 0 CHECK (break_minutes >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE shift_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    shift_id UUID NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    shift_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Scheduled'
        CHECK (status IN ('Scheduled', 'Completed', 'Swapped', 'Absent', 'Cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (employee_id, shift_date, shift_id)
);

CREATE TABLE employee_attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    attendance_date DATE NOT NULL,
    shift_id UUID REFERENCES shifts(id) ON DELETE SET NULL,
    check_in_time TIMESTAMPTZ,
    check_out_time TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'Present'
        CHECK (status IN ('Present', 'Absent', 'Half-Day', 'Late', 'On-Leave', 'Holiday')),
    UNIQUE (employee_id, attendance_date),
    CHECK (check_out_time IS NULL OR check_in_time IS NULL OR check_out_time >= check_in_time)
);

CREATE TABLE leave_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(80) NOT NULL UNIQUE,
    max_days_per_year INT NOT NULL DEFAULT 12 CHECK (max_days_per_year >= 0),
    is_paid BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE leave_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    leave_type_id UUID NOT NULL REFERENCES leave_types(id) ON DELETE RESTRICT,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    total_days NUMERIC(5, 1) NOT NULL CHECK (total_days > 0),
    status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Approved', 'Rejected', 'Cancelled')),
    approved_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (end_date >= start_date)
);

CREATE TABLE payroll_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payroll_month SMALLINT NOT NULL CHECK (payroll_month BETWEEN 1 AND 12),
    payroll_year SMALLINT NOT NULL CHECK (payroll_year >= 2020),
    status VARCHAR(20) NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Processed', 'Paid', 'Cancelled')),
    processed_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (payroll_month, payroll_year)
);

CREATE TABLE payroll_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payroll_run_id UUID NOT NULL REFERENCES payroll_runs(id) ON DELETE RESTRICT,
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
    allowances NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (allowances >= 0),
    overtime_pay NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (overtime_pay >= 0),
    deductions NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (deductions >= 0),
    tax_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tax_deduction >= 0),
    net_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (net_salary >= 0),
    payment_status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (payment_status IN ('Pending', 'Paid')),
    paid_at TIMESTAMPTZ,
    UNIQUE (payroll_run_id, employee_id)
);

-- ============================================================================
-- 3. DOCTORS, PATIENTS & APPOINTMENTS
-- ============================================================================

CREATE TABLE doctors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL UNIQUE REFERENCES employees(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    registration_number VARCHAR(80) NOT NULL UNIQUE,
    specialization VARCHAR(120) NOT NULL,
    qualification VARCHAR(200) NOT NULL,
    experience_years SMALLINT NOT NULL DEFAULT 0 CHECK (experience_years >= 0),
    consultation_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (consultation_fee >= 0),
    follow_up_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (follow_up_fee >= 0),
    avg_consultation_minutes SMALLINT NOT NULL DEFAULT 15 CHECK (avg_consultation_minutes > 0),
    is_available_for_booking BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE doctor_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    slot_duration_minutes SMALLINT NOT NULL DEFAULT 15 CHECK (slot_duration_minutes > 0),
    max_patients_per_slot SMALLINT NOT NULL DEFAULT 1 CHECK (max_patients_per_slot > 0),
    consultation_room VARCHAR(40),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (end_time > start_time)
);

CREATE TABLE doctor_leaves (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
    unavailable_from TIMESTAMPTZ NOT NULL,
    unavailable_to TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (unavailable_to > unavailable_from)
);

CREATE TABLE patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uhid VARCHAR(30) NOT NULL UNIQUE,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    date_of_birth DATE NOT NULL,
    gender VARCHAR(20) NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
    blood_group VARCHAR(10) CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown')),
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150),
    insurance_provider VARCHAR(120),
    insurance_policy_no VARCHAR(80),
    registered_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE appointments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('APT-' || LPAD(nextval('appt_no_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    appointment_date DATE NOT NULL,
    slot_start_time TIME NOT NULL,
    slot_end_time TIME,
    booking_channel VARCHAR(20) NOT NULL DEFAULT 'Walk-In'
        CHECK (booking_channel IN ('Online', 'Walk-In', 'Phone', 'Referral')),
    visit_type VARCHAR(20) NOT NULL DEFAULT 'New'
        CHECK (visit_type IN ('New', 'Follow-Up', 'Emergency')),
    token_number INT NOT NULL CHECK (token_number > 0),
    status VARCHAR(25) NOT NULL DEFAULT 'Scheduled'
        CHECK (status IN ('Scheduled', 'Checked-In', 'In-Consultation', 'Completed', 'Cancelled', 'No-Show', 'Rescheduled')),
    booked_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    cancelled_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (doctor_id, appointment_date, token_number)
);

-- ============================================================================
-- 4. OPD & IPD CORE RECORDS (Daily Care Logs & Notes Stored in MongoDB)
-- ============================================================================

CREATE TABLE opd_visits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    opd_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('OPD-' || LPAD(nextval('opd_no_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    appointment_id UUID UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    visit_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    visit_status VARCHAR(25) NOT NULL DEFAULT 'Waiting'
        CHECK (visit_status IN ('Waiting', 'Vitals-Recorded', 'In-Consultation', 'Completed', 'Referred-To-IPD', 'Cancelled')),
    follow_up_date DATE,
    registered_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE wards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL UNIQUE,
    department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
    ward_type VARCHAR(30) NOT NULL
        CHECK (ward_type IN ('General', 'Semi-Private', 'Private', 'ICU', 'NICU', 'Emergency', 'Maternity')),
    floor_number VARCHAR(20),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ward_id UUID NOT NULL REFERENCES wards(id) ON DELETE RESTRICT,
    room_number VARCHAR(30) NOT NULL,
    room_type VARCHAR(30) NOT NULL
        CHECK (room_type IN ('Single', 'Double', 'Shared', 'ICU-Bay', 'Suite')),
    daily_charge NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (daily_charge >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (ward_id, room_number)
);

CREATE TABLE beds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
    bed_number VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Available'
        CHECK (status IN ('Available', 'Occupied', 'Maintenance', 'Reserved', 'Cleaning')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (room_id, bed_number)
);

CREATE TABLE ipd_admissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ipd_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('IPD-' || LPAD(nextval('ipd_no_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    admitting_doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    source_opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE RESTRICT,
    current_bed_id UUID REFERENCES beds(id) ON DELETE RESTRICT,
    admission_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    admission_type VARCHAR(20) NOT NULL DEFAULT 'Planned'
        CHECK (admission_type IN ('Planned', 'Emergency', 'Transfer')),
    status VARCHAR(20) NOT NULL DEFAULT 'Admitted'
        CHECK (status IN ('Admitted', 'Discharged', 'Transferred', 'LAMA', 'Deceased')),
    expected_discharge_date DATE,
    actual_discharge_date TIMESTAMPTZ,
    mongo_discharge_doc_id VARCHAR(64),
    admitted_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (actual_discharge_date IS NULL OR actual_discharge_date >= admission_date)
);

CREATE TABLE bed_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ipd_admission_id UUID NOT NULL REFERENCES ipd_admissions(id) ON DELETE RESTRICT,
    bed_id UUID NOT NULL REFERENCES beds(id) ON DELETE RESTRICT,
    allocated_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    allocated_to TIMESTAMPTZ,
    daily_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
    allocated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    CHECK (allocated_to IS NULL OR allocated_to >= allocated_from)
);

CREATE TABLE patient_vitals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE RESTRICT,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE RESTRICT,
    temperature_c NUMERIC(4, 1),
    blood_pressure_systolic SMALLINT,
    blood_pressure_diastolic SMALLINT,
    pulse_bpm SMALLINT,
    respiratory_rate SMALLINT,
    spo2_percent NUMERIC(5, 2),
    weight_kg NUMERIC(6, 2),
    height_cm NUMERIC(5, 2),
    bmi NUMERIC(5, 2),
    blood_glucose_mgdl NUMERIC(6, 2),
    recorded_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (num_nonnulls(opd_visit_id, ipd_admission_id) = 1)
);

CREATE TABLE consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE RESTRICT,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE RESTRICT,
    consultation_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    diagnosis_code VARCHAR(30),
    diagnosis_summary TEXT NOT NULL,
    mongo_note_id VARCHAR(64),
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (num_nonnulls(opd_visit_id, ipd_admission_id) = 1)
);

-- ============================================================================
-- 5. BILLING HEADER & PHYSIOTHERAPY PACKAGES / SESSIONS
-- ============================================================================

CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('INV-' || LPAD(nextval('invoice_no_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE RESTRICT,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE RESTRICT,
    billing_type VARCHAR(30) NOT NULL
        CHECK (billing_type IN ('Physiotherapy-Package', 'Physiotherapy-Session', 'OPD', 'IPD', 'Combined')),
    invoice_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_date DATE,
    subtotal_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    refunded_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
    balance_amount NUMERIC(12, 2) GENERATED ALWAYS AS (total_amount - paid_amount + refunded_amount) STORED,
    status VARCHAR(25) NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Issued', 'Partially-Paid', 'Paid', 'Cancelled', 'Refunded')),
    pdf_storage_path TEXT,
    generated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE physio_treatment_plans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plan_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('PHY-' || LPAD(nextval('physio_plan_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    billing_id UUID REFERENCES invoices(id) ON DELETE RESTRICT,
    treatment_name VARCHAR(160) NOT NULL,
    total_sessions INT NOT NULL CHECK (total_sessions > 0),
    attended_sessions INT NOT NULL DEFAULT 0 CHECK (attended_sessions >= 0 AND attended_sessions <= total_sessions),
    remaining_sessions INT GENERATED ALWAYS AS (total_sessions - attended_sessions) STORED,
    package_fee NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (package_fee >= 0),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0 AND discount_amount <= package_fee),
    net_amount NUMERIC(12, 2) GENERATED ALWAYS AS (package_fee - discount_amount) STORED,
    payment_type VARCHAR(20) NOT NULL DEFAULT 'Full-Package'
        CHECK (payment_type IN ('Full-Package', 'Per-Session')),
    status VARCHAR(20) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Completed', 'Paused', 'Cancelled')),
    created_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE physio_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    treatment_id UUID NOT NULL REFERENCES physio_treatment_plans(id) ON DELETE RESTRICT,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    appointment_id UUID UNIQUE REFERENCES appointments(id) ON DELETE RESTRICT,
    billing_id UUID REFERENCES invoices(id) ON DELETE RESTRICT,
    session_number INT NOT NULL CHECK (session_number > 0),
    scheduled_date DATE NOT NULL,
    attended_at TIMESTAMPTZ,
    attendance_status VARCHAR(20) NOT NULL DEFAULT 'Scheduled'
        CHECK (attendance_status IN ('Scheduled', 'Attended', 'Missed', 'Rescheduled', 'Cancelled')),
    mongo_note_id VARCHAR(64),
    created_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (treatment_id, session_number)
);

CREATE TABLE invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    charge_category VARCHAR(30) NOT NULL
        CHECK (charge_category IN ('Physio-Package', 'Physio-Session', 'Consultation', 'Bed-Room', 'Other')),
    description VARCHAR(250) NOT NULL,
    quantity NUMERIC(10, 2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    line_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
    consultation_id UUID REFERENCES consultations(id) ON DELETE RESTRICT,
    physio_plan_id UUID REFERENCES physio_treatment_plans(id) ON DELETE RESTRICT,
    physio_session_id UUID REFERENCES physio_sessions(id) ON DELETE RESTRICT,
    bed_allocation_id UUID REFERENCES bed_allocations(id) ON DELETE RESTRICT
);

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('PAY-' || LPAD(nextval('payment_no_seq')::TEXT, 6, '0')),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    payment_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payment_method VARCHAR(30) NOT NULL
        CHECK (payment_method IN ('Cash', 'Card', 'UPI', 'Bank-Transfer', 'Insurance', 'Cheque')),
    transaction_reference VARCHAR(120),
    status VARCHAR(20) NOT NULL DEFAULT 'Completed'
        CHECK (status IN ('Completed', 'Pending', 'Failed', 'Reversed')),
    received_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    updated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_number VARCHAR(30) NOT NULL UNIQUE,
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    refund_amount NUMERIC(12, 2) NOT NULL CHECK (refund_amount > 0),
    refund_method VARCHAR(30) NOT NULL
        CHECK (refund_method IN ('Cash', 'Card', 'Bank-Transfer', 'UPI')),
    status VARCHAR(20) NOT NULL DEFAULT 'Requested'
        CHECK (status IN ('Requested', 'Approved', 'Processed', 'Rejected')),
    approved_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    processed_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    processed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. ACCOUNTS & FINANCE
-- ============================================================================

CREATE TABLE financial_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_code VARCHAR(30) NOT NULL UNIQUE,
    account_name VARCHAR(120) NOT NULL,
    account_type VARCHAR(20) NOT NULL
        CHECK (account_type IN ('Asset', 'Liability', 'Equity', 'Income', 'Expense')),
    parent_account_id UUID REFERENCES financial_accounts(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE financial_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_number VARCHAR(40) NOT NULL UNIQUE,
    transaction_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    transaction_type VARCHAR(20) NOT NULL
        CHECK (transaction_type IN ('Income', 'Expense', 'Transfer')),
    account_id UUID NOT NULL REFERENCES financial_accounts(id) ON DELETE RESTRICT,
    department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
    amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
    payment_mode VARCHAR(30) NOT NULL
        CHECK (payment_mode IN ('Cash', 'Bank', 'Card', 'UPI', 'Cheque', 'Internal')),
    category VARCHAR(60) NOT NULL,
    invoice_id UUID REFERENCES invoices(id) ON DELETE RESTRICT,
    payment_id UUID REFERENCES payments(id) ON DELETE RESTRICT,
    refund_id UUID REFERENCES refunds(id) ON DELETE RESTRICT,
    payroll_run_id UUID REFERENCES payroll_runs(id) ON DELETE RESTRICT,
    recorded_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. TRANSACTIONAL AUDIT OUTBOX (Synced to MongoDB audit_events & Auto-Purged)
-- ============================================================================

CREATE TABLE audit_outbox (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id UUID REFERENCES user_accounts(id) ON DELETE SET NULL,
    actor_role VARCHAR(40) NOT NULL,
    actor_name VARCHAR(120),
    entity_type VARCHAR(80) NOT NULL,
    entity_id UUID,
    patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,
    treatment_id UUID REFERENCES physio_treatment_plans(id) ON DELETE SET NULL,
    billing_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
    action VARCHAR(40) NOT NULL,
    changed_fields TEXT[] NOT NULL DEFAULT '{}',
    old_values JSONB,
    new_values JSONB,
    request_id VARCHAR(80),
    additional_metadata JSONB,
    status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Processed', 'Failed')),
    retry_count INT NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);

-- ============================================================================
-- 8. TRIGGERS (UHID, Updated-At & Physio Attended-Session Sync)
-- ============================================================================

CREATE OR REPLACE FUNCTION sync_physio_attended_sessions()
RETURNS TRIGGER AS $$
DECLARE
    v_plan_id UUID;
    v_attended_count INT;
BEGIN
    v_plan_id := COALESCE(NEW.treatment_id, OLD.treatment_id);

    SELECT COUNT(*) INTO v_attended_count
    FROM physio_sessions
    WHERE treatment_id = v_plan_id AND attendance_status = 'Attended';

    UPDATE physio_treatment_plans
    SET attended_sessions = v_attended_count,
        status = CASE
            WHEN v_attended_count >= total_sessions AND status = 'Active' THEN 'Completed'
            ELSE status
        END,
        updated_at = NOW()
    WHERE id = v_plan_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION sync_invoice_totals()
RETURNS TRIGGER AS $$
DECLARE
    v_invoice_id UUID;
    v_paid NUMERIC(12, 2);
    v_refunded NUMERIC(12, 2);
BEGIN
    v_invoice_id := COALESCE(NEW.invoice_id, OLD.invoice_id);

    SELECT COALESCE(SUM(amount), 0) INTO v_paid
    FROM payments
    WHERE invoice_id = v_invoice_id AND status = 'Completed';

    SELECT COALESCE(SUM(refund_amount), 0) INTO v_refunded
    FROM refunds
    WHERE invoice_id = v_invoice_id AND status = 'Processed';

    UPDATE invoices
    SET paid_amount = v_paid,
        refunded_amount = v_refunded,
        status = CASE
            WHEN status = 'Cancelled' THEN 'Cancelled'
            WHEN v_refunded > 0 AND v_refunded >= v_paid THEN 'Refunded'
            WHEN total_amount > 0 AND (v_paid - v_refunded) >= total_amount THEN 'Paid'
            WHEN (v_paid - v_refunded) > 0 THEN 'Partially-Paid'
            WHEN status = 'Draft' THEN 'Draft'
            ELSE 'Issued'
        END,
        updated_at = NOW()
    WHERE id = v_invoice_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_patients_uhid
    BEFORE INSERT ON patients
    FOR EACH ROW EXECUTE FUNCTION generate_uhid();

CREATE TRIGGER trg_physio_sessions_sync
    AFTER INSERT OR UPDATE OF attendance_status OR DELETE ON physio_sessions
    FOR EACH ROW EXECUTE FUNCTION sync_physio_attended_sessions();

CREATE TRIGGER trg_payments_sync_invoice
    AFTER INSERT OR UPDATE OF amount, status OR DELETE ON payments
    FOR EACH ROW EXECUTE FUNCTION sync_invoice_totals();

CREATE TRIGGER trg_refunds_sync_invoice
    AFTER INSERT OR UPDATE OF refund_amount, status OR DELETE ON refunds
    FOR EACH ROW EXECUTE FUNCTION sync_invoice_totals();

CREATE TRIGGER trg_departments_updated_at BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_roles_updated_at BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_employees_updated_at BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_user_accounts_updated_at BEFORE UPDATE ON user_accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_doctors_updated_at BEFORE UPDATE ON doctors FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_patients_updated_at BEFORE UPDATE ON patients FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_opd_visits_updated_at BEFORE UPDATE ON opd_visits FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_consultations_updated_at BEFORE UPDATE ON consultations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_ipd_admissions_updated_at BEFORE UPDATE ON ipd_admissions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_physio_plans_updated_at BEFORE UPDATE ON physio_treatment_plans FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_physio_sessions_updated_at BEFORE UPDATE ON physio_sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- 9. INDEXES & CONCURRENCY GUARDS
-- ============================================================================

CREATE UNIQUE INDEX uq_active_bed_allocation ON bed_allocations(bed_id) WHERE allocated_to IS NULL;

CREATE INDEX idx_patients_phone ON patients(phone);
CREATE INDEX idx_patients_phone_dob ON patients(phone, date_of_birth);
CREATE INDEX idx_patients_name ON patients(last_name, first_name);
CREATE INDEX idx_appointments_doctor_date ON appointments(doctor_id, appointment_date);
CREATE INDEX idx_appointments_patient ON appointments(patient_id);
CREATE INDEX idx_opd_visits_patient_date ON opd_visits(patient_id, visit_date DESC);
CREATE INDEX idx_vitals_patient_time ON patient_vitals(patient_id, recorded_at DESC);
CREATE INDEX idx_consultations_patient ON consultations(patient_id);
CREATE INDEX idx_physio_plans_patient ON physio_treatment_plans(patient_id, status);
CREATE INDEX idx_physio_sessions_treatment ON physio_sessions(treatment_id, session_number);
CREATE INDEX idx_physio_sessions_doctor_date ON physio_sessions(doctor_id, scheduled_date);
CREATE INDEX idx_ipd_admissions_status ON ipd_admissions(status);
CREATE INDEX idx_ipd_admissions_patient ON ipd_admissions(patient_id);
CREATE INDEX idx_bed_allocations_admission ON bed_allocations(ipd_admission_id);
CREATE INDEX idx_beds_status ON beds(status);
CREATE INDEX idx_invoices_patient_status ON invoices(patient_id, status);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);
CREATE INDEX idx_financial_tx_date ON financial_transactions(transaction_date DESC);
CREATE INDEX idx_financial_tx_account ON financial_transactions(account_id);
CREATE INDEX idx_attendance_date ON employee_attendance(attendance_date);
CREATE INDEX idx_audit_outbox_pending ON audit_outbox(next_retry_at) WHERE status IN ('Pending', 'Failed');

-- ============================================================================
-- 10. REPORTING VIEWS
-- ============================================================================

CREATE OR REPLACE VIEW v_dashboard_overview AS
SELECT
    (SELECT COUNT(*) FROM patients WHERE is_active = TRUE) AS total_active_patients,
    (SELECT COUNT(*) FROM appointments WHERE appointment_date = CURRENT_DATE AND status <> 'Cancelled') AS todays_appointments,
    (SELECT COUNT(*) FROM physio_sessions WHERE scheduled_date = CURRENT_DATE AND attendance_status <> 'Cancelled') AS todays_physio_sessions,
    (SELECT COUNT(*) FROM opd_visits WHERE visit_date::DATE = CURRENT_DATE) AS todays_opd_visits,
    (SELECT COUNT(*) FROM ipd_admissions WHERE status = 'Admitted') AS active_ipd_admissions,
    (SELECT COUNT(*) FROM beds WHERE status = 'Available' AND is_active = TRUE) AS available_beds,
    (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE payment_date::DATE = CURRENT_DATE AND status = 'Completed') AS todays_collections;

CREATE OR REPLACE VIEW v_physio_plan_progress AS
SELECT
    p.id AS treatment_id,
    p.plan_number,
    pat.uhid,
    pat.first_name || ' ' || pat.last_name AS patient_name,
    emp.first_name || ' ' || emp.last_name AS doctor_name,
    p.treatment_name,
    p.payment_type,
    p.total_sessions,
    p.attended_sessions,
    p.remaining_sessions,
    p.package_fee,
    p.discount_amount,
    p.net_amount,
    inv.invoice_number,
    inv.paid_amount,
    inv.balance_amount,
    p.status
FROM physio_treatment_plans p
JOIN patients pat ON pat.id = p.patient_id
JOIN doctors d ON d.id = p.doctor_id
JOIN employees emp ON emp.id = d.employee_id
LEFT JOIN invoices inv ON inv.id = p.billing_id;

CREATE OR REPLACE VIEW v_doctor_availability_today AS
SELECT
    d.id AS doctor_id,
    e.first_name || ' ' || e.last_name AS doctor_name,
    d.specialization,
    dep.name AS department_name,
    ds.day_of_week,
    ds.start_time,
    ds.end_time,
    ds.consultation_room,
    d.is_available_for_booking,
    EXISTS (
        SELECT 1 FROM doctor_leaves dl
        WHERE dl.doctor_id = d.id AND NOW() BETWEEN dl.unavailable_from AND dl.unavailable_to
    ) AS is_currently_on_leave,
    (
        SELECT COUNT(*) FROM appointments a
        WHERE a.doctor_id = d.id AND a.appointment_date = CURRENT_DATE AND a.status NOT IN ('Cancelled', 'No-Show')
    ) AS todays_booked_count
FROM doctors d
JOIN employees e ON e.id = d.employee_id
JOIN departments dep ON dep.id = d.department_id
LEFT JOIN doctor_schedules ds ON ds.doctor_id = d.id AND ds.day_of_week = EXTRACT(DOW FROM CURRENT_DATE)::SMALLINT AND ds.is_active = TRUE
WHERE e.status = 'Active';

CREATE OR REPLACE VIEW v_daily_financial_report AS
SELECT
    transaction_date::DATE AS report_date,
    SUM(CASE WHEN transaction_type = 'Income' THEN amount ELSE 0 END) AS total_income,
    SUM(CASE WHEN transaction_type = 'Expense' THEN amount ELSE 0 END) AS total_expense,
    SUM(CASE WHEN transaction_type = 'Income' THEN amount WHEN transaction_type = 'Expense' THEN -amount ELSE 0 END) AS net_cashflow,
    COUNT(*) AS transaction_count
FROM financial_transactions
GROUP BY transaction_date::DATE
ORDER BY report_date DESC;

CREATE OR REPLACE VIEW v_monthly_financial_report AS
SELECT
    DATE_TRUNC('month', transaction_date)::DATE AS report_month,
    SUM(CASE WHEN transaction_type = 'Income' THEN amount ELSE 0 END) AS total_income,
    SUM(CASE WHEN transaction_type = 'Expense' THEN amount ELSE 0 END) AS total_expense,
    SUM(CASE WHEN transaction_type = 'Income' THEN amount WHEN transaction_type = 'Expense' THEN -amount ELSE 0 END) AS net_balance,
    COUNT(*) AS transaction_count
FROM financial_transactions
GROUP BY DATE_TRUNC('month', transaction_date)::DATE
ORDER BY report_month DESC;

CREATE OR REPLACE VIEW v_department_revenue_report AS
SELECT
    dep.id AS department_id,
    dep.code AS department_code,
    dep.name AS department_name,
    COUNT(DISTINCT ov.id) AS total_opd_visits,
    COUNT(DISTINCT ia.id) AS total_ipd_admissions,
    COALESCE(SUM(CASE WHEN ft.transaction_type = 'Income' THEN ft.amount ELSE 0 END), 0) AS total_income,
    COALESCE(SUM(CASE WHEN ft.transaction_type = 'Expense' THEN ft.amount ELSE 0 END), 0) AS total_expense
FROM departments dep
LEFT JOIN opd_visits ov ON ov.department_id = dep.id
LEFT JOIN ipd_admissions ia ON ia.department_id = dep.id
LEFT JOIN financial_transactions ft ON ft.department_id = dep.id
GROUP BY dep.id, dep.code, dep.name;

CREATE OR REPLACE VIEW v_staff_attendance_summary AS
SELECT
    dep.name AS department_name,
    e.id AS employee_id,
    e.employee_code,
    e.first_name || ' ' || e.last_name AS employee_name,
    e.employee_type,
    e.designation,
    e.status AS employment_status,
    COUNT(ea.id) FILTER (WHERE ea.status = 'Present') AS present_days,
    COUNT(ea.id) FILTER (WHERE ea.status = 'Absent') AS absent_days,
    COUNT(ea.id) FILTER (WHERE ea.status = 'On-Leave') AS leave_days,
    COUNT(ea.id) FILTER (WHERE ea.status = 'Late') AS late_days
FROM employees e
JOIN departments dep ON dep.id = e.department_id
LEFT JOIN employee_attendance ea ON ea.employee_id = e.id
GROUP BY dep.name, e.id, e.employee_code, e.first_name, e.last_name, e.employee_type, e.designation, e.status;

-- ============================================================================
-- 11. ROW-LEVEL SECURITY (Locks Down Unauthenticated PostgREST Access)
-- ============================================================================

CREATE OR REPLACE FUNCTION is_active_erp_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM user_accounts ua
        WHERE ua.auth_user_id = auth.uid()
          AND ua.is_active = TRUE
    );
$$;

CREATE OR REPLACE FUNCTION current_erp_role_code()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT r.code
    FROM user_accounts ua
    JOIN roles r ON r.id = ua.role_id
    WHERE ua.auth_user_id = auth.uid()
      AND ua.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION has_any_erp_role(allowed_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM user_accounts ua
        JOIN roles r ON r.id = ua.role_id
        WHERE ua.auth_user_id = auth.uid()
          AND ua.is_active = TRUE
          AND r.code = ANY(allowed_roles)
    );
$$;

DO $$
DECLARE
    tbl TEXT;
    all_tables TEXT[] := ARRAY[
        'departments','roles','employees','user_accounts','audit_outbox',
        'shifts','shift_schedules','employee_attendance','leave_types','leave_requests',
        'payroll_runs','payroll_items','doctors','doctor_schedules','doctor_leaves',
        'patients','appointments','physio_treatment_plans','physio_sessions',
        'opd_visits','patient_vitals','consultations','wards','rooms','beds',
        'ipd_admissions','bed_allocations','invoices','invoice_items','payments',
        'refunds','financial_accounts','financial_transactions'
    ];
    -- Role-scoped table groups: (table_name, read_roles, write_roles)
    role_matrix TEXT[][] := ARRAY[
        ARRAY['employees',              'SUPER_ADMIN,HOSPITAL_ADMIN,HR',                                         'SUPER_ADMIN,HOSPITAL_ADMIN,HR'],
        ARRAY['shift_schedules',        'SUPER_ADMIN,HOSPITAL_ADMIN,HR,DOCTOR,NURSE,RECEPTIONIST,BILLING_STAFF,WATCHMAN,ACCOUNTANT', 'SUPER_ADMIN,HOSPITAL_ADMIN,HR'],
        ARRAY['employee_attendance',    'SUPER_ADMIN,HOSPITAL_ADMIN,HR',                                         'SUPER_ADMIN,HOSPITAL_ADMIN,HR'],
        ARRAY['leave_requests',         'SUPER_ADMIN,HOSPITAL_ADMIN,HR',                                         'SUPER_ADMIN,HOSPITAL_ADMIN,HR'],
        ARRAY['payroll_runs',           'SUPER_ADMIN,HOSPITAL_ADMIN,HR,ACCOUNTANT',                              'SUPER_ADMIN,HOSPITAL_ADMIN,HR'],
        ARRAY['payroll_items',          'SUPER_ADMIN,HOSPITAL_ADMIN,HR,ACCOUNTANT',                              'SUPER_ADMIN,HOSPITAL_ADMIN,HR'],
        ARRAY['patients',               'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF',    'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR'],
        ARRAY['appointments',           'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF,WATCHMAN', 'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR'],
        ARRAY['opd_visits',             'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF',    'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR'],
        ARRAY['physio_treatment_plans', 'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF',    'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR'],
        ARRAY['physio_sessions',        'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF',    'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR,RECEPTIONIST'],
        ARRAY['patient_vitals',         'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR,NURSE',                               'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR,NURSE'],
        ARRAY['consultations',          'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR,NURSE,BILLING_STAFF',                 'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR'],
        ARRAY['ipd_admissions',         'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF',    'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR,NURSE'],
        ARRAY['bed_allocations',        'SUPER_ADMIN,HOSPITAL_ADMIN,RECEPTIONIST,DOCTOR,NURSE,BILLING_STAFF',    'SUPER_ADMIN,HOSPITAL_ADMIN,DOCTOR,NURSE'],
        ARRAY['invoices',               'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF,ACCOUNTANT,RECEPTIONIST,DOCTOR', 'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF'],
        ARRAY['invoice_items',          'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF,ACCOUNTANT,RECEPTIONIST,DOCTOR', 'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF'],
        ARRAY['payments',               'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF,ACCOUNTANT,RECEPTIONIST',      'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF'],
        ARRAY['refunds',                'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF,ACCOUNTANT',                   'SUPER_ADMIN,HOSPITAL_ADMIN,BILLING_STAFF'],
        ARRAY['financial_accounts',     'SUPER_ADMIN,HOSPITAL_ADMIN,ACCOUNTANT',                                 'SUPER_ADMIN,HOSPITAL_ADMIN,ACCOUNTANT'],
        ARRAY['financial_transactions', 'SUPER_ADMIN,HOSPITAL_ADMIN,ACCOUNTANT',                                 'SUPER_ADMIN,HOSPITAL_ADMIN,ACCOUNTANT']
    ];
    row_cfg TEXT[];
    ref_tables TEXT[] := ARRAY['departments','roles','shifts','leave_types','doctors','doctor_schedules','doctor_leaves','wards','rooms','beds'];
BEGIN
    FOREACH tbl IN ARRAY all_tables LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS p_authenticated_erp_access ON %I;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS p_role_select ON %I;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS p_role_insert ON %I;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS p_role_update ON %I;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS p_role_delete ON %I;', tbl);
    END LOOP;

    -- Reference / Directory tables: any active ERP user can read; admins manage
    FOREACH tbl IN ARRAY ref_tables LOOP
        EXECUTE format('CREATE POLICY p_role_select ON %I FOR SELECT TO authenticated USING (is_active_erp_user());', tbl);
        EXECUTE format('CREATE POLICY p_role_insert ON %I FOR INSERT TO authenticated WITH CHECK (has_any_erp_role(ARRAY[''SUPER_ADMIN'',''HOSPITAL_ADMIN'']));', tbl);
        EXECUTE format('CREATE POLICY p_role_update ON %I FOR UPDATE TO authenticated USING (has_any_erp_role(ARRAY[''SUPER_ADMIN'',''HOSPITAL_ADMIN''])) WITH CHECK (has_any_erp_role(ARRAY[''SUPER_ADMIN'',''HOSPITAL_ADMIN'']));', tbl);
        EXECUTE format('CREATE POLICY p_role_delete ON %I FOR DELETE TO authenticated USING (has_any_erp_role(ARRAY[''SUPER_ADMIN'']));', tbl);
    END LOOP;

    -- user_accounts: self-read + Admin/HR management
    CREATE POLICY p_role_select ON user_accounts FOR SELECT TO authenticated
        USING (auth_user_id = auth.uid() OR has_any_erp_role(ARRAY['SUPER_ADMIN','HOSPITAL_ADMIN','HR']));
    CREATE POLICY p_role_insert ON user_accounts FOR INSERT TO authenticated
        WITH CHECK (has_any_erp_role(ARRAY['SUPER_ADMIN','HOSPITAL_ADMIN','HR']));
    CREATE POLICY p_role_update ON user_accounts FOR UPDATE TO authenticated
        USING (has_any_erp_role(ARRAY['SUPER_ADMIN','HOSPITAL_ADMIN','HR']))
        WITH CHECK (has_any_erp_role(ARRAY['SUPER_ADMIN','HOSPITAL_ADMIN','HR']));

    -- audit_outbox: active users can queue inserts; admins read/manage
    CREATE POLICY p_role_select ON audit_outbox FOR SELECT TO authenticated
        USING (has_any_erp_role(ARRAY['SUPER_ADMIN','HOSPITAL_ADMIN']));
    CREATE POLICY p_role_insert ON audit_outbox FOR INSERT TO authenticated
        WITH CHECK (is_active_erp_user());

    -- Operational & clinical tables from role_matrix
    FOREACH row_cfg SLICE 1 IN ARRAY role_matrix LOOP
        EXECUTE format(
            'CREATE POLICY p_role_select ON %I FOR SELECT TO authenticated USING (has_any_erp_role(string_to_array(%L, '','')));',
            row_cfg[1], row_cfg[2]
        );
        EXECUTE format(
            'CREATE POLICY p_role_insert ON %I FOR INSERT TO authenticated WITH CHECK (has_any_erp_role(string_to_array(%L, '','')));',
            row_cfg[1], row_cfg[3]
        );
        EXECUTE format(
            'CREATE POLICY p_role_update ON %I FOR UPDATE TO authenticated USING (has_any_erp_role(string_to_array(%L, '',''))) WITH CHECK (has_any_erp_role(string_to_array(%L, '','')));',
            row_cfg[1], row_cfg[3], row_cfg[3]
        );
        EXECUTE format(
            'CREATE POLICY p_role_delete ON %I FOR DELETE TO authenticated USING (has_any_erp_role(ARRAY[''SUPER_ADMIN'']));',
            row_cfg[1]
        );
    END LOOP;
END $$;

-- ============================================================================
-- 12. BASELINE SEED DATA (Merged Roles, Departments, Shifts, Leave Types, Accounts)
-- ============================================================================

INSERT INTO roles (code, name, permissions, is_system_role) VALUES
    ('SUPER_ADMIN',    'Super Admin',    '{"all": ["*"]}'::jsonb, TRUE),
    ('HOSPITAL_ADMIN', 'Hospital Admin', '{"patients":["view"],"doctors":["view","manage"],"appointments":["view"],"physio":["view"],"opd":["view"],"ipd":["view"],"billing":["view"],"hr":["view"],"finance":["view"],"reports":["operational","financial"]}'::jsonb, TRUE),
    ('RECEPTIONIST',   'Receptionist',   '{"patients":["view","create","edit"],"doctors":["view"],"appointments":["view","create","edit"],"physio":["view"],"opd":["view","create"],"ipd":["view"],"billing":["view"]}'::jsonb, TRUE),
    ('DOCTOR',         'Doctor',         '{"patients":["view","edit"],"doctors":["view"],"appointments":["view"],"physio":["view","create","edit","session"],"opd":["view","vitals","consult"],"ipd":["view","admit","discharge"]}'::jsonb, TRUE),
    ('NURSE',          'Nurse',          '{"patients":["view"],"appointments":["view"],"physio":["view"],"opd":["view","vitals"],"ipd":["view","vitals","care_log"]}'::jsonb, TRUE),
    ('BILLING_STAFF',  'Billing Staff',  '{"patients":["view"],"appointments":["view"],"physio":["view"],"opd":["view"],"ipd":["view"],"billing":["view","create","discount","refund"]}'::jsonb, TRUE),
    ('WATCHMAN',       'Watchman',       '{"appointments":["view"],"attendance":["self"]}'::jsonb, TRUE),
    ('HR',             'HR',             '{"hr":["view","manage","payroll"],"doctors":["view"],"reports":["operational"]}'::jsonb, TRUE),
    ('ACCOUNTANT',     'Accountant',     '{"billing":["view"],"hr":["view"],"finance":["view","manage"],"reports":["financial"]}'::jsonb, TRUE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO departments (code, name, is_clinical) VALUES
    ('PHYSIO', 'Physiotherapy & Rehab', TRUE),
    ('ORTHO',  'Orthopedics',           TRUE),
    ('GEN',    'General Medicine',      TRUE),
    ('NURS',   'Nursing',               TRUE),
    ('ADMIN',  'Administration',        FALSE),
    ('BILL',   'Billing',               FALSE),
    ('HR',     'Human Resources',       FALSE),
    ('FIN',    'Accounts & Finance',    FALSE),
    ('SEC',    'Security & Facility',   FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO shifts (code, name, start_time, end_time, break_minutes) VALUES
    ('MORN',  'Morning Shift', '07:00', '15:00', 30),
    ('EVE',   'Evening Shift', '15:00', '23:00', 30),
    ('NIGHT', 'Night Shift',   '23:00', '07:00', 30),
    ('GEN',   'General Day',   '09:00', '17:30', 45)
ON CONFLICT (code) DO NOTHING;

INSERT INTO leave_types (code, name, max_days_per_year, is_paid) VALUES
    ('CL',  'Casual Leave',      12, TRUE),
    ('SL',  'Sick Leave',        10, TRUE),
    ('EL',  'Earned Leave',      15, TRUE),
    ('LWP', 'Leave Without Pay', 30, FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO financial_accounts (account_code, account_name, account_type) VALUES
    ('1000', 'Cash in Hand',                    'Asset'),
    ('1010', 'Clinic Bank Account',             'Asset'),
    ('1200', 'Patient Accounts Receivable',     'Asset'),
    ('4000', 'OPD Consultation Revenue',        'Income'),
    ('4010', 'IPD & Bed Revenue',               'Income'),
    ('4040', 'Physiotherapy Package Revenue',   'Income'),
    ('4045', 'Physiotherapy Session Revenue',   'Income'),
    ('5000', 'Staff Salaries & Payroll',        'Expense'),
    ('5020', 'Clinic Rent, Utilities & Maint.', 'Expense'),
    ('5030', 'Patient Refunds',                 'Expense')
ON CONFLICT (account_code) DO NOTHING;
