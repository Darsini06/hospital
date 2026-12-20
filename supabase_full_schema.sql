-- ============================================================================
-- Hospital Management ERP System - Complete PostgreSQL / Supabase Schema
-- Target Schema: public (for Supabase Database Schema Visualizer & API)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Helper Function & Sequences
-- ----------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS uhid_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS emp_code_seq START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS appt_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS opd_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS ipd_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS invoice_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS payment_no_seq START WITH 100001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS po_no_seq START WITH 100001 INCREMENT BY 1;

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
-- MODULE 0 & 2: DEPARTMENTS, USER ROLES & PERMISSIONS (RBAC)
-- ============================================================================

CREATE TABLE departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL UNIQUE,
    description TEXT,
    is_clinical BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    is_system_role BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module VARCHAR(60) NOT NULL,
    action VARCHAR(40) NOT NULL,
    code VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    UNIQUE (module, action)
);

CREATE TABLE role_permissions (
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

-- ============================================================================
-- MODULE 7: STAFF & EMPLOYEE MANAGEMENT
-- ============================================================================

CREATE TABLE employees (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_code VARCHAR(30) NOT NULL UNIQUE DEFAULT ('EMP-' || LPAD(nextval('emp_code_seq')::TEXT, 5, '0')),
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    designation VARCHAR(120) NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    gender VARCHAR(20) CHECK (gender IN ('Male', 'Female', 'Other')),
    date_of_birth DATE,
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150) UNIQUE,
    address TEXT,
    emergency_contact_name VARCHAR(120),
    emergency_contact_phone VARCHAR(30),
    employment_type VARCHAR(30) NOT NULL DEFAULT 'Full-Time'
        CHECK (employment_type IN ('Full-Time', 'Part-Time', 'Contract', 'Visiting')),
    date_of_joining DATE NOT NULL,
    date_of_leaving DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'On-Leave', 'Suspended', 'Resigned', 'Terminated')),
    basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (basic_salary >= 0),
    bank_account_no VARCHAR(50),
    bank_name VARCHAR(100),
    tax_identifier VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auth_user_id UUID UNIQUE,
    employee_id UUID NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,
    username VARCHAR(80) NOT NULL UNIQUE,
    email VARCHAR(150) NOT NULL UNIQUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_roles (
    user_id UUID NOT NULL REFERENCES user_accounts(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    assigned_by UUID REFERENCES user_accounts(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES user_accounts(id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,
    entity_table VARCHAR(80) NOT NULL,
    entity_id UUID,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    shift_id UUID NOT NULL REFERENCES shifts(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    shift_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'Scheduled'
        CHECK (status IN ('Scheduled', 'Completed', 'Swapped', 'Absent', 'Cancelled')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (employee_id, shift_date, shift_id)
);

CREATE TABLE employee_attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL,
    shift_id UUID REFERENCES shifts(id) ON DELETE SET NULL,
    check_in_time TIMESTAMPTZ,
    check_out_time TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'Present'
        CHECK (status IN ('Present', 'Absent', 'Half-Day', 'Late', 'On-Leave', 'Holiday')),
    remarks TEXT,
    UNIQUE (employee_id, attendance_date)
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
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    leave_type_id UUID NOT NULL REFERENCES leave_types(id) ON DELETE RESTRICT,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    total_days NUMERIC(5, 1) NOT NULL CHECK (total_days > 0),
    reason TEXT,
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
    payroll_run_id UUID NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
    employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    basic_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
    allowances NUMERIC(12, 2) NOT NULL DEFAULT 0,
    overtime_pay NUMERIC(12, 2) NOT NULL DEFAULT 0,
    deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
    tax_deduction NUMERIC(12, 2) NOT NULL DEFAULT 0,
    net_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'Pending'
        CHECK (payment_status IN ('Pending', 'Paid')),
    paid_at TIMESTAMPTZ,
    UNIQUE (payroll_run_id, employee_id)
);

-- ============================================================================
-- MODULE 2: DOCTOR MANAGEMENT
-- ============================================================================

CREATE TABLE doctors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    employee_id UUID NOT NULL UNIQUE REFERENCES employees(id) ON DELETE CASCADE,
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
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (unavailable_to > unavailable_from)
);

-- ============================================================================
-- MODULE 1: PATIENT MANAGEMENT
-- ============================================================================

CREATE TABLE patients (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uhid VARCHAR(30) NOT NULL UNIQUE,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80) NOT NULL,
    date_of_birth DATE NOT NULL,
    gender VARCHAR(20) NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
    blood_group VARCHAR(10) CHECK (blood_group IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown')),
    marital_status VARCHAR(20) CHECK (marital_status IN ('Single', 'Married', 'Divorced', 'Widowed', 'Other')),
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150),
    address TEXT,
    city VARCHAR(80),
    state VARCHAR(80),
    postal_code VARCHAR(20),
    country VARCHAR(80) DEFAULT 'India',
    national_id_type VARCHAR(40),
    national_id_number VARCHAR(80),
    emergency_contact_name VARCHAR(120),
    emergency_contact_relation VARCHAR(50),
    emergency_contact_phone VARCHAR(30),
    insurance_provider VARCHAR(120),
    insurance_policy_no VARCHAR(80),
    registered_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE patient_medical_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    record_type VARCHAR(40) NOT NULL
        CHECK (record_type IN ('Allergy', 'Chronic-Condition', 'Past-Surgery', 'Family-History', 'Immunization', 'Current-Medication')),
    title VARCHAR(200) NOT NULL,
    details TEXT,
    severity VARCHAR(20) CHECK (severity IN ('Mild', 'Moderate', 'Severe')),
    diagnosed_date DATE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    recorded_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- MODULE 3: APPOINTMENT MANAGEMENT
-- ============================================================================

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
    cancellation_reason TEXT,
    cancelled_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    booked_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (doctor_id, appointment_date, token_number)
);

-- ============================================================================
-- MODULE 4: OPD MANAGEMENT (PART 1 - VISITS)
-- ============================================================================

CREATE TABLE opd_visits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    opd_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('OPD-' || LPAD(nextval('opd_no_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    appointment_id UUID UNIQUE REFERENCES appointments(id) ON DELETE SET NULL,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    department_id UUID NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
    visit_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    chief_complaint TEXT,
    visit_status VARCHAR(25) NOT NULL DEFAULT 'Waiting'
        CHECK (visit_status IN ('Waiting', 'Vitals-Recorded', 'In-Consultation', 'Completed', 'Referred-To-IPD', 'Cancelled')),
    follow_up_date DATE,
    registered_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- MODULE 5: IPD MANAGEMENT (WARDS, ROOMS, BEDS, ADMISSIONS, NOTES, TREATMENTS)
-- ============================================================================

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
    source_opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE SET NULL,
    current_bed_id UUID REFERENCES beds(id) ON DELETE SET NULL,
    admission_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    admission_type VARCHAR(20) NOT NULL DEFAULT 'Planned'
        CHECK (admission_type IN ('Planned', 'Emergency', 'Transfer')),
    admission_reason TEXT NOT NULL,
    provisional_diagnosis TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'Admitted'
        CHECK (status IN ('Admitted', 'Discharged', 'Transferred', 'LAMA', 'Deceased')),
    expected_discharge_date DATE,
    actual_discharge_date TIMESTAMPTZ,
    admitted_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE bed_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ipd_admission_id UUID NOT NULL REFERENCES ipd_admissions(id) ON DELETE CASCADE,
    bed_id UUID NOT NULL REFERENCES beds(id) ON DELETE RESTRICT,
    allocated_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    allocated_to TIMESTAMPTZ,
    daily_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (daily_rate >= 0),
    allocated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT
);

CREATE TABLE nursing_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ipd_admission_id UUID NOT NULL REFERENCES ipd_admissions(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    nurse_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    shift_id UUID REFERENCES shifts(id) ON DELETE SET NULL,
    note_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    observations TEXT NOT NULL,
    intake_ml NUMERIC(8, 2) CHECK (intake_ml >= 0),
    output_ml NUMERIC(8, 2) CHECK (output_ml >= 0),
    pain_score SMALLINT CHECK (pain_score BETWEEN 0 AND 10)
);

CREATE TABLE ipd_treatments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ipd_admission_id UUID NOT NULL REFERENCES ipd_admissions(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    administered_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    treatment_name VARCHAR(200) NOT NULL,
    treatment_type VARCHAR(30) NOT NULL
        CHECK (treatment_type IN ('Procedure', 'Medication', 'Therapy', 'Observation', 'Surgery')),
    scheduled_at TIMESTAMPTZ,
    administered_at TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'Ordered'
        CHECK (status IN ('Ordered', 'In-Progress', 'Completed', 'Skipped', 'Cancelled')),
    charge_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (charge_amount >= 0),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE discharge_summaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ipd_admission_id UUID NOT NULL UNIQUE REFERENCES ipd_admissions(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    discharging_doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    discharge_type VARCHAR(20) NOT NULL DEFAULT 'Normal'
        CHECK (discharge_type IN ('Normal', 'Referred', 'LAMA', 'Expired')),
    final_diagnosis TEXT NOT NULL,
    treatment_given TEXT NOT NULL,
    condition_at_discharge TEXT,
    discharge_medications TEXT,
    follow_up_instructions TEXT,
    follow_up_date DATE,
    discharged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- MODULE 4 (PART 2): VITALS & CONSULTATIONS (SHARED BY OPD & IPD)
-- ============================================================================

CREATE TABLE patient_vitals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE CASCADE,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE CASCADE,
    recorded_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
    notes TEXT,
    CHECK (opd_visit_id IS NOT NULL OR ipd_admission_id IS NOT NULL)
);

CREATE TABLE consultations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE CASCADE,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE CASCADE,
    consultation_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    symptoms TEXT,
    clinical_examination TEXT,
    diagnosis_code VARCHAR(30),
    diagnosis_summary TEXT NOT NULL,
    treatment_plan TEXT,
    advice TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (opd_visit_id IS NOT NULL OR ipd_admission_id IS NOT NULL)
);

-- ============================================================================
-- MODULE 8 (18): INVENTORY, PHARMACY STOCK & PURCHASE MANAGEMENT
-- ============================================================================

CREATE TABLE inventory_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL UNIQUE,
    item_type VARCHAR(30) NOT NULL
        CHECK (item_type IN ('Medicine', 'Consumable', 'Medical-Equipment')),
    description TEXT
);

CREATE TABLE suppliers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_code VARCHAR(30) NOT NULL UNIQUE,
    name VARCHAR(150) NOT NULL,
    contact_person VARCHAR(120),
    phone VARCHAR(30) NOT NULL,
    email VARCHAR(150),
    address TEXT,
    tax_registration_no VARCHAR(60),
    payment_terms VARCHAR(100),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inventory_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sku VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(180) NOT NULL,
    generic_name VARCHAR(180),
    category_id UUID NOT NULL REFERENCES inventory_categories(id) ON DELETE RESTRICT,
    item_type VARCHAR(30) NOT NULL
        CHECK (item_type IN ('Medicine', 'Consumable', 'Medical-Equipment')),
    unit_of_measure VARCHAR(30) NOT NULL,
    reorder_level NUMERIC(10, 2) NOT NULL DEFAULT 10 CHECK (reorder_level >= 0),
    current_stock NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
    unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
    manufacturer VARCHAR(150),
    requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE inventory_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    batch_or_serial_no VARCHAR(80) NOT NULL,
    expiry_date DATE,
    quantity_received NUMERIC(12, 2) NOT NULL CHECK (quantity_received >= 0),
    quantity_available NUMERIC(12, 2) NOT NULL CHECK (quantity_available >= 0),
    unit_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    storage_location VARCHAR(80),
    equipment_status VARCHAR(30)
        CHECK (equipment_status IN ('Operational', 'Under-Maintenance', 'Calibration-Due', 'Retired')),
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (inventory_item_id, batch_or_serial_no)
);

CREATE TABLE purchase_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    po_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('PO-' || LPAD(nextval('po_no_seq')::TEXT, 6, '0')),
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
    order_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expected_delivery_date DATE,
    status VARCHAR(25) NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Submitted', 'Approved', 'Partially-Received', 'Received', 'Cancelled')),
    subtotal_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    created_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE purchase_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    quantity_ordered NUMERIC(12, 2) NOT NULL CHECK (quantity_ordered > 0),
    quantity_received NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0),
    unit_cost NUMERIC(12, 2) NOT NULL CHECK (unit_cost >= 0),
    line_total NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE TABLE stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    batch_id UUID REFERENCES inventory_batches(id) ON DELETE SET NULL,
    movement_type VARCHAR(30) NOT NULL
        CHECK (movement_type IN ('Purchase-In', 'Pharmacy-Dispense', 'Department-Issue', 'Adjustment', 'Expired-Writeoff', 'Return')),
    quantity_change NUMERIC(12, 2) NOT NULL,
    reference_type VARCHAR(40),
    reference_id UUID,
    performed_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE stock_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
    batch_id UUID REFERENCES inventory_batches(id) ON DELETE CASCADE,
    alert_type VARCHAR(30) NOT NULL
        CHECK (alert_type IN ('Low-Stock', 'Out-Of-Stock', 'Near-Expiry', 'Expired', 'Maintenance-Due')),
    message TEXT NOT NULL,
    is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
    resolved_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    resolved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- PRESCRIPTIONS, PHARMACY DISPENSING & LABORATORY
-- ============================================================================

CREATE TABLE prescriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prescription_number VARCHAR(30) NOT NULL UNIQUE,
    consultation_id UUID NOT NULL REFERENCES consultations(id) ON DELETE CASCADE,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    prescribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status VARCHAR(25) NOT NULL DEFAULT 'Active'
        CHECK (status IN ('Active', 'Partially-Dispensed', 'Dispensed', 'Cancelled')),
    notes TEXT
);

CREATE TABLE prescription_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
    inventory_item_id UUID REFERENCES inventory_items(id) ON DELETE SET NULL,
    medicine_name VARCHAR(180) NOT NULL,
    dosage VARCHAR(60) NOT NULL,
    frequency VARCHAR(60) NOT NULL,
    route VARCHAR(40) DEFAULT 'Oral',
    duration_days INT NOT NULL CHECK (duration_days > 0),
    quantity_prescribed NUMERIC(10, 2) NOT NULL CHECK (quantity_prescribed > 0),
    instructions TEXT
);

CREATE TABLE pharmacy_dispenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispense_number VARCHAR(30) NOT NULL UNIQUE,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    prescription_id UUID REFERENCES prescriptions(id) ON DELETE SET NULL,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE SET NULL,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE SET NULL,
    pharmacist_id UUID NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
    dispensed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'Dispensed'
        CHECK (status IN ('Pending', 'Dispensed', 'Returned', 'Cancelled'))
);

CREATE TABLE pharmacy_dispense_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dispense_id UUID NOT NULL REFERENCES pharmacy_dispenses(id) ON DELETE CASCADE,
    prescription_item_id UUID REFERENCES prescription_items(id) ON DELETE SET NULL,
    inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
    batch_id UUID REFERENCES inventory_batches(id) ON DELETE SET NULL,
    quantity NUMERIC(10, 2) NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
    line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE lab_tests_catalog (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    test_code VARCHAR(30) NOT NULL UNIQUE,
    test_name VARCHAR(160) NOT NULL,
    category VARCHAR(80) NOT NULL,
    department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
    sample_type VARCHAR(60),
    normal_range VARCHAR(120),
    unit VARCHAR(40),
    price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
    turnaround_hours INT NOT NULL DEFAULT 24 CHECK (turnaround_hours > 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE lab_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number VARCHAR(30) NOT NULL UNIQUE,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    ordered_by_doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE RESTRICT,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE SET NULL,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE SET NULL,
    ordered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    priority VARCHAR(20) NOT NULL DEFAULT 'Routine'
        CHECK (priority IN ('Routine', 'Urgent', 'STAT')),
    status VARCHAR(25) NOT NULL DEFAULT 'Ordered'
        CHECK (status IN ('Ordered', 'Sample-Collected', 'In-Progress', 'Completed', 'Cancelled')),
    notes TEXT
);

CREATE TABLE lab_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lab_order_id UUID NOT NULL REFERENCES lab_orders(id) ON DELETE CASCADE,
    lab_test_id UUID NOT NULL REFERENCES lab_tests_catalog(id) ON DELETE RESTRICT,
    technician_id UUID REFERENCES employees(id) ON DELETE SET NULL,
    sample_collected_at TIMESTAMPTZ,
    result_value VARCHAR(200),
    result_unit VARCHAR(40),
    reference_range VARCHAR(120),
    is_abnormal BOOLEAN NOT NULL DEFAULT FALSE,
    remarks TEXT,
    verified_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    completed_at TIMESTAMPTZ,
    status VARCHAR(25) NOT NULL DEFAULT 'Pending'
        CHECK (status IN ('Pending', 'Sample-Collected', 'Processing', 'Completed', 'Cancelled'))
);

-- ============================================================================
-- MODULE 6: BILLING & PAYMENT MANAGEMENT
-- ============================================================================

CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number VARCHAR(30) NOT NULL UNIQUE DEFAULT ('INV-' || LPAD(nextval('invoice_no_seq')::TEXT, 6, '0')),
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    opd_visit_id UUID REFERENCES opd_visits(id) ON DELETE SET NULL,
    ipd_admission_id UUID REFERENCES ipd_admissions(id) ON DELETE SET NULL,
    billing_type VARCHAR(20) NOT NULL
        CHECK (billing_type IN ('OPD', 'IPD', 'Pharmacy', 'Lab', 'Combined')),
    invoice_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_date DATE,
    subtotal_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    discount_reason TEXT,
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
    total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    refunded_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    balance_amount NUMERIC(12, 2) GENERATED ALWAYS AS (total_amount - paid_amount + refunded_amount) STORED,
    status VARCHAR(25) NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Issued', 'Partially-Paid', 'Paid', 'Cancelled', 'Refunded')),
    pdf_storage_path TEXT,
    generated_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE invoice_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    charge_category VARCHAR(30) NOT NULL
        CHECK (charge_category IN ('Consultation', 'Treatment', 'Lab-Test', 'Pharmacy', 'Bed-Room', 'Nursing', 'Other')),
    description VARCHAR(250) NOT NULL,
    quantity NUMERIC(10, 2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
    unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    consultation_id UUID REFERENCES consultations(id) ON DELETE SET NULL,
    ipd_treatment_id UUID REFERENCES ipd_treatments(id) ON DELETE SET NULL,
    lab_order_item_id UUID REFERENCES lab_order_items(id) ON DELETE SET NULL,
    pharmacy_dispense_id UUID REFERENCES pharmacy_dispenses(id) ON DELETE SET NULL,
    bed_allocation_id UUID REFERENCES bed_allocations(id) ON DELETE SET NULL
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
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_number VARCHAR(30) NOT NULL UNIQUE,
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
    patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    refund_amount NUMERIC(12, 2) NOT NULL CHECK (refund_amount > 0),
    reason TEXT NOT NULL,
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
-- MODULE 9 (19): ACCOUNTS & FINANCE MANAGEMENT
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
    invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
    payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
    refund_id UUID REFERENCES refunds(id) ON DELETE SET NULL,
    purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
    payroll_run_id UUID REFERENCES payroll_runs(id) ON DELETE SET NULL,
    description TEXT,
    recorded_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES employees(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- TRIGGERS (UHID Generation & Updated-At Timestamps)
-- ============================================================================

CREATE TRIGGER trg_patients_uhid
    BEFORE INSERT ON patients
    FOR EACH ROW EXECUTE FUNCTION generate_uhid();

CREATE TRIGGER trg_departments_updated_at BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_employees_updated_at BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_user_accounts_updated_at BEFORE UPDATE ON user_accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_doctors_updated_at BEFORE UPDATE ON doctors FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_patients_updated_at BEFORE UPDATE ON patients FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_patient_history_updated_at BEFORE UPDATE ON patient_medical_history FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_appointments_updated_at BEFORE UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_opd_visits_updated_at BEFORE UPDATE ON opd_visits FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_ipd_admissions_updated_at BEFORE UPDATE ON ipd_admissions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_consultations_updated_at BEFORE UPDATE ON consultations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_suppliers_updated_at BEFORE UPDATE ON suppliers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_inventory_items_updated_at BEFORE UPDATE ON inventory_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_purchase_orders_updated_at BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- INDEXES FOR HIGH-FREQUENCY QUERIES
-- ============================================================================

CREATE INDEX idx_patients_phone ON patients(phone);
CREATE INDEX idx_patients_name ON patients(last_name, first_name);
CREATE INDEX idx_appointments_doctor_date ON appointments(doctor_id, appointment_date);
CREATE INDEX idx_appointments_patient ON appointments(patient_id);
CREATE INDEX idx_opd_visits_patient_date ON opd_visits(patient_id, visit_date DESC);
CREATE INDEX idx_ipd_admissions_status ON ipd_admissions(status);
CREATE INDEX idx_ipd_admissions_patient ON ipd_admissions(patient_id);
CREATE INDEX idx_beds_status ON beds(status);
CREATE INDEX idx_lab_orders_patient_status ON lab_orders(patient_id, status);
CREATE INDEX idx_invoices_patient_status ON invoices(patient_id, status);
CREATE INDEX idx_payments_invoice ON payments(invoice_id);
CREATE INDEX idx_financial_tx_date ON financial_transactions(transaction_date DESC);
CREATE INDEX idx_stock_alerts_unresolved ON stock_alerts(is_resolved) WHERE is_resolved = FALSE;
CREATE INDEX idx_attendance_date ON employee_attendance(attendance_date);

-- ============================================================================
-- MODULE 10: ADMIN DASHBOARD & REPORTING VIEWS
-- ============================================================================

CREATE OR REPLACE VIEW v_dashboard_overview AS
SELECT
    (SELECT COUNT(*) FROM patients WHERE is_active = TRUE) AS total_active_patients,
    (SELECT COUNT(*) FROM appointments WHERE appointment_date = CURRENT_DATE AND status <> 'Cancelled') AS todays_appointments,
    (SELECT COUNT(*) FROM opd_visits WHERE visit_date::DATE = CURRENT_DATE) AS todays_opd_visits,
    (SELECT COUNT(*) FROM ipd_admissions WHERE status = 'Admitted') AS active_ipd_admissions,
    (SELECT COUNT(*) FROM beds WHERE status = 'Available' AND is_active = TRUE) AS available_beds,
    (SELECT COALESCE(SUM(amount), 0) FROM payments WHERE payment_date::DATE = CURRENT_DATE AND status = 'Completed') AS todays_collections,
    (SELECT COUNT(*) FROM stock_alerts WHERE is_resolved = FALSE) AS active_stock_alerts;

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
    e.designation,
    e.status AS employment_status,
    COUNT(ea.id) FILTER (WHERE ea.status = 'Present') AS present_days,
    COUNT(ea.id) FILTER (WHERE ea.status = 'Absent') AS absent_days,
    COUNT(ea.id) FILTER (WHERE ea.status = 'On-Leave') AS leave_days,
    COUNT(ea.id) FILTER (WHERE ea.status = 'Late') AS late_days
FROM employees e
JOIN departments dep ON dep.id = e.department_id
LEFT JOIN employee_attendance ea ON ea.employee_id = e.id
GROUP BY dep.name, e.id, e.employee_code, e.first_name, e.last_name, e.designation, e.status;

CREATE OR REPLACE VIEW v_pharmacy_inventory_alerts AS
SELECT
    ii.id AS inventory_item_id,
    ii.sku,
    ii.name AS item_name,
    ii.item_type,
    ii.current_stock,
    ii.reorder_level,
    ib.batch_or_serial_no,
    ib.expiry_date,
    ib.quantity_available AS batch_quantity,
    (ii.current_stock <= ii.reorder_level) AS is_low_stock,
    (ib.expiry_date IS NOT NULL AND ib.expiry_date <= (CURRENT_DATE + INTERVAL '60 days')) AS is_near_expiry,
    (ib.expiry_date IS NOT NULL AND ib.expiry_date < CURRENT_DATE) AS is_expired
FROM inventory_items ii
LEFT JOIN inventory_batches ib ON ib.inventory_item_id = ii.id AND ib.quantity_available > 0
WHERE ii.is_active = TRUE;

-- ============================================================================
-- Hospital Management ERP System - Reference & RBAC Seed Data
-- ============================================================================

-- 1. Roles (Exact 10 Roles from Requirements)
INSERT INTO roles (code, name, description, is_system_role) VALUES
    ('SUPER_ADMIN',    'Super Admin',    'Complete system access across all modules and security settings', TRUE),
    ('HOSPITAL_ADMIN', 'Hospital Admin', 'Hospital operations, department oversight, and executive reports', TRUE),
    ('RECEPTIONIST',   'Receptionist',   'Patient registration, UHID lookup, and appointment scheduling', TRUE),
    ('DOCTOR',         'Doctor',         'Patient consultations, diagnosis, prescriptions, and clinical orders', TRUE),
    ('NURSE',          'Nurse',          'Patient vitals, IPD nursing notes, and treatment administration', TRUE),
    ('BILLING_STAFF',  'Billing Staff',  'Invoices, payment collection, discounts, and refunds', TRUE),
    ('PHARMACIST',     'Pharmacist',     'Prescription dispensing, medicine stock, and expiry alerts', TRUE),
    ('LAB_TECHNICIAN', 'Lab Technician', 'Lab test requests, sample tracking, and diagnostic results', TRUE),
    ('HR',             'HR',             'Employee profiles, shifts, attendance, leave, and payroll', TRUE),
    ('ACCOUNTANT',     'Accountant',     'Chart of accounts, income/expense ledger, and financial reports', TRUE)
ON CONFLICT (code) DO NOTHING;

-- 2. Permissions by Module
INSERT INTO permissions (module, action, code, description) VALUES
    -- Patient Management
    ('patients', 'view',   'patients.view',   'View patient profiles and medical history'),
    ('patients', 'create', 'patients.create', 'Register new patients and generate UHID'),
    ('patients', 'edit',   'patients.edit',   'Update patient profiles and medical history'),
    ('patients', 'delete', 'patients.delete', 'Deactivate/archive patient records'),
    -- Doctor Management
    ('doctors', 'view',   'doctors.view',   'View doctor profiles and schedules'),
    ('doctors', 'manage', 'doctors.manage', 'Manage doctor profiles, schedules, and leaves'),
    -- Appointment Management
    ('appointments', 'view',   'appointments.view',   'View appointments and token queues'),
    ('appointments', 'create', 'appointments.create', 'Book online/offline appointments and generate tokens'),
    ('appointments', 'edit',   'appointments.edit',   'Update or cancel appointments'),
    -- OPD Management
    ('opd', 'view',    'opd.view',    'View OPD visits and consultation records'),
    ('opd', 'create',  'opd.create',  'Create OPD visits'),
    ('opd', 'vitals',  'opd.vitals',  'Record patient vitals'),
    ('opd', 'consult', 'opd.consult', 'Record diagnosis, treatment plan, and prescriptions'),
    -- IPD Management
    ('ipd', 'view',      'ipd.view',      'View IPD admissions, beds, and treatment tracking'),
    ('ipd', 'admit',     'ipd.admit',     'Admit patients and allocate wards/beds'),
    ('ipd', 'nursing',   'ipd.nursing',   'Record nursing notes and administer treatments'),
    ('ipd', 'discharge', 'ipd.discharge', 'Create discharge summaries and discharge patients'),
    -- Laboratory
    ('lab', 'view',   'lab.view',   'View lab orders and test results'),
    ('lab', 'order',  'lab.order',  'Order laboratory tests'),
    ('lab', 'result', 'lab.result', 'Collect samples and enter/verify lab test results'),
    -- Pharmacy
    ('pharmacy', 'view',     'pharmacy.view',     'View pharmacy prescriptions and medicine stock'),
    ('pharmacy', 'dispense', 'pharmacy.dispense', 'Dispense prescribed medicines'),
    -- Billing & Payments
    ('billing', 'view',    'billing.view',    'View invoices and payment records'),
    ('billing', 'create',  'billing.create',  'Generate invoices and record payments'),
    ('billing', 'refund',  'billing.refund',  'Process discounts and refunds'),
    -- Staff & HR
    ('hr', 'view',    'hr.view',    'View employee directory and schedules'),
    ('hr', 'manage',  'hr.manage',  'Manage employees, attendance, leaves, and shifts'),
    ('hr', 'payroll', 'hr.payroll', 'Process employee salary and payroll'),
    -- Inventory & Purchase
    ('inventory', 'view',   'inventory.view',   'View inventory stock and alerts'),
    ('inventory', 'manage', 'inventory.manage', 'Manage suppliers, purchase orders, and stock movements'),
    -- Accounts & Finance
    ('finance', 'view',   'finance.view',   'View financial transactions and reports'),
    ('finance', 'manage', 'finance.manage', 'Record income/expense entries and manage accounts'),
    -- Admin Dashboard & Reports
    ('reports', 'operational', 'reports.operational', 'View operational, patient, and department reports'),
    ('reports', 'financial',   'reports.financial',   'View revenue and financial reports'),
    ('system',  'admin',       'system.admin',        'Manage roles, permissions, and audit logs')
ON CONFLICT (code) DO NOTHING;

-- 3. Role-to-Permission Assignments
-- Super Admin: all permissions
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r CROSS JOIN permissions p
WHERE r.code = 'SUPER_ADMIN'
ON CONFLICT DO NOTHING;

-- Hospital Admin
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'doctors.view', 'doctors.manage', 'appointments.view',
    'opd.view', 'ipd.view', 'lab.view', 'pharmacy.view', 'billing.view',
    'hr.view', 'inventory.view', 'inventory.manage', 'finance.view',
    'reports.operational', 'reports.financial'
) WHERE r.code = 'HOSPITAL_ADMIN'
ON CONFLICT DO NOTHING;

-- Receptionist
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'patients.create', 'patients.edit',
    'doctors.view', 'appointments.view', 'appointments.create', 'appointments.edit',
    'opd.view', 'opd.create', 'ipd.view', 'billing.view'
) WHERE r.code = 'RECEPTIONIST'
ON CONFLICT DO NOTHING;

-- Doctor
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'patients.edit', 'doctors.view', 'appointments.view',
    'opd.view', 'opd.vitals', 'opd.consult',
    'ipd.view', 'ipd.admit', 'ipd.discharge',
    'lab.view', 'lab.order', 'pharmacy.view'
) WHERE r.code = 'DOCTOR'
ON CONFLICT DO NOTHING;

-- Nurse
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'appointments.view', 'opd.view', 'opd.vitals',
    'ipd.view', 'ipd.nursing', 'lab.view', 'pharmacy.view'
) WHERE r.code = 'NURSE'
ON CONFLICT DO NOTHING;

-- Billing Staff
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'appointments.view', 'opd.view', 'ipd.view',
    'lab.view', 'pharmacy.view', 'billing.view', 'billing.create', 'billing.refund'
) WHERE r.code = 'BILLING_STAFF'
ON CONFLICT DO NOTHING;

-- Pharmacist
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'pharmacy.view', 'pharmacy.dispense',
    'inventory.view', 'inventory.manage'
) WHERE r.code = 'PHARMACIST'
ON CONFLICT DO NOTHING;

-- Lab Technician
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'patients.view', 'lab.view', 'lab.result', 'inventory.view'
) WHERE r.code = 'LAB_TECHNICIAN'
ON CONFLICT DO NOTHING;

-- HR
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'hr.view', 'hr.manage', 'hr.payroll', 'doctors.view', 'reports.operational'
) WHERE r.code = 'HR'
ON CONFLICT DO NOTHING;

-- Accountant
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN (
    'billing.view', 'hr.view', 'inventory.view',
    'finance.view', 'finance.manage', 'reports.financial'
) WHERE r.code = 'ACCOUNTANT'
ON CONFLICT DO NOTHING;

-- 4. Standard Departments
INSERT INTO departments (code, name, is_clinical) VALUES
    ('GEN',   'General Medicine',  TRUE),
    ('CARD',  'Cardiology',        TRUE),
    ('ORTHO', 'Orthopedics',       TRUE),
    ('PED',   'Pediatrics',        TRUE),
    ('GYN',   'Gynecology',        TRUE),
    ('ER',    'Emergency',         TRUE),
    ('LAB',   'Laboratory',        TRUE),
    ('PHARM', 'Pharmacy',          TRUE),
    ('NURS',  'Nursing',           TRUE),
    ('ADMIN', 'Administration',    FALSE),
    ('BILL',  'Billing',           FALSE),
    ('HR',    'Human Resources',   FALSE),
    ('FIN',   'Accounts & Finance',FALSE),
    ('INV',   'Inventory & Store', FALSE)
ON CONFLICT (code) DO NOTHING;

-- 5. Standard Shifts & Leave Types
INSERT INTO shifts (code, name, start_time, end_time, break_minutes) VALUES
    ('MORN', 'Morning Shift',   '07:00', '15:00', 30),
    ('EVE',  'Evening Shift',   '15:00', '23:00', 30),
    ('NIGHT','Night Shift',     '23:00', '07:00', 30),
    ('GEN',  'General Day',     '09:00', '17:30', 45)
ON CONFLICT (code) DO NOTHING;

INSERT INTO leave_types (code, name, max_days_per_year, is_paid) VALUES
    ('CL',  'Casual Leave',    12, TRUE),
    ('SL',  'Sick Leave',      10, TRUE),
    ('EL',  'Earned Leave',    15, TRUE),
    ('LWP', 'Leave Without Pay',30, FALSE)
ON CONFLICT (code) DO NOTHING;

-- 6. Default Chart of Accounts
INSERT INTO financial_accounts (account_code, account_name, account_type) VALUES
    ('1000', 'Cash in Hand',                  'Asset'),
    ('1010', 'Hospital Bank Account',         'Asset'),
    ('1200', 'Patient Accounts Receivable',   'Asset'),
    ('2000', 'Supplier Accounts Payable',     'Liability'),
    ('4000', 'OPD Consultation Revenue',      'Income'),
    ('4010', 'IPD & Room Revenue',            'Income'),
    ('4020', 'Laboratory Revenue',            'Income'),
    ('4030', 'Pharmacy Sales Revenue',        'Income'),
    ('5000', 'Staff Salaries & Payroll',      'Expense'),
    ('5010', 'Medical & Pharmacy Purchases',  'Expense'),
    ('5020', 'Hospital Utilities & Maintenance','Expense'),
    ('5030', 'Patient Refunds',               'Expense')
ON CONFLICT (account_code) DO NOTHING;
