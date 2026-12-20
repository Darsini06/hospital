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
