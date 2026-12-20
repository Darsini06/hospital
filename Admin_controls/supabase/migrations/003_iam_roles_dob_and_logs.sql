-- ============================================================================
-- Migration 003:
--   1. Expand IAM roles to 6 tiers:
--      super_admin, admin, senior_patient_lead, junior_patient_lead,
--      senior_consultation, junior_consultation
--   2. Allow Admin to create/manage Admin, Senior*, and Junior* roles
--      (SuperAdmin can create/manage all 6 roles)
--   3. Replace patients.age with patients.date_of_birth across schema, views & RPCs
--   4. Add actor_role to record_audit_logs + Login action + role-scoped Log RLS
-- ============================================================================

-- 1. Update staff_profiles role constraint & hierarchy triggers
ALTER TABLE public.staff_profiles
  DROP CONSTRAINT IF EXISTS staff_profiles_role_check;

ALTER TABLE public.staff_profiles
  ADD CONSTRAINT staff_profiles_role_check
  CHECK (role IN (
    'super_admin',
    'admin',
    'senior_patient_lead',
    'junior_patient_lead',
    'senior_consultation',
    'junior_consultation'
  ));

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
    IF TG_OP = 'INSERT' THEN
      IF NEW.role = 'super_admin' THEN
        RAISE EXCEPTION 'Admin cannot create a SuperAdmin account.';
      END IF;
      NEW.created_by := v_actor_id;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF OLD.role = 'super_admin' OR NEW.role = 'super_admin' THEN
        RAISE EXCEPTION 'Admin cannot modify or promote to SuperAdmin.';
      END IF;
      NEW.updated_by := v_actor_id;
      RETURN NEW;
    END IF;
  END IF;

  RAISE EXCEPTION 'Permission denied: your role cannot create or modify staff accounts.';
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_permission_grant_subset()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor_id    uuid := auth.uid();
  v_actor_role  text;
  v_target_role text;
  v_super_only  boolean;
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

  IF v_actor_role = 'admin' THEN
    SELECT role INTO v_target_role FROM public.staff_profiles WHERE id = NEW.staff_id;
    IF v_target_role = 'super_admin' THEN
      RAISE EXCEPTION 'Admin cannot modify SuperAdmin permissions.';
    END IF;

    SELECT is_super_admin_only INTO v_super_only FROM public.permissions WHERE code = NEW.permission_code;
    IF v_super_only THEN
      RAISE EXCEPTION 'Privilege escalation blocked: SuperAdmin-only permission (%).', NEW.permission_code;
    END IF;

    NEW.granted_by := v_actor_id;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Permission denied: cannot modify staff permissions.';
END;
$$;

-- Update staff_profiles & staff_permissions RLS so Admin sees/manages all non-super_admin staff
DROP POLICY IF EXISTS "staff_profiles_select_scoped" ON public.staff_profiles;
CREATE POLICY "staff_profiles_select_scoped"
  ON public.staff_profiles FOR SELECT TO authenticated
  USING (
    id = auth.uid()
    OR public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND role <> 'super_admin')
  );

DROP POLICY IF EXISTS "staff_profiles_insert_scoped" ON public.staff_profiles;
CREATE POLICY "staff_profiles_insert_scoped"
  ON public.staff_profiles FOR INSERT TO authenticated
  WITH CHECK (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND role <> 'super_admin')
  );

DROP POLICY IF EXISTS "staff_profiles_update_scoped" ON public.staff_profiles;
CREATE POLICY "staff_profiles_update_scoped"
  ON public.staff_profiles FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND role <> 'super_admin')
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND role <> 'super_admin')
  );

DROP POLICY IF EXISTS "staff_permissions_select_scoped" ON public.staff_permissions;
CREATE POLICY "staff_permissions_select_scoped"
  ON public.staff_permissions FOR SELECT TO authenticated
  USING (
    staff_id = auth.uid()
    OR public.is_super_admin()
    OR (
      public.current_staff_role() = 'admin'
      AND EXISTS (SELECT 1 FROM public.staff_profiles sp WHERE sp.id = staff_id AND sp.role <> 'super_admin')
    )
  );

DROP POLICY IF EXISTS "staff_permissions_write_scoped" ON public.staff_permissions;
CREATE POLICY "staff_permissions_write_scoped"
  ON public.staff_permissions FOR ALL TO authenticated
  USING (
    public.is_super_admin()
    OR (
      public.current_staff_role() = 'admin'
      AND EXISTS (SELECT 1 FROM public.staff_profiles sp WHERE sp.id = staff_id AND sp.role <> 'super_admin')
    )
  )
  WITH CHECK (
    public.is_super_admin()
    OR (
      public.current_staff_role() = 'admin'
      AND EXISTS (SELECT 1 FROM public.staff_profiles sp WHERE sp.id = staff_id AND sp.role <> 'super_admin')
    )
  );


-- 2. Replace patients.age with patients.date_of_birth and update Views + RPCs
DROP VIEW IF EXISTS public.v_patient_leads_full;
DROP VIEW IF EXISTS public.v_consultations_full;

ALTER TABLE public.patients
  ADD COLUMN IF NOT EXISTS date_of_birth date NULL
    CHECK (date_of_birth IS NULL OR date_of_birth <= CURRENT_DATE);

ALTER TABLE public.patients
  DROP COLUMN IF EXISTS age;

CREATE VIEW public.v_patient_leads_full
WITH (security_invoker = true) AS
SELECT
  l.id,
  l.lead_code,
  l.patient_id,
  p.patient_code,
  p.full_name AS name,
  p.date_of_birth,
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

CREATE VIEW public.v_consultations_full
WITH (security_invoker = true) AS
SELECT
  c.id,
  c.consultation_code,
  c.patient_id,
  p.patient_code,
  c.lead_id,
  COALESCE(l.lead_code, 'Direct') AS lead_code,
  p.full_name AS name,
  p.date_of_birth,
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

CREATE OR REPLACE FUNCTION public._upsert_patient_for_actor(
  p_payload jsonb,
  p_actor_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_phone      varchar(10);
  v_alt_phone  varchar(10);
  v_patient_id uuid;
  v_dob        date;
  v_gender     text;
  v_place      text;
  v_email      text;
BEGIN
  v_phone     := public.normalize_indian_phone(p_payload->>'phone');
  v_alt_phone := public.normalize_indian_phone(p_payload->>'alternatePhone');
  v_dob       := NULLIF(trim(COALESCE(p_payload->>'dateOfBirth', '')), '')::date;
  v_gender    := NULLIF(trim(COALESCE(p_payload->>'gender', '')), '');
  v_place     := NULLIF(trim(COALESCE(p_payload->>'nativePlace', '')), '');
  v_email     := NULLIF(trim(COALESCE(p_payload->>'email', '')), '');

  SELECT id INTO v_patient_id FROM public.patients WHERE phone = v_phone;

  IF FOUND THEN
    UPDATE public.patients
    SET
      full_name       = COALESCE(NULLIF(trim(p_payload->>'name'), ''), full_name),
      date_of_birth   = COALESCE(v_dob, date_of_birth),
      gender          = COALESCE(v_gender, gender),
      native_place    = COALESCE(v_place, native_place),
      alternate_phone = COALESCE(v_alt_phone, alternate_phone),
      email           = COALESCE(v_email, email),
      updated_by      = p_actor_id
    WHERE id = v_patient_id;
    RETURN v_patient_id;
  END IF;

  INSERT INTO public.patients (
    full_name, date_of_birth, gender, native_place, phone, alternate_phone, email, created_by, updated_by
  ) VALUES (
    trim(p_payload->>'name'),
    v_dob,
    v_gender,
    v_place,
    v_phone,
    v_alt_phone,
    v_email,
    p_actor_id,
    p_actor_id
  )
  RETURNING id INTO v_patient_id;

  RETURN v_patient_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_patient_lead_tx(
  p_lead_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid         uuid := auth.uid();
  v_email       text;
  v_name        text;
  v_lead_before public.patient_leads%ROWTYPE;
  v_pat_before  public.patients%ROWTYPE;
  v_lead_after  public.patient_leads%ROWTYPE;
  v_changes     jsonb := '[]'::jsonb;
  v_phone       varchar(10);
  v_alt_phone   varchar(10);
  v_dob         date;
  v_full_row    jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles WHERE id = v_uid;

  SELECT * INTO v_lead_before FROM public.patient_leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient lead not found.';
  END IF;
  SELECT * INTO v_pat_before FROM public.patients WHERE id = v_lead_before.patient_id FOR UPDATE;

  v_phone     := public.normalize_indian_phone(p_payload->>'phone');
  v_alt_phone := public.normalize_indian_phone(p_payload->>'alternatePhone');
  v_dob       := NULLIF(trim(COALESCE(p_payload->>'dateOfBirth', '')), '')::date;

  UPDATE public.patients
  SET
    full_name       = trim(COALESCE(NULLIF(p_payload->>'name', ''), v_pat_before.full_name)),
    date_of_birth   = v_dob,
    gender          = NULLIF(trim(COALESCE(p_payload->>'gender', '')), ''),
    native_place    = NULLIF(trim(COALESCE(p_payload->>'nativePlace', '')), ''),
    phone           = COALESCE(v_phone, v_pat_before.phone),
    alternate_phone = v_alt_phone,
    email           = NULLIF(trim(COALESCE(p_payload->>'email', '')), ''),
    updated_by      = v_uid
  WHERE id = v_pat_before.id;

  UPDATE public.patient_leads
  SET
    source_channel       = COALESCE(NULLIF(trim(p_payload->>'sourceChannel'), ''), v_lead_before.source_channel),
    lead_status          = COALESCE(NULLIF(trim(p_payload->>'leadStatus'), ''), v_lead_before.lead_status),
    priority             = COALESCE(NULLIF(trim(p_payload->>'priority'), ''), v_lead_before.priority),
    lead_date            = COALESCE(NULLIF(trim(p_payload->>'leadDate'), '')::date, v_lead_before.lead_date),
    next_follow_up_date  = NULLIF(trim(COALESCE(p_payload->>'followUpDate', '')), '')::date,
    next_follow_up_time  = NULLIF(trim(COALESCE(p_payload->>'followUpTime', '')), ''),
    next_follow_up_notes = NULLIF(trim(COALESCE(p_payload->>'followUpNotes', '')), ''),
    condition_interest   = NULLIF(trim(COALESCE(p_payload->>'condition', '')), ''),
    inquiry_type         = COALESCE(NULLIF(trim(p_payload->>'inquiryType'), ''), v_lead_before.inquiry_type),
    doctor               = COALESCE(NULLIF(trim(p_payload->>'doctor'), ''), v_lead_before.doctor),
    assigned_by          = COALESCE(NULLIF(trim(p_payload->>'assignedTo'), ''), v_lead_before.assigned_by),
    estimated_value      = NULLIF(trim(COALESCE(p_payload->>'estimatedValue', '')), ''),
    notes                = NULLIF(trim(COALESCE(p_payload->>'notes', '')), ''),
    updated_by           = v_uid,
    updated_by_email     = v_email,
    updated_by_name      = v_name
  WHERE id = p_lead_id
  RETURNING * INTO v_lead_after;

  IF v_pat_before.full_name IS DISTINCT FROM trim(COALESCE(NULLIF(p_payload->>'name', ''), v_pat_before.full_name)) THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'name', 'label', 'Full Name', 'from', v_pat_before.full_name, 'to', trim(p_payload->>'name')
    ));
  END IF;
  IF v_pat_before.date_of_birth IS DISTINCT FROM v_dob THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'dateOfBirth', 'label', 'Date of Birth',
      'from', COALESCE(v_pat_before.date_of_birth::text, 'Empty'),
      'to', COALESCE(v_dob::text, 'Empty')
    ));
  END IF;
  IF v_pat_before.phone IS DISTINCT FROM COALESCE(v_phone, v_pat_before.phone) THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'phone', 'label', 'Phone', 'from', v_pat_before.phone, 'to', COALESCE(v_phone, v_pat_before.phone)
    ));
  END IF;
  IF v_lead_before.lead_status IS DISTINCT FROM v_lead_after.lead_status THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'leadStatus', 'label', 'Lead Status', 'from', v_lead_before.lead_status, 'to', v_lead_after.lead_status
    ));
  END IF;
  IF v_lead_before.doctor IS DISTINCT FROM v_lead_after.doctor THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'doctor', 'label', 'Doctor', 'from', v_lead_before.doctor, 'to', v_lead_after.doctor
    ));
  END IF;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name, actor_role
  ) VALUES (
    'patient_lead', p_lead_id, v_lead_after.lead_code, 'Lead Edited',
    format('Updated lead %s.', v_lead_after.lead_code),
    v_changes, v_uid, v_email, v_name, public.current_staff_role()
  );

  SELECT to_jsonb(v) INTO v_full_row FROM public.v_patient_leads_full v WHERE v.id = p_lead_id;
  RETURN v_full_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_consultation_tx(
  p_consultation_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_email      text;
  v_name       text;
  v_before     public.consultations%ROWTYPE;
  v_pat_before public.patients%ROWTYPE;
  v_after      public.consultations%ROWTYPE;
  v_changes    jsonb := '[]'::jsonb;
  v_phone      varchar(10);
  v_alt_phone  varchar(10);
  v_dob        date;
  v_full_con   jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles WHERE id = v_uid;

  SELECT * INTO v_before FROM public.consultations WHERE id = p_consultation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation record not found.';
  END IF;
  SELECT * INTO v_pat_before FROM public.patients WHERE id = v_before.patient_id FOR UPDATE;

  v_phone     := public.normalize_indian_phone(p_payload->>'phone');
  v_alt_phone := public.normalize_indian_phone(p_payload->>'alternatePhone');
  v_dob       := NULLIF(trim(COALESCE(p_payload->>'dateOfBirth', '')), '')::date;

  UPDATE public.patients
  SET
    full_name       = trim(COALESCE(NULLIF(p_payload->>'name', ''), v_pat_before.full_name)),
    date_of_birth   = v_dob,
    gender          = NULLIF(trim(COALESCE(p_payload->>'gender', '')), ''),
    native_place    = NULLIF(trim(COALESCE(p_payload->>'nativePlace', '')), ''),
    phone           = COALESCE(v_phone, v_pat_before.phone),
    alternate_phone = v_alt_phone,
    email           = NULLIF(trim(COALESCE(p_payload->>'email', '')), ''),
    updated_by      = v_uid
  WHERE id = v_pat_before.id;

  UPDATE public.consultations
  SET
    source_channel    = COALESCE(NULLIF(trim(p_payload->>'sourceChannel'), ''), v_before.source_channel),
    doctor            = COALESCE(NULLIF(trim(p_payload->>'doctor'), ''), v_before.doctor),
    consultation_type = COALESCE(NULLIF(trim(p_payload->>'consultationType'), ''), v_before.consultation_type),
    consultation_date = COALESCE(NULLIF(trim(p_payload->>'consultationDate'), '')::date, v_before.consultation_date),
    time_slot         = COALESCE(NULLIF(trim(p_payload->>'timeSlot'), ''), v_before.time_slot),
    chief_complaint   = COALESCE(NULLIF(trim(p_payload->>'condition'), ''), v_before.chief_complaint),
    status            = COALESCE(NULLIF(trim(p_payload->>'status'), ''), v_before.status),
    notes             = NULLIF(trim(COALESCE(p_payload->>'notes', '')), ''),
    updated_by        = v_uid,
    updated_by_email  = v_email,
    updated_by_name   = v_name
  WHERE id = p_consultation_id
  RETURNING * INTO v_after;

  IF v_pat_before.date_of_birth IS DISTINCT FROM v_dob THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'dateOfBirth', 'label', 'Date of Birth',
      'from', COALESCE(v_pat_before.date_of_birth::text, 'Empty'),
      'to', COALESCE(v_dob::text, 'Empty')
    ));
  END IF;
  IF v_before.doctor IS DISTINCT FROM v_after.doctor THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'doctor', 'label', 'Consulting Doctor', 'from', v_before.doctor, 'to', v_after.doctor
    ));
  END IF;
  IF v_before.consultation_date IS DISTINCT FROM v_after.consultation_date THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'consultationDate', 'label', 'Consultation Date',
      'from', v_before.consultation_date::text, 'to', v_after.consultation_date::text
    ));
  END IF;
  IF v_before.status IS DISTINCT FROM v_after.status THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'status', 'label', 'Consultation Status', 'from', v_before.status, 'to', v_after.status
    ));
  END IF;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name, actor_role
  ) VALUES (
    'consultation', p_consultation_id, v_after.consultation_code, 'Consultation Edited',
    format('Updated consultation %s.', v_after.consultation_code),
    v_changes, v_uid, v_email, v_name, public.current_staff_role()
  );

  SELECT to_jsonb(vc) INTO v_full_con FROM public.v_consultations_full vc WHERE vc.id = p_consultation_id;
  RETURN v_full_con;
END;
$$;


-- 3. Expand record_audit_logs for Login events + role-scoped RLS
ALTER TABLE public.record_audit_logs
  ADD COLUMN IF NOT EXISTS actor_role text NULL;

ALTER TABLE public.record_audit_logs
  DROP CONSTRAINT IF EXISTS record_audit_logs_entity_type_check;

ALTER TABLE public.record_audit_logs
  ADD CONSTRAINT record_audit_logs_entity_type_check
  CHECK (entity_type IN ('patient_lead', 'consultation', 'staff_profile', 'auth_session'));

ALTER TABLE public.record_audit_logs
  DROP CONSTRAINT IF EXISTS record_audit_logs_action_check;

ALTER TABLE public.record_audit_logs
  ADD CONSTRAINT record_audit_logs_action_check
  CHECK (action IN (
    'Lead Created',
    'Lead Edited',
    'Status Changed',
    'Follow-Up Logged',
    'Lead Deleted',
    'Consultation Created',
    'Consultation Edited',
    'Consultation Deleted',
    'Staff Created',
    'Staff Updated',
    'Permissions Updated',
    'Admin Login'
  ));

CREATE INDEX IF NOT EXISTS idx_audit_actor_role_created
  ON public.record_audit_logs (actor_role, created_at DESC);

-- Role-scoped Audit Log visibility:
--   super_admin -> ALL logs
--   admin -> ALL except super_admin logs
--   senior / junior -> ONLY their own logs
DROP POLICY IF EXISTS "audit_select" ON public.record_audit_logs;
CREATE POLICY "audit_select"
  ON public.record_audit_logs FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND COALESCE(actor_role, '') <> 'super_admin')
    OR (public.current_staff_role() IS NOT NULL AND actor_id = auth.uid())
  );
