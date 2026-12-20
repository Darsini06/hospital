-- ============================================================================
-- Dr. Abdul Physiotherapy Clinic — Transactional RPC Functions (Supabase)
-- Target: PostgreSQL 15+ (Supabase)
-- ============================================================================

-- 1. IAM Login Context Helper (Returns profile, effective permission codes, updates last_login_at)
CREATE OR REPLACE FUNCTION public.get_my_iam_context()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_profile public.staff_profiles%ROWTYPE;
  v_perms   text[];
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated.';
  END IF;

  SELECT * INTO v_profile
  FROM public.staff_profiles
  WHERE id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No clinic staff profile found for this login.';
  END IF;

  IF NOT v_profile.is_active THEN
    RAISE EXCEPTION 'Your staff account is inactive. Contact SuperAdmin.';
  END IF;

  UPDATE public.staff_profiles
  SET last_login_at = now()
  WHERE id = v_uid;

  IF v_profile.role = 'super_admin' THEN
    SELECT array_agg(code ORDER BY perm_code) INTO v_perms FROM public.permissions;
  ELSE
    SELECT COALESCE(array_agg(permission_code ORDER BY permission_code), ARRAY[]::text[])
    INTO v_perms
    FROM public.staff_permissions
    WHERE staff_id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'profile', jsonb_build_object(
      'id', v_profile.id,
      'staff_code', v_profile.staff_code,
      'email', v_profile.email,
      'full_name', v_profile.full_name,
      'role', v_profile.role,
      'is_active', v_profile.is_active,
      'last_login_at', now()
    ),
    'permissions', COALESCE(to_jsonb(v_perms), '[]'::jsonb)
  );
END;
$$;


-- 2. Normalize Indian 10-digit Phone Helper
CREATE OR REPLACE FUNCTION public.normalize_indian_phone(p_raw text)
RETURNS varchar(10)
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_digits text;
BEGIN
  v_digits := regexp_replace(COALESCE(p_raw, ''), '\D', '', 'g');
  IF v_digits = '' THEN
    RETURN NULL;
  END IF;
  IF length(v_digits) > 10 AND (v_digits LIKE '91%' OR v_digits LIKE '0%') THEN
    v_digits := right(v_digits, 10);
  END IF;
  RETURN v_digits::varchar(10);
END;
$$;


-- 3. Upsert Normalized Patient Record (Internal Helper)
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
  v_age        smallint;
  v_gender     text;
  v_place      text;
  v_email      text;
BEGIN
  v_phone     := public.normalize_indian_phone(p_payload->>'phone');
  v_alt_phone := public.normalize_indian_phone(p_payload->>'alternatePhone');
  v_age       := NULLIF(trim(COALESCE(p_payload->>'age', '')), '')::smallint;
  v_gender    := NULLIF(trim(COALESCE(p_payload->>'gender', '')), '');
  v_place     := NULLIF(trim(COALESCE(p_payload->>'nativePlace', '')), '');
  v_email     := NULLIF(trim(COALESCE(p_payload->>'email', '')), '');

  SELECT id INTO v_patient_id
  FROM public.patients
  WHERE phone = v_phone;

  IF FOUND THEN
    UPDATE public.patients
    SET
      full_name       = COALESCE(NULLIF(trim(p_payload->>'name'), ''), full_name),
      age             = COALESCE(v_age, age),
      gender          = COALESCE(v_gender, gender),
      native_place    = COALESCE(v_place, native_place),
      alternate_phone = COALESCE(v_alt_phone, alternate_phone),
      email           = COALESCE(v_email, email),
      updated_by      = p_actor_id
    WHERE id = v_patient_id;
    RETURN v_patient_id;
  END IF;

  INSERT INTO public.patients (
    full_name, age, gender, native_place, phone, alternate_phone, email, created_by, updated_by
  ) VALUES (
    trim(p_payload->>'name'),
    v_age,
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


-- 4. Create Patient Lead + Initial Follow-Up + Audit Log (Single ACID Transaction)
CREATE OR REPLACE FUNCTION public.create_patient_lead_tx(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_email      text;
  v_name       text;
  v_patient_id uuid;
  v_lead       public.patient_leads%ROWTYPE;
  v_full_row   jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles
  WHERE id = v_uid;

  v_patient_id := public._upsert_patient_for_actor(p_payload, v_uid);

  INSERT INTO public.patient_leads (
    patient_id, source_channel, lead_status, priority, lead_date,
    next_follow_up_date, next_follow_up_time, next_follow_up_notes,
    condition_interest, inquiry_type, doctor, assigned_by, estimated_value, notes,
    created_by, created_by_email, created_by_name,
    updated_by, updated_by_email, updated_by_name
  ) VALUES (
    v_patient_id,
    COALESCE(NULLIF(trim(p_payload->>'sourceChannel'), ''), 'Call'),
    COALESCE(NULLIF(trim(p_payload->>'leadStatus'), ''), 'NEW_LEAD'),
    COALESCE(NULLIF(trim(p_payload->>'priority'), ''), 'Medium'),
    COALESCE(NULLIF(trim(p_payload->>'leadDate'), '')::date, CURRENT_DATE),
    NULLIF(trim(COALESCE(p_payload->>'followUpDate', '')), '')::date,
    NULLIF(trim(COALESCE(p_payload->>'followUpTime', '')), ''),
    NULLIF(trim(COALESCE(p_payload->>'followUpNotes', '')), ''),
    NULLIF(trim(COALESCE(p_payload->>'condition', '')), ''),
    COALESCE(NULLIF(trim(p_payload->>'inquiryType'), ''), 'Clinic Visit'),
    COALESCE(NULLIF(trim(p_payload->>'doctor'), ''), 'Dr. Abdul Cader'),
    COALESCE(NULLIF(trim(p_payload->>'assignedTo'), ''), 'Front Desk'),
    NULLIF(trim(COALESCE(p_payload->>'estimatedValue', '')), ''),
    NULLIF(trim(COALESCE(p_payload->>'notes', '')), ''),
    v_uid, v_email, v_name,
    v_uid, v_email, v_name
  )
  RETURNING * INTO v_lead;

  INSERT INTO public.lead_follow_ups (
    lead_id, follow_up_date, contacted_channel, outcome_note, resulting_status,
    next_follow_up_date, next_follow_up_time, logged_by, logged_by_email, logged_by_name
  ) VALUES (
    v_lead.id,
    v_lead.lead_date,
    v_lead.source_channel,
    COALESCE(NULLIF(trim(v_lead.next_follow_up_notes), ''), NULLIF(trim(v_lead.notes), ''), 'Lead added via ' || v_lead.source_channel),
    v_lead.lead_status,
    v_lead.next_follow_up_date,
    v_lead.next_follow_up_time,
    v_uid, v_email, v_name
  );

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name
  ) VALUES (
    'patient_lead',
    v_lead.id,
    v_lead.lead_code,
    'Lead Created',
    format('Lead %s created via %s.', v_lead.lead_code, v_lead.source_channel),
    '[]'::jsonb,
    v_uid, v_email, v_name
  );

  SELECT to_jsonb(v) INTO v_full_row
  FROM public.v_patient_leads_full v
  WHERE v.id = v_lead.id;

  RETURN v_full_row;
END;
$$;


-- 5. Log Follow-Up & Update Lead Status (Single ACID Transaction)
CREATE OR REPLACE FUNCTION public.log_lead_followup_tx(
  p_lead_id uuid,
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
  v_before     public.patient_leads%ROWTYPE;
  v_after      public.patient_leads%ROWTYPE;
  v_changes    jsonb := '[]'::jsonb;
  v_note       text;
  v_channel    text;
  v_new_status text;
  v_next_date  date;
  v_next_time  text;
  v_full_row   jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles
  WHERE id = v_uid;

  SELECT * INTO v_before FROM public.patient_leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient lead not found.';
  END IF;

  v_note       := trim(COALESCE(p_payload->>'note', ''));
  v_channel    := COALESCE(NULLIF(trim(p_payload->>'channel'), ''), v_before.source_channel);
  v_new_status := COALESCE(NULLIF(trim(p_payload->>'newStatus'), ''), v_before.lead_status);
  v_next_date  := CASE WHEN p_payload ? 'nextFollowUpDate'
                       THEN NULLIF(trim(COALESCE(p_payload->>'nextFollowUpDate', '')), '')::date
                       ELSE v_before.next_follow_up_date END;
  v_next_time  := CASE WHEN p_payload ? 'nextFollowUpTime'
                       THEN NULLIF(trim(COALESCE(p_payload->>'nextFollowUpTime', '')), '')
                       ELSE v_before.next_follow_up_time END;

  INSERT INTO public.lead_follow_ups (
    lead_id, follow_up_date, contacted_channel, outcome_note, resulting_status,
    next_follow_up_date, next_follow_up_time, logged_by, logged_by_email, logged_by_name
  ) VALUES (
    p_lead_id, CURRENT_DATE, v_channel, v_note, v_new_status,
    v_next_date, v_next_time, v_uid, v_email, v_name
  );

  UPDATE public.patient_leads
  SET
    lead_status          = v_new_status,
    next_follow_up_date  = v_next_date,
    next_follow_up_time  = v_next_time,
    next_follow_up_notes = v_note,
    updated_by           = v_uid,
    updated_by_email     = v_email,
    updated_by_name      = v_name
  WHERE id = p_lead_id
  RETURNING * INTO v_after;

  IF v_before.lead_status IS DISTINCT FROM v_after.lead_status THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'leadStatus', 'label', 'Lead Status',
      'from', v_before.lead_status, 'to', v_after.lead_status
    ));
  END IF;
  IF v_before.next_follow_up_date IS DISTINCT FROM v_after.next_follow_up_date THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'followUpDate', 'label', 'Follow-Up Date',
      'from', COALESCE(v_before.next_follow_up_date::text, 'Empty'),
      'to',   COALESCE(v_after.next_follow_up_date::text, 'Empty')
    ));
  END IF;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name
  ) VALUES (
    'patient_lead', p_lead_id, v_after.lead_code, 'Follow-Up Logged',
    format('%s: %s', v_channel, v_note),
    v_changes, v_uid, v_email, v_name
  );

  SELECT to_jsonb(v) INTO v_full_row FROM public.v_patient_leads_full v WHERE v.id = p_lead_id;
  RETURN v_full_row;
END;
$$;


-- 6. Book Consultation From Lead (Single ACID Transaction)
CREATE OR REPLACE FUNCTION public.book_consultation_from_lead_tx(
  p_lead_id uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_email    text;
  v_name     text;
  v_lead     public.patient_leads%ROWTYPE;
  v_consult  public.consultations%ROWTYPE;
  v_full_con jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles
  WHERE id = v_uid;

  SELECT * INTO v_lead FROM public.patient_leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient lead not found.';
  END IF;

  UPDATE public.patient_leads
  SET
    lead_status        = 'CONSULTATION_BOOKED',
    doctor             = COALESCE(NULLIF(trim(p_payload->>'doctor'), ''), v_lead.doctor),
    condition_interest = COALESCE(NULLIF(trim(p_payload->>'condition'), ''), v_lead.condition_interest),
    updated_by         = v_uid,
    updated_by_email   = v_email,
    updated_by_name    = v_name
  WHERE id = p_lead_id;

  INSERT INTO public.consultations (
    patient_id, lead_id, source_channel, doctor, consultation_type,
    consultation_date, time_slot, chief_complaint, status, notes,
    created_by, created_by_email, created_by_name,
    updated_by, updated_by_email, updated_by_name
  ) VALUES (
    v_lead.patient_id,
    v_lead.id,
    v_lead.source_channel,
    COALESCE(NULLIF(trim(p_payload->>'doctor'), ''), v_lead.doctor),
    COALESCE(NULLIF(trim(p_payload->>'consultationType'), ''), 'In-Clinic Consultation'),
    (p_payload->>'consultationDate')::date,
    trim(p_payload->>'timeSlot'),
    COALESCE(NULLIF(trim(p_payload->>'condition'), ''), v_lead.condition_interest, 'Doctor Consultation'),
    'SCHEDULED',
    NULLIF(trim(COALESCE(p_payload->>'notes', '')), ''),
    v_uid, v_email, v_name,
    v_uid, v_email, v_name
  )
  ON CONFLICT (lead_id) WHERE lead_id IS NOT NULL
  DO UPDATE SET
    doctor            = EXCLUDED.doctor,
    consultation_type = EXCLUDED.consultation_type,
    consultation_date = EXCLUDED.consultation_date,
    time_slot         = EXCLUDED.time_slot,
    chief_complaint   = EXCLUDED.chief_complaint,
    notes             = COALESCE(EXCLUDED.notes, public.consultations.notes),
    updated_by        = v_uid,
    updated_by_email  = v_email,
    updated_by_name   = v_name
  RETURNING * INTO v_consult;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name
  ) VALUES
    ('patient_lead', v_lead.id, v_lead.lead_code, 'Status Changed',
     format('Moved to Consultation (%s).', v_consult.consultation_code),
     jsonb_build_array(jsonb_build_object('field', 'leadStatus', 'label', 'Lead Status', 'from', v_lead.lead_status, 'to', 'CONSULTATION_BOOKED')),
     v_uid, v_email, v_name),
    ('consultation', v_consult.id, v_consult.consultation_code, 'Consultation Created',
     format('Consultation %s scheduled from %s.', v_consult.consultation_code, v_lead.lead_code),
     '[]'::jsonb, v_uid, v_email, v_name);

  SELECT to_jsonb(vc) INTO v_full_con FROM public.v_consultations_full vc WHERE vc.id = v_consult.id;
  RETURN v_full_con;
END;
$$;


-- 7. Update Patient Lead + Patient Demographics + Audit Diffs (Single ACID Transaction)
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
  v_full_row    jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles
  WHERE id = v_uid;

  SELECT * INTO v_lead_before FROM public.patient_leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Patient lead not found.';
  END IF;

  SELECT * INTO v_pat_before FROM public.patients WHERE id = v_lead_before.patient_id FOR UPDATE;

  v_phone     := public.normalize_indian_phone(p_payload->>'phone');
  v_alt_phone := public.normalize_indian_phone(p_payload->>'alternatePhone');

  UPDATE public.patients
  SET
    full_name       = trim(COALESCE(NULLIF(p_payload->>'name', ''), v_pat_before.full_name)),
    age             = NULLIF(trim(COALESCE(p_payload->>'age', '')), '')::smallint,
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
  IF v_lead_before.next_follow_up_date IS DISTINCT FROM v_lead_after.next_follow_up_date THEN
    v_changes := v_changes || jsonb_build_array(jsonb_build_object(
      'field', 'followUpDate', 'label', 'Follow-Up Date',
      'from', COALESCE(v_lead_before.next_follow_up_date::text, 'Empty'),
      'to', COALESCE(v_lead_after.next_follow_up_date::text, 'Empty')
    ));
  END IF;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name
  ) VALUES (
    'patient_lead', p_lead_id, v_lead_after.lead_code, 'Lead Edited',
    format('Updated lead %s.', v_lead_after.lead_code),
    v_changes, v_uid, v_email, v_name
  );

  SELECT to_jsonb(v) INTO v_full_row FROM public.v_patient_leads_full v WHERE v.id = p_lead_id;
  RETURN v_full_row;
END;
$$;


-- 8. Create Direct Consultation + Patient + Audit Log (Single ACID Transaction)
CREATE OR REPLACE FUNCTION public.create_direct_consultation_tx(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_uid        uuid := auth.uid();
  v_email      text;
  v_name       text;
  v_patient_id uuid;
  v_consult    public.consultations%ROWTYPE;
  v_full_con   jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles
  WHERE id = v_uid;

  v_patient_id := public._upsert_patient_for_actor(p_payload, v_uid);

  INSERT INTO public.consultations (
    patient_id, lead_id, source_channel, doctor, consultation_type,
    consultation_date, time_slot, chief_complaint, status, notes,
    created_by, created_by_email, created_by_name,
    updated_by, updated_by_email, updated_by_name
  ) VALUES (
    v_patient_id,
    NULL,
    COALESCE(NULLIF(trim(p_payload->>'sourceChannel'), ''), 'Call'),
    COALESCE(NULLIF(trim(p_payload->>'doctor'), ''), 'Dr. Abdul Cader'),
    COALESCE(NULLIF(trim(p_payload->>'consultationType'), ''), 'In-Clinic Consultation'),
    (p_payload->>'consultationDate')::date,
    trim(p_payload->>'timeSlot'),
    trim(p_payload->>'condition'),
    COALESCE(NULLIF(trim(p_payload->>'status'), ''), 'SCHEDULED'),
    NULLIF(trim(COALESCE(p_payload->>'notes', '')), ''),
    v_uid, v_email, v_name,
    v_uid, v_email, v_name
  )
  RETURNING * INTO v_consult;

  INSERT INTO public.record_audit_logs (
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name
  ) VALUES (
    'consultation', v_consult.id, v_consult.consultation_code, 'Consultation Created',
    format('Consultation %s added directly (%s).', v_consult.consultation_code, v_consult.doctor),
    '[]'::jsonb, v_uid, v_email, v_name
  );

  SELECT to_jsonb(vc) INTO v_full_con FROM public.v_consultations_full vc WHERE vc.id = v_consult.id;
  RETURN v_full_con;
END;
$$;


-- 9. Update Consultation + Patient Demographics + Audit Diffs (Single ACID Transaction)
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
  v_full_con   jsonb;
BEGIN
  SELECT email, COALESCE(NULLIF(trim(p_payload->>'actorName'), ''), full_name)
  INTO v_email, v_name
  FROM public.staff_profiles
  WHERE id = v_uid;

  SELECT * INTO v_before FROM public.consultations WHERE id = p_consultation_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation record not found.';
  END IF;

  SELECT * INTO v_pat_before FROM public.patients WHERE id = v_before.patient_id FOR UPDATE;

  v_phone     := public.normalize_indian_phone(p_payload->>'phone');
  v_alt_phone := public.normalize_indian_phone(p_payload->>'alternatePhone');

  UPDATE public.patients
  SET
    full_name       = trim(COALESCE(NULLIF(p_payload->>'name', ''), v_pat_before.full_name)),
    age             = NULLIF(trim(COALESCE(p_payload->>'age', '')), '')::smallint,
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
    entity_type, entity_id, entity_code, action, summary, changes, actor_id, actor_email, actor_name
  ) VALUES (
    'consultation', p_consultation_id, v_after.consultation_code, 'Consultation Edited',
    format('Updated consultation %s.', v_after.consultation_code),
    v_changes, v_uid, v_email, v_name
  );

  SELECT to_jsonb(vc) INTO v_full_con FROM public.v_consultations_full vc WHERE vc.id = p_consultation_id;
  RETURN v_full_con;
END;
$$;
