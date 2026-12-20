-- ============================================================================
-- Dr. Abdul Physiotherapy Clinic — Complete Login, IAM, CRM & Consultation DB
-- Target: PostgreSQL 15+ (Supabase)
-- Features:
--   1. Unique customized human-readable ID on EVERY table (ADM-, PRM-, GRN-,
--      PAT-, CRM-, FUP-, CON-, AUD-) alongside immutable UUID primary keys
--   2. Supabase Auth + Hierarchical IAM (super_admin -> admin -> junior_admin)
--   3. Subset-only permission enforcement (zero privilege escalation)
--   4. Normalized Patients, Patient Leads, Follow-Ups, Consultations & Audit Logs
--   5. Granular RLS policies + security-invoker views
-- ============================================================================

-- 1. EXTENSIONS & SEQUENCES (Custom IDs for every table)
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE SEQUENCE IF NOT EXISTS public.staff_code_seq        START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.perm_code_seq         START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.grant_code_seq        START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.patient_code_seq      START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.crm_lead_code_seq     START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.followup_code_seq     START WITH 1001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.consultation_code_seq START WITH 2001 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.audit_code_seq        START WITH 1001 INCREMENT BY 1;


-- 2. LOGIN & IAM TABLES

-- 2.1 Staff Profiles (1:1 with Supabase auth.users; tracks role & creator hierarchy)
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  id             uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  staff_code     text NOT NULL UNIQUE
                   DEFAULT ('ADM-' || nextval('public.staff_code_seq')::text),
  email          text NOT NULL UNIQUE
                   CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  full_name      text NOT NULL CHECK (char_length(trim(full_name)) >= 2),
  role           text NOT NULL CHECK (role IN ('super_admin', 'admin', 'junior_admin')),
  is_active      boolean NOT NULL DEFAULT true,
  created_by     uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_by     uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  last_login_at  timestamptz NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_staff_not_self_created CHECK (created_by IS NULL OR created_by <> id)
);

-- 2.2 Permissions Catalog (Pages & Actions)
CREATE TABLE IF NOT EXISTS public.permissions (
  code                 text PRIMARY KEY,
  perm_code            text NOT NULL UNIQUE
                         DEFAULT ('PRM-' || nextval('public.perm_code_seq')::text),
  module               text NOT NULL
                         CHECK (module IN ('dashboard', 'patient_leads', 'consultations', 'staff_iam')),
  action               text NOT NULL,
  label                text NOT NULL,
  description          text NULL,
  is_super_admin_only  boolean NOT NULL DEFAULT false,
  UNIQUE (module, action)
);

-- 2.3 Staff Permission Grants (for admin & junior_admin; super_admin has implicit full access)
CREATE TABLE IF NOT EXISTS public.staff_permissions (
  staff_id         uuid NOT NULL REFERENCES public.staff_profiles(id) ON DELETE CASCADE,
  permission_code  text NOT NULL REFERENCES public.permissions(code) ON DELETE CASCADE,
  grant_code       text NOT NULL UNIQUE
                     DEFAULT ('GRN-' || nextval('public.grant_code_seq')::text),
  granted_by       uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, permission_code)
);


-- 3. CRM & CONSULTATION TABLES

-- 3.1 Normalized Patients (Single Source of Truth for Demographics & Phones)
CREATE TABLE IF NOT EXISTS public.patients (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_code     text NOT NULL UNIQUE
                     DEFAULT ('PAT-' || nextval('public.patient_code_seq')::text),
  full_name        text NOT NULL
                     CHECK (char_length(trim(full_name)) >= 2 AND trim(full_name) !~ '^[0-9]+$'),
  age              smallint NULL CHECK (age IS NULL OR (age >= 1 AND age <= 120)),
  gender           text NULL CHECK (gender IS NULL OR gender IN ('Male', 'Female', 'Other')),
  native_place     text NULL
                     CHECK (native_place IS NULL OR trim(native_place) = ''
                            OR (char_length(trim(native_place)) >= 2 AND trim(native_place) !~ '^[0-9]+$')),
  phone            varchar(10) NOT NULL UNIQUE CHECK (phone ~ '^[6-9][0-9]{9}$'),
  alternate_phone  varchar(10) NULL
                     CHECK (alternate_phone IS NULL
                            OR (alternate_phone ~ '^[6-9][0-9]{9}$' AND alternate_phone <> phone)),
  email            text NULL
                     CHECK (email IS NULL OR trim(email) = ''
                            OR email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$'),
  created_by       uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_by       uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- 3.2 Patient Leads (CRM Pipeline)
CREATE TABLE IF NOT EXISTS public.patient_leads (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_code             text NOT NULL UNIQUE
                          DEFAULT ('CRM-' || nextval('public.crm_lead_code_seq')::text),
  patient_id            uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  source_channel        text NOT NULL CHECK (source_channel IN ('Call', 'WhatsApp', 'Instagram')),
  lead_status           text NOT NULL DEFAULT 'NEW_LEAD'
                          CHECK (lead_status IN (
                            'NEW_LEAD',
                            'FOLLOW_UP',
                            'RNR',
                            'INTERESTED',
                            'CONSULTATION_BOOKED',
                            'CONVERTED',
                            'DISCONTINUED',
                            'NOT_INTERESTED'
                          )),
  priority              text NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
  lead_date             date NOT NULL DEFAULT CURRENT_DATE,
  next_follow_up_date   date NULL,
  next_follow_up_time   text NULL,
  next_follow_up_notes  text NULL,
  condition_interest    text NULL,
  inquiry_type          text NOT NULL DEFAULT 'Clinic Visit'
                          CHECK (inquiry_type IN (
                            'Clinic Visit',
                            'Home Visit',
                            'Online Consultation',
                            'Student / PTP Program',
                            'General Inquiry'
                          )),
  doctor                text NOT NULL DEFAULT 'Dr. Abdul Cader',
  assigned_by           text NOT NULL DEFAULT 'Front Desk'
                          CHECK (assigned_by IN (
                            'Front Desk',
                            'Reception Team',
                            'Patient Coordinator',
                            'Student Coordinator'
                          )),
  estimated_value       text NULL,
  notes                 text NULL,
  created_by            uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_by_email      text NOT NULL,
  created_by_name       text NULL,
  updated_by            uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_by_email      text NOT NULL,
  updated_by_name       text NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_lead_followup_date_order
    CHECK (next_follow_up_date IS NULL OR next_follow_up_date >= lead_date),
  CONSTRAINT chk_lead_followup_time_requires_date
    CHECK (next_follow_up_time IS NULL OR trim(next_follow_up_time) = '' OR next_follow_up_date IS NOT NULL)
);

-- 3.3 Follow-Up Activity Timeline (1:N per Lead)
CREATE TABLE IF NOT EXISTS public.lead_follow_ups (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  followup_code        text NOT NULL UNIQUE
                         DEFAULT ('FUP-' || nextval('public.followup_code_seq')::text),
  lead_id              uuid NOT NULL REFERENCES public.patient_leads(id) ON DELETE CASCADE,
  follow_up_date       date NOT NULL DEFAULT CURRENT_DATE,
  contacted_channel    text NOT NULL CHECK (contacted_channel IN ('Call', 'WhatsApp', 'Instagram')),
  outcome_note         text NOT NULL CHECK (char_length(trim(outcome_note)) >= 3),
  resulting_status     text NOT NULL
                         CHECK (resulting_status IN (
                           'NEW_LEAD',
                           'FOLLOW_UP',
                           'RNR',
                           'INTERESTED',
                           'CONSULTATION_BOOKED',
                           'CONVERTED',
                           'DISCONTINUED',
                           'NOT_INTERESTED'
                         )),
  next_follow_up_date  date NULL,
  next_follow_up_time  text NULL,
  logged_by            uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  logged_by_email      text NOT NULL,
  logged_by_name       text NULL,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- 3.4 Consultations (Converted from Lead or Direct Booking)
CREATE TABLE IF NOT EXISTS public.consultations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consultation_code  text NOT NULL UNIQUE
                       DEFAULT ('CON-' || nextval('public.consultation_code_seq')::text),
  patient_id         uuid NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  lead_id            uuid NULL REFERENCES public.patient_leads(id) ON DELETE SET NULL,
  source_channel     text NOT NULL DEFAULT 'Call'
                       CHECK (source_channel IN ('Call', 'WhatsApp', 'Instagram')),
  doctor             text NOT NULL CHECK (char_length(trim(doctor)) >= 2),
  consultation_type  text NOT NULL DEFAULT 'In-Clinic Consultation'
                       CHECK (consultation_type IN (
                         'In-Clinic Consultation',
                         'Home Visit / Bedside',
                         'Online Consultation'
                       )),
  consultation_date  date NOT NULL,
  time_slot          text NOT NULL
                       CHECK (time_slot IN (
                         'Morning (9:30 AM - 12:30 PM)',
                         'Afternoon (2:00 PM - 4:30 PM)',
                         'Evening (5:00 PM - 8:30 PM)'
                       )),
  chief_complaint    text NOT NULL CHECK (char_length(trim(chief_complaint)) >= 2),
  status             text NOT NULL DEFAULT 'SCHEDULED'
                       CHECK (status IN ('SCHEDULED', 'ARRIVED', 'COMPLETED', 'RESCHEDULED', 'CANCELLED')),
  notes              text NULL,
  created_by         uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  created_by_email   text NOT NULL,
  created_by_name    text NULL,
  updated_by         uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  updated_by_email   text NOT NULL,
  updated_by_name    text NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

-- 3.5 Unified Append-Only Audit History (Leads, Consultations & Staff IAM)
CREATE TABLE IF NOT EXISTS public.record_audit_logs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audit_code   text NOT NULL UNIQUE
                 DEFAULT ('AUD-' || nextval('public.audit_code_seq')::text),
  entity_type  text NOT NULL CHECK (entity_type IN ('patient_lead', 'consultation', 'staff_profile')),
  entity_id    uuid NOT NULL,
  entity_code  text NULL,
  action       text NOT NULL
                 CHECK (action IN (
                   'Lead Created',
                   'Lead Edited',
                   'Status Changed',
                   'Follow-Up Logged',
                   'Consultation Created',
                   'Consultation Edited',
                   'Staff Created',
                   'Staff Updated',
                   'Permissions Updated'
                 )),
  summary      text NULL,
  changes      jsonb NOT NULL DEFAULT '[]'::jsonb,
  actor_id     uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  actor_email  text NOT NULL,
  actor_name   text NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);


-- 4. INDEXES
CREATE INDEX IF NOT EXISTS idx_staff_profiles_role_active ON public.staff_profiles (role, is_active);
CREATE INDEX IF NOT EXISTS idx_staff_profiles_created_by  ON public.staff_profiles (created_by);
CREATE INDEX IF NOT EXISTS idx_staff_permissions_code     ON public.staff_permissions (permission_code);

CREATE UNIQUE INDEX IF NOT EXISTS uq_patients_alternate_phone
  ON public.patients (alternate_phone) WHERE alternate_phone IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_patients_full_name ON public.patients (lower(full_name));

CREATE INDEX IF NOT EXISTS idx_leads_patient_id        ON public.patient_leads (patient_id);
CREATE INDEX IF NOT EXISTS idx_leads_status_lead_date  ON public.patient_leads (lead_status, lead_date DESC);
CREATE INDEX IF NOT EXISTS idx_leads_today_followups
  ON public.patient_leads (next_follow_up_date, lead_status)
  WHERE next_follow_up_date IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_leads_created_at        ON public.patient_leads (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_followups_lead_created  ON public.lead_follow_ups (lead_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_consultations_lead_id
  ON public.consultations (lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_consultations_patient_id  ON public.consultations (patient_id);
CREATE INDEX IF NOT EXISTS idx_consultations_date_status ON public.consultations (consultation_date DESC, status);
CREATE INDEX IF NOT EXISTS idx_consultations_doctor_date ON public.consultations (doctor, consultation_date DESC);

CREATE INDEX IF NOT EXISTS idx_audit_entity_timeline
  ON public.record_audit_logs (entity_type, entity_id, created_at DESC);


-- 5. SEED DEFAULT PERMISSIONS CATALOG
INSERT INTO public.permissions (code, module, action, label, description, is_super_admin_only)
VALUES
  ('dashboard.view',                'dashboard',     'view',                'View Dashboard',                  'Access main clinic overview dashboard', false),
  ('patient_leads.view',            'patient_leads', 'view',                'View Patient Leads',              'Open Patient Leads page and view leads', false),
  ('patient_leads.create',          'patient_leads', 'create',              'Add Patient Leads',               'Create new patient lead entries', false),
  ('patient_leads.edit',            'patient_leads', 'edit',                'Edit Patient Leads',              'Edit full details of patient leads', false),
  ('patient_leads.change_status',   'patient_leads', 'change_status',       'Change Lead Status',              'Update pipeline status and move to consultation', false),
  ('patient_leads.log_followup',    'patient_leads', 'log_followup',        'Log Follow-Ups',                  'Fill compulsory follow-ups & callback notes', false),
  ('patient_leads.delete',          'patient_leads', 'delete',              'Delete Patient Leads',            'Permanently delete patient leads', false),
  ('patient_leads.export_csv',      'patient_leads', 'export_csv',          'Export Leads CSV',                'Download Patient Leads CSV file', false),
  ('patient_leads.view_audit',      'patient_leads', 'view_audit',          'View Lead Edit History',          'View Added/Updated By audit log popup', false),
  ('consultations.view',            'consultations', 'view',                'View Consultations',              'Open Consultation page and view bookings', false),
  ('consultations.create',          'consultations', 'create',              'Add Consultations',               'Book consultation directly or from lead', false),
  ('consultations.edit',            'consultations', 'edit',                'Edit Consultations',              'Edit consultation patient or slot details', false),
  ('consultations.change_status',   'consultations', 'change_status',       'Change Consultation Status',      'Mark Arrived / Completed / Cancelled', false),
  ('consultations.delete',          'consultations', 'delete',              'Delete Consultations',            'Remove consultation records', false),
  ('consultations.export_csv',      'consultations', 'export_csv',          'Export Consultations CSV',        'Download Consultations CSV file', false),
  ('consultations.view_audit',      'consultations', 'view_audit',          'View Consultation Edit History',  'View Consultation Added/Updated audit log', false),
  ('staff_iam.view',                'staff_iam',     'view',                'View Staff Directory',            'View junior admins under your scope', false),
  ('staff_iam.create_junior_admin', 'staff_iam',     'create_junior_admin', 'Create Junior Admin',             'Create junior_admin accounts with subset permissions', false),
  ('staff_iam.manage_junior_perms', 'staff_iam',     'manage_junior_perms', 'Manage Junior Admin Permissions', 'Assign/revoke subset permissions for your junior admins', false),
  ('staff_iam.create_admin',        'staff_iam',     'create_admin',        'Create Admin',                    'SuperAdmin only: create admin accounts', true),
  ('staff_iam.create_super_admin',  'staff_iam',     'create_super_admin',  'Create SuperAdmin',               'SuperAdmin only: add another super_admin', true),
  ('staff_iam.manage_all_staff',    'staff_iam',     'manage_all_staff',    'Manage All Staff & Roles',        'SuperAdmin only: activate/deactivate/edit any admin', true)
ON CONFLICT (code) DO NOTHING;


-- 6. HELPER FUNCTIONS & TRIGGERS

-- 6.1 Auto-maintain updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_staff_profiles_updated_at ON public.staff_profiles;
CREATE TRIGGER trg_staff_profiles_updated_at
  BEFORE UPDATE ON public.staff_profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON public.patients FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_patient_leads_updated_at ON public.patient_leads;
CREATE TRIGGER trg_patient_leads_updated_at
  BEFORE UPDATE ON public.patient_leads FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_consultations_updated_at ON public.consultations;
CREATE TRIGGER trg_consultations_updated_at
  BEFORE UPDATE ON public.consultations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6.2 Cross-column phone uniqueness check
CREATE OR REPLACE FUNCTION public.check_patient_phone_cross_uniqueness()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.patients p
    WHERE p.id <> NEW.id
      AND (p.alternate_phone = NEW.phone
           OR (NEW.alternate_phone IS NOT NULL AND p.phone = NEW.alternate_phone))
  ) THEN
    RAISE EXCEPTION 'Phone number or alternate phone already belongs to another patient.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patients_phone_cross_unique ON public.patients;
CREATE TRIGGER trg_patients_phone_cross_unique
  BEFORE INSERT OR UPDATE OF phone, alternate_phone ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.check_patient_phone_cross_uniqueness();

-- 6.3 IAM Security Helpers (for RLS)
CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT sp.role
  FROM public.staff_profiles sp
  WHERE sp.id = auth.uid()
    AND sp.is_active = true;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_staff_role() = 'super_admin', false);
$$;

CREATE OR REPLACE FUNCTION public.has_permission(p_code text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff_profiles sp
    WHERE sp.id = auth.uid()
      AND sp.is_active = true
      AND (
        sp.role = 'super_admin'
        OR EXISTS (
          SELECT 1
          FROM public.staff_permissions perm
          WHERE perm.staff_id = sp.id
            AND perm.permission_code = p_code
        )
      )
  );
$$;

-- 6.4 Enforce IAM Role Creation Hierarchy on staff_profiles
CREATE OR REPLACE FUNCTION public.enforce_staff_hierarchy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id   uuid := auth.uid();
  v_actor_role text;
BEGIN
  IF v_actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_actor_role := public.current_staff_role();
  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'Inactive or unauthorized staff user.';
  END IF;

  IF v_actor_role = 'super_admin' THEN
    IF TG_OP = 'UPDATE' AND OLD.id = v_actor_id AND (NEW.role <> 'super_admin' OR NEW.is_active = false) THEN
      RAISE EXCEPTION 'SuperAdmin cannot demote or deactivate their own account.';
    END IF;
    RETURN NEW;
  END IF;

  IF v_actor_role = 'admin' THEN
    IF NOT public.has_permission('staff_iam.create_junior_admin') THEN
      RAISE EXCEPTION 'Admin does not have permission to create or manage junior admins.';
    END IF;

    IF TG_OP = 'INSERT' THEN
      IF NEW.role <> 'junior_admin' THEN
        RAISE EXCEPTION 'Admin can only create junior_admin accounts.';
      END IF;
      NEW.created_by := v_actor_id;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF OLD.role <> 'junior_admin' OR OLD.created_by <> v_actor_id THEN
        RAISE EXCEPTION 'Admin can only update junior_admin accounts they created.';
      END IF;
      IF NEW.role <> 'junior_admin' THEN
        RAISE EXCEPTION 'Admin cannot promote a junior_admin to a higher role.';
      END IF;
      NEW.updated_by := v_actor_id;
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Permission denied: your role cannot create or modify staff accounts.';
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_staff_hierarchy ON public.staff_profiles;
CREATE TRIGGER trg_enforce_staff_hierarchy
  BEFORE INSERT OR UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_staff_hierarchy();

-- 6.5 Enforce Subset-Only Permission Grants (Zero Privilege Escalation)
CREATE OR REPLACE FUNCTION public.enforce_permission_grant_subset()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id       uuid := auth.uid();
  v_actor_role     text;
  v_target_role    text;
  v_target_creator uuid;
  v_super_only     boolean;
BEGIN
  IF v_actor_id IS NULL THEN
    RETURN NEW;
  END IF;

  v_actor_role := public.current_staff_role();
  IF v_actor_role IS NULL THEN
    RAISE EXCEPTION 'Inactive or unauthorized staff user.';
  END IF;

  IF v_actor_role = 'super_admin' THEN
    RETURN NEW;
  END IF;

  IF v_actor_role = 'admin' AND public.has_permission('staff_iam.manage_junior_perms') THEN
    SELECT role, created_by INTO v_target_role, v_target_creator
    FROM public.staff_profiles
    WHERE id = NEW.staff_id;

    IF v_target_role <> 'junior_admin' OR v_target_creator <> v_actor_id THEN
      RAISE EXCEPTION 'Admin can only assign permissions to junior_admin accounts they created.';
    END IF;

    SELECT is_super_admin_only INTO v_super_only
    FROM public.permissions
    WHERE code = NEW.permission_code;

    IF v_super_only OR NOT public.has_permission(NEW.permission_code) THEN
      RAISE EXCEPTION 'Privilege escalation blocked: cannot grant permission (%) you do not hold.', NEW.permission_code;
    END IF;

    NEW.granted_by := v_actor_id;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Permission denied: cannot modify staff permissions.';
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_permission_grant_subset ON public.staff_permissions;
CREATE TRIGGER trg_enforce_permission_grant_subset
  BEFORE INSERT OR UPDATE ON public.staff_permissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_permission_grant_subset();


-- 7. SECURITY-INVOKER VIEWS (Denormalized Read Convenience for Admin UI)

CREATE OR REPLACE VIEW public.v_patient_leads_full
WITH (security_invoker = true) AS
SELECT
  l.id,
  l.lead_code,
  l.patient_id,
  p.patient_code,
  p.full_name AS name,
  p.age,
  p.gender,
  p.native_place,
  p.phone,
  p.alternate_phone,
  p.email,
  l.source_channel,
  l.lead_status,
  l.priority,
  l.lead_date,
  l.next_follow_up_date AS follow_up_date,
  l.next_follow_up_time AS follow_up_time,
  l.next_follow_up_notes AS follow_up_notes,
  l.condition_interest AS condition,
  l.inquiry_type,
  l.doctor,
  l.assigned_by AS assigned_to,
  l.estimated_value,
  l.notes,
  l.created_by,
  l.created_by_email,
  l.created_by_name,
  l.updated_by,
  l.updated_by_email,
  l.updated_by_name,
  l.created_at,
  l.updated_at
FROM public.patient_leads l
JOIN public.patients p ON p.id = l.patient_id;

CREATE OR REPLACE VIEW public.v_consultations_full
WITH (security_invoker = true) AS
SELECT
  c.id,
  c.consultation_code,
  c.patient_id,
  p.patient_code,
  c.lead_id,
  COALESCE(l.lead_code, 'Direct') AS lead_code,
  p.full_name AS name,
  p.age,
  p.gender,
  p.native_place,
  p.phone,
  p.alternate_phone,
  p.email,
  c.source_channel,
  c.doctor,
  c.consultation_type,
  c.consultation_date,
  c.time_slot,
  c.chief_complaint AS condition,
  c.status,
  c.notes,
  c.created_by,
  c.created_by_email,
  c.created_by_name,
  c.updated_by,
  c.updated_by_email,
  c.updated_by_name,
  c.created_at,
  c.updated_at
FROM public.consultations c
JOIN public.patients p ON p.id = c.patient_id
LEFT JOIN public.patient_leads l ON l.id = c.lead_id;


-- 8. ROW LEVEL SECURITY (RLS) POLICIES

ALTER TABLE public.staff_profiles    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_leads     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_follow_ups   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consultations     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.record_audit_logs ENABLE ROW LEVEL SECURITY;

-- permissions catalog
DROP POLICY IF EXISTS "permissions_select_active" ON public.permissions;
CREATE POLICY "permissions_select_active"
  ON public.permissions FOR SELECT TO authenticated
  USING (public.current_staff_role() IS NOT NULL);

-- staff_profiles
DROP POLICY IF EXISTS "staff_profiles_select_scoped" ON public.staff_profiles;
CREATE POLICY "staff_profiles_select_scoped"
  ON public.staff_profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND role = 'junior_admin' AND created_by = auth.uid())
  );

DROP POLICY IF EXISTS "staff_profiles_insert_scoped" ON public.staff_profiles;
CREATE POLICY "staff_profiles_insert_scoped"
  ON public.staff_profiles FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND public.has_permission('staff_iam.create_junior_admin') AND role = 'junior_admin')
  );

DROP POLICY IF EXISTS "staff_profiles_update_scoped" ON public.staff_profiles;
CREATE POLICY "staff_profiles_update_scoped"
  ON public.staff_profiles FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND public.has_permission('staff_iam.create_junior_admin') AND role = 'junior_admin' AND created_by = auth.uid())
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND public.has_permission('staff_iam.create_junior_admin') AND role = 'junior_admin')
  );

-- staff_permissions
DROP POLICY IF EXISTS "staff_permissions_select_scoped" ON public.staff_permissions;
CREATE POLICY "staff_permissions_select_scoped"
  ON public.staff_permissions FOR SELECT TO authenticated
  USING (
    staff_id = auth.uid()
    OR public.is_super_admin()
    OR (
      public.current_staff_role() = 'admin'
      AND EXISTS (
        SELECT 1 FROM public.staff_profiles sp
        WHERE sp.id = staff_id AND sp.role = 'junior_admin' AND sp.created_by = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "staff_permissions_write_scoped" ON public.staff_permissions;
CREATE POLICY "staff_permissions_write_scoped"
  ON public.staff_permissions FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.current_staff_role() = 'admin'
      AND public.has_permission('staff_iam.manage_junior_perms')
      AND EXISTS (
        SELECT 1 FROM public.staff_profiles sp
        WHERE sp.id = staff_id AND sp.role = 'junior_admin' AND sp.created_by = auth.uid()
      )
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.current_staff_role() = 'admin'
      AND public.has_permission('staff_iam.manage_junior_perms')
      AND EXISTS (
        SELECT 1 FROM public.staff_profiles sp
        WHERE sp.id = staff_id AND sp.role = 'junior_admin' AND sp.created_by = auth.uid()
      )
    )
  );

-- patients
DROP POLICY IF EXISTS "patients_select" ON public.patients;
CREATE POLICY "patients_select"
  ON public.patients FOR SELECT TO authenticated
  USING (public.has_permission('patient_leads.view') OR public.has_permission('consultations.view'));

DROP POLICY IF EXISTS "patients_insert" ON public.patients;
CREATE POLICY "patients_insert"
  ON public.patients FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('patient_leads.create') OR public.has_permission('consultations.create'));

DROP POLICY IF EXISTS "patients_update" ON public.patients;
CREATE POLICY "patients_update"
  ON public.patients FOR UPDATE TO authenticated
  USING (public.has_permission('patient_leads.edit') OR public.has_permission('consultations.edit'))
  WITH CHECK (public.has_permission('patient_leads.edit') OR public.has_permission('consultations.edit'));

-- patient_leads
DROP POLICY IF EXISTS "leads_select" ON public.patient_leads;
CREATE POLICY "leads_select"
  ON public.patient_leads FOR SELECT TO authenticated
  USING (public.has_permission('patient_leads.view'));

DROP POLICY IF EXISTS "leads_insert" ON public.patient_leads;
CREATE POLICY "leads_insert"
  ON public.patient_leads FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('patient_leads.create'));

DROP POLICY IF EXISTS "leads_update" ON public.patient_leads;
CREATE POLICY "leads_update"
  ON public.patient_leads FOR UPDATE TO authenticated
  USING (
    public.has_permission('patient_leads.edit')
    OR public.has_permission('patient_leads.change_status')
    OR public.has_permission('patient_leads.log_followup')
  )
  WITH CHECK (
    public.has_permission('patient_leads.edit')
    OR public.has_permission('patient_leads.change_status')
    OR public.has_permission('patient_leads.log_followup')
  );

DROP POLICY IF EXISTS "leads_delete" ON public.patient_leads;
CREATE POLICY "leads_delete"
  ON public.patient_leads FOR DELETE TO authenticated
  USING (public.has_permission('patient_leads.delete'));

-- lead_follow_ups
DROP POLICY IF EXISTS "followups_select" ON public.lead_follow_ups;
CREATE POLICY "followups_select"
  ON public.lead_follow_ups FOR SELECT TO authenticated
  USING (public.has_permission('patient_leads.view'));

DROP POLICY IF EXISTS "followups_insert" ON public.lead_follow_ups;
CREATE POLICY "followups_insert"
  ON public.lead_follow_ups FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('patient_leads.log_followup'));

-- consultations
DROP POLICY IF EXISTS "consultations_select" ON public.consultations;
CREATE POLICY "consultations_select"
  ON public.consultations FOR SELECT TO authenticated
  USING (public.has_permission('consultations.view'));

DROP POLICY IF EXISTS "consultations_insert" ON public.consultations;
CREATE POLICY "consultations_insert"
  ON public.consultations FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('consultations.create') OR public.has_permission('patient_leads.change_status'));

DROP POLICY IF EXISTS "consultations_update" ON public.consultations;
CREATE POLICY "consultations_update"
  ON public.consultations FOR UPDATE TO authenticated
  USING (public.has_permission('consultations.edit') OR public.has_permission('consultations.change_status'))
  WITH CHECK (public.has_permission('consultations.edit') OR public.has_permission('consultations.change_status'));

DROP POLICY IF EXISTS "consultations_delete" ON public.consultations;
CREATE POLICY "consultations_delete"
  ON public.consultations FOR DELETE TO authenticated
  USING (public.has_permission('consultations.delete'));

-- record_audit_logs (append-only)
DROP POLICY IF EXISTS "audit_select" ON public.record_audit_logs;
CREATE POLICY "audit_select"
  ON public.record_audit_logs FOR SELECT TO authenticated
  USING (
    public.has_permission('patient_leads.view_audit')
    OR public.has_permission('consultations.view_audit')
    OR public.has_permission('staff_iam.view')
  );

DROP POLICY IF EXISTS "audit_insert" ON public.record_audit_logs;
CREATE POLICY "audit_insert"
  ON public.record_audit_logs FOR INSERT TO authenticated
  WITH CHECK (public.current_staff_role() IS NOT NULL);
