-- ============================================================================
-- Migration 004:
--   1. Soft-delete columns + views filter + atomic soft-delete RPCs on
--      patient_leads and consultations (never hard-delete records from DB)
--   2. approval_requests table (REQ-1001...) for:
--      - Admin -> SuperAdmin staff creation approval queue
--      - Senior/Junior -> Admin/SuperAdmin change & action requests
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.approval_req_code_seq START WITH 1001 INCREMENT BY 1;

-- 1. Soft Delete columns on patient_leads & consultations
ALTER TABLE public.patient_leads
  ADD COLUMN IF NOT EXISTS is_deleted       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at       timestamptz NULL,
  ADD COLUMN IF NOT EXISTS deleted_by       uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_email text NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_name  text NULL;

ALTER TABLE public.consultations
  ADD COLUMN IF NOT EXISTS is_deleted       boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deleted_at       timestamptz NULL,
  ADD COLUMN IF NOT EXISTS deleted_by       uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_email text NULL,
  ADD COLUMN IF NOT EXISTS deleted_by_name  text NULL;

CREATE INDEX IF NOT EXISTS idx_leads_not_deleted
  ON public.patient_leads (is_deleted, created_at DESC)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_consultations_not_deleted
  ON public.consultations (is_deleted, consultation_date DESC)
  WHERE is_deleted = false;

-- Recreate active views excluding soft-deleted rows
CREATE OR REPLACE VIEW public.v_patient_leads_full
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
JOIN public.patients p ON p.id = l.patient_id
WHERE l.is_deleted = false;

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
LEFT JOIN public.patient_leads l ON l.id = c.lead_id
WHERE c.is_deleted = false;

-- Atomic Soft-Delete RPCs
CREATE OR REPLACE FUNCTION public.soft_delete_patient_lead_tx(p_lead_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_email text;
  v_name  text;
  v_lead  public.patient_leads%ROWTYPE;
BEGIN
  IF NOT public.has_permission('patient_leads.delete') THEN
    RAISE EXCEPTION 'Permission denied: patient_leads.delete is required.';
  END IF;

  SELECT email, full_name INTO v_email, v_name FROM public.staff_profiles WHERE id = v_uid;

  UPDATE public.patient_leads
  SET
    is_deleted       = true,
    deleted_at       = now(),
    deleted_by       = v_uid,
    deleted_by_email = v_email,
    deleted_by_name  = v_name,
    updated_by       = v_uid,
    updated_by_email = v_email,
    updated_by_name  = v_name
  WHERE id = p_lead_id AND is_deleted = false
  RETURNING * INTO v_lead;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient lead not found or already deleted.';
  END IF;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name, actor_role
  ) VALUES (
    'patient_lead', p_lead_id, v_lead.lead_code, 'Lead Deleted',
    format('Soft-deleted lead %s.', v_lead.lead_code),
    jsonb_build_array(jsonb_build_object('field', 'isDeleted', 'label', 'Record State', 'from', 'Active', 'to', 'Soft Deleted')),
    v_uid, v_email, v_name, public.current_staff_role()
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.soft_delete_consultation_tx(p_consultation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_email   text;
  v_name    text;
  v_consult public.consultations%ROWTYPE;
BEGIN
  IF NOT public.has_permission('consultations.delete') THEN
    RAISE EXCEPTION 'Permission denied: consultations.delete is required.';
  END IF;

  SELECT email, full_name INTO v_email, v_name FROM public.staff_profiles WHERE id = v_uid;

  UPDATE public.consultations
  SET
    is_deleted       = true,
    deleted_at       = now(),
    deleted_by       = v_uid,
    deleted_by_email = v_email,
    deleted_by_name  = v_name,
    updated_by       = v_uid,
    updated_by_email = v_email,
    updated_by_name  = v_name
  WHERE id = p_consultation_id AND is_deleted = false
  RETURNING * INTO v_consult;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation not found or already deleted.';
  END IF;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name, actor_role
  ) VALUES (
    'consultation', p_consultation_id, v_consult.consultation_code, 'Consultation Deleted',
    format('Soft-deleted consultation %s.', v_consult.consultation_code),
    jsonb_build_array(jsonb_build_object('field', 'isDeleted', 'label', 'Record State', 'from', 'Active', 'to', 'Soft Deleted')),
    v_uid, v_email, v_name, public.current_staff_role()
  );

  RETURN true;
END;
$$;


-- 2. Approval & Change Requests Table (REQ-1001...)
CREATE TABLE IF NOT EXISTS public.approval_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code        text NOT NULL UNIQUE
                        DEFAULT ('REQ-' || nextval('public.approval_req_code_seq')::text),
  request_category    text NOT NULL CHECK (request_category IN ('staff_creation', 'change_action')),
  request_type        text NOT NULL,
  status              text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  requested_by        uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  requested_by_email  text NOT NULL,
  requested_by_name   text NULL,
  requested_by_role   text NOT NULL,
  target_entity_type  text NULL,
  target_entity_id    uuid NULL,
  target_code         text NULL,
  payload             jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason              text NOT NULL CHECK (char_length(trim(reason)) >= 3),
  reviewed_by         uuid NULL REFERENCES public.staff_profiles(id) ON DELETE SET NULL,
  reviewed_by_email   text NULL,
  reviewed_by_name    text NULL,
  review_note         text NULL,
  reviewed_at         timestamptz NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status_cat
  ON public.approval_requests (status, request_category, created_at DESC);

DROP TRIGGER IF EXISTS trg_approval_requests_updated_at ON public.approval_requests;
CREATE TRIGGER trg_approval_requests_updated_at
  BEFORE UPDATE ON public.approval_requests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "approval_requests_select" ON public.approval_requests;
CREATE POLICY "approval_requests_select"
  ON public.approval_requests FOR SELECT TO authenticated
  USING (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND (request_category = 'change_action' OR requested_by = auth.uid()))
    OR requested_by = auth.uid()
  );

DROP POLICY IF EXISTS "approval_requests_insert" ON public.approval_requests;
CREATE POLICY "approval_requests_insert"
  ON public.approval_requests FOR INSERT TO authenticated
  WITH CHECK (
    public.current_staff_role() IS NOT NULL
    AND (
      request_category = 'change_action'
      OR (request_category = 'staff_creation' AND public.current_staff_role() IN ('admin', 'super_admin'))
    )
  );

DROP POLICY IF EXISTS "approval_requests_update" ON public.approval_requests;
CREATE POLICY "approval_requests_update"
  ON public.approval_requests FOR UPDATE TO authenticated
  USING (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND request_category = 'change_action')
  )
  WITH CHECK (
    public.is_super_admin()
    OR (public.current_staff_role() = 'admin' AND request_category = 'change_action')
  );

ALTER TABLE public.record_audit_logs
  DROP CONSTRAINT IF EXISTS record_audit_logs_entity_type_check;

ALTER TABLE public.record_audit_logs
  ADD CONSTRAINT record_audit_logs_entity_type_check
  CHECK (entity_type IN ('patient_lead', 'consultation', 'staff_profile', 'auth_session', 'approval_request'));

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
    'Staff Requested',
    'Staff Approved',
    'Staff Rejected',
    'Change Requested',
    'Change Approved',
    'Change Rejected',
    'Admin Login'
  ));
