// Supabase Edge Function: manage-staff-user
// Handles hierarchical IAM user creation & permission updates:
//   - super_admin -> can create super_admin, admin, or junior_admin
//   - admin (with staff_iam.create_junior_admin) -> can create junior_admin with subset permissions ONLY
//   - junior_admin -> denied

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;

    const authHeader = req.headers.get('Authorization') ?? '';
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // 1. Verify caller session & active staff role
    const { data: callerAuth, error: authErr } = await userClient.auth.getUser();
    if (authErr || !callerAuth?.user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const callerId = callerAuth.user.id;
    const { data: callerProfile, error: profErr } = await adminClient
      .from('staff_profiles')
      .select('id, staff_code, email, full_name, role, is_active')
      .eq('id', callerId)
      .single();

    if (profErr || !callerProfile || !callerProfile.is_active) {
      return new Response(JSON.stringify({ error: 'Inactive or missing staff profile' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = await req.json();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.fullName || '').trim();
    const targetRole = String(body.role || 'junior_admin');
    const requestedPerms = Array.isArray(body.permissions) ? body.permissions : [];

    if (!email || !password || password.length < 6 || fullName.length < 2) {
      return new Response(
        JSON.stringify({ error: 'Valid email, password (min 6 chars), and full name are required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 2. Enforce IAM hierarchy & anti-escalation rules
    let grantedPerms: string[] = [];

    const allValidRoles = [
      'super_admin',
      'admin',
      'senior_patient_lead',
      'junior_patient_lead',
      'senior_consultation',
      'junior_consultation',
    ];

    if (callerProfile.role === 'super_admin') {
      if (!allValidRoles.includes(targetRole)) {
        return new Response(JSON.stringify({ error: 'Invalid target role.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      grantedPerms = targetRole === 'super_admin' ? [] : requestedPerms;
    } else if (callerProfile.role === 'admin') {
      if (!allValidRoles.includes(targetRole) || targetRole === 'super_admin') {
        return new Response(
          JSON.stringify({ error: 'Admin can create Admin, Senior, or Junior roles (not SuperAdmin).' }),
          { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const { data: catalogRows } = await adminClient
        .from('permissions')
        .select('code, is_super_admin_only');
      const superOnlySet = new Set(
        (catalogRows || []).filter((p) => p.is_super_admin_only).map((p) => p.code)
      );

      for (const p of requestedPerms) {
        if (superOnlySet.has(p)) {
          return new Response(
            JSON.stringify({ error: `Cannot grant SuperAdmin-only permission: ${p}` }),
            { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      }
      grantedPerms = requestedPerms;
    } else {
      return new Response(
        JSON.stringify({ error: 'Senior/Junior staff cannot create staff accounts.' }),
        { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // 3. Create Supabase Auth login user
    const { data: authCreated, error: createAuthErr } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, role: targetRole },
    });

    if (createAuthErr || !authCreated?.user) {
      return new Response(
        JSON.stringify({ error: createAuthErr?.message || 'Failed to create auth user.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const newUserId = authCreated.user.id;

    // 4. Insert staff_profiles (auto-generates ADM-100x staff_code)
    const { data: newProfile, error: insertProfErr } = await adminClient
      .from('staff_profiles')
      .insert({
        id: newUserId,
        email,
        full_name: fullName,
        role: targetRole,
        is_active: true,
        created_by: callerId,
        updated_by: callerId,
      })
      .select()
      .single();

    if (insertProfErr) {
      await adminClient.auth.admin.deleteUser(newUserId);
      return new Response(JSON.stringify({ error: insertProfErr.message }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // 5. Assign permissions (auto-generates GRN-100x grant_code per grant)
    if (grantedPerms.length > 0) {
      const permRows = grantedPerms.map((code) => ({
        staff_id: newUserId,
        permission_code: code,
        granted_by: callerId,
      }));
      const { error: permErr } = await adminClient.from('staff_permissions').insert(permRows);
      if (permErr) {
        return new Response(JSON.stringify({ error: permErr.message }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // 6. Audit Log (auto-generates AUD-100x audit_code)
    await adminClient.from('record_audit_logs').insert({
      entity_type: 'staff_profile',
      entity_id: newUserId,
      entity_code: newProfile.staff_code,
      action: 'Staff Created',
      summary: `Created ${targetRole} ${fullName} (${newProfile.staff_code}) with ${grantedPerms.length} permission(s).`,
      changes: [],
      actor_id: callerId,
      actor_email: callerProfile.email,
      actor_name: callerProfile.full_name,
      actor_role: callerProfile.role,
    });

    return new Response(JSON.stringify({ profile: newProfile, permissions: grantedPerms }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message || 'Server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
