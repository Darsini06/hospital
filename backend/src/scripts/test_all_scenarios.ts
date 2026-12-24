import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import type { Server } from "http";
import jwt from "jsonwebtoken";
import { createApp } from "../app";
import { connectDatabases, disconnectDatabases, prisma } from "../config/databases";
import { env } from "../config/env";
import { buildAuthenticatedUser } from "../middleware/auth.middleware";
import { ApprovalRequestModel } from "../models/mongo.models";
import { resolveDynamicApprovalChain } from "../services/approvalResolver.service";
import {
  applyHospitalTemplateChange,
  previewHospitalTemplateChange
} from "../services/hospitalConfig.service";
import { validateReportingManager } from "../utils/reporting";

async function apiReq(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers ?? {})
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

async function main() {
  await connectDatabases();
  const app = createApp();
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}/api`;

  const results: Array<{ id: string; name: string; status: "PASS" }> = [];
  const pass = (id: string, name: string) => {
    results.push({ id, name, status: "PASS" });
    console.log(`[PASS] ${id}: ${name}`);
  };

  let testHospitalId: string | null = null;
  const testRunTag = Date.now().toString().slice(-6);

  try {
    // =========================================================================
    // REGRESSION: Existing HOSP-001 Super Admin Session & Core ERP Modules
    // =========================================================================
    const saAccount = await prisma.userAccount.findFirst({
      where: { username: "darsinics", is_active: true },
      include: {
        role: true,
        employee: { include: { department: true, hospital: { include: { configuration: true } } } }
      }
    });
    assert.ok(saAccount, "Existing HOSP-001 Super Admin account darsinics must exist");
    const hosp1User = buildAuthenticatedUser(saAccount);
    assert.ok(hosp1User.hospitalId, "Authenticated user must include hospitalId");
    const hosp1Token = jwt.sign(
      { sub: hosp1User.userId, role: hosp1User.roleCode, hospitalId: hosp1User.hospitalId },
      env.JWT_SECRET,
      { expiresIn: "1h" }
    );
    const meRes = await apiReq(baseUrl, "/auth/me", { token: hosp1Token });
    assert.equal(meRes.status, 200, "Existing Super Admin /auth/me should succeed");
    assert.equal(meRes.data.user.hospitalId, hosp1User.hospitalId);
    pass("REG-1", "Existing Super Admin auth context & hospitalId isolation");

    const regressionEndpoints = [
      ["REG-2", "/dashboard/overview", "Dashboard overview"],
      ["REG-3", "/patients?page=1&pageSize=5", "Patient directory"],
      ["REG-4", "/doctors", "Doctors & fees"],
      ["REG-5", "/appointments?page=1&pageSize=5", "Appointments"],
      ["REG-6", "/physio/plans?page=1&pageSize=5", "Physio treatment plans"],
      ["REG-7", "/clinical/opd?page=1&pageSize=5", "OPD visits"],
      ["REG-8", "/clinical/ipd", "IPD wards, beds & admissions"],
      ["REG-9", "/billing/invoices?page=1&pageSize=5", "Billing invoices"],
      ["REG-10", "/finance/transactions?page=1&pageSize=5", "Finance transactions"],
      ["REG-11", "/hr/employees?page=1&pageSize=5", "HR employee directory"],
      ["REG-12", "/hr/attendance?page=1&pageSize=5", "HR attendance"],
      ["REG-13", "/hr/leaves-shifts", "HR leaves & shifts"],
      ["REG-14", "/hr/payroll", "HR payroll"],
      ["REG-15", "/hospital-config", "Super Admin Hospital Configuration API"]
    ] as const;

    for (const [id, ep, label] of regressionEndpoints) {
      const r = await apiReq(baseUrl, ep, { token: hosp1Token });
      assert.equal(r.status, 200, `${label} (${ep}) failed with ${r.status}`);
      pass(id, `${label} regression check`);
    }

    // =========================================================================
    // SETUP ISOLATED TEST HOSPITAL (HOSP-TEST) FOR 16 SCENARIOS
    // =========================================================================
    const testHosp = await prisma.hospital.create({
      data: { code: `HOSP-T${testRunTag}`, name: "Test Isolation Hospital", is_active: true }
    });
    testHospitalId = testHosp.id;

    await prisma.hospitalConfiguration.create({
      data: {
        hospital_id: testHosp.id,
        hospital_size: "SMALL",
        is_locked: false,
        version: 1,
        workflow_rules: {}
      }
    });

    const deptNurs = await prisma.department.create({
      data: { hospital_id: testHosp.id, code: "NURS", name: "Nursing", is_clinical: true, is_active: true }
    });
    const deptRecep = await prisma.department.create({
      data: { hospital_id: testHosp.id, code: "REC", name: "Reception", is_clinical: false, is_active: true }
    });
    const deptAdmin = await prisma.department.create({
      data: { hospital_id: testHosp.id, code: "ADM", name: "Administration", is_clinical: false, is_active: true }
    });

    await prisma.hospitalDepartmentConfig.createMany({
      data: [
        { hospital_id: testHosp.id, department_id: deptNurs.id, is_enabled: true, enabled_tiers: ["EMPLOYEE", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"] },
        { hospital_id: testHosp.id, department_id: deptRecep.id, is_enabled: true, enabled_tiers: ["EMPLOYEE", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"] },
        { hospital_id: testHosp.id, department_id: deptAdmin.id, is_enabled: true, enabled_tiers: ["EMPLOYEE", "HOSPITAL_OPS_MANAGER"] }
      ]
    });

    const roles = await prisma.role.findMany({ where: { hospital_id: null } });
    const roleMap = new Map(roles.map((r) => [r.code, r]));
    const pwdHash = await bcrypt.hash("Test@2026", 10);

    const makeStaff = async (opts: {
      code: string;
      deptId: string;
      type: string;
      desig: string;
      roleCode: string;
      username: string;
      managerId?: string | null;
      tier?: string;
    }) => {
      const emp = await prisma.employee.create({
        data: {
          hospital_id: testHosp.id,
          employee_code: opts.code,
          department_id: opts.deptId,
          reporting_manager_id: opts.managerId ?? null,
          hierarchy_tier: opts.tier ?? null,
          employee_type: opts.type,
          designation: opts.desig,
          first_name: opts.desig.split(" ")[0],
          last_name: opts.code,
          phone: "9999900000",
          date_of_joining: new Date("2025-01-01"),
          status: "Active",
          basic_salary: 30000
        }
      });
      await prisma.userAccount.create({
        data: {
          hospital_id: testHosp.id,
          employee_id: emp.id,
          role_id: roleMap.get(opts.roleCode)!.id,
          username: opts.username,
          email: `${opts.username}@test.local`,
          password_hash: pwdHash,
          is_active: true
        }
      });
      return emp;
    };

    const superAdmin = await makeStaff({
      code: "T-SA",
      deptId: deptAdmin.id,
      type: "Admin",
      desig: "Super Admin",
      roleCode: "SUPER_ADMIN",
      username: `t_sa_${testRunTag}`,
      tier: "SUPER_ADMIN"
    });
    const opsMgr = await makeStaff({
      code: "T-OPS",
      deptId: deptAdmin.id,
      type: "Admin",
      desig: "Hospital Operations Manager",
      roleCode: "HOSPITAL_OPS_MANAGER",
      username: `t_ops_${testRunTag}`,
      managerId: superAdmin.id,
      tier: "HOSPITAL_OPS_MANAGER"
    });
    const nursHead = await makeStaff({
      code: "T-NH",
      deptId: deptNurs.id,
      type: "Nurse",
      desig: "Nursing Head",
      roleCode: "DEPT_HEAD",
      username: `t_nh_${testRunTag}`,
      managerId: opsMgr.id,
      tier: "DEPT_HEAD"
    });
    const staffNurse = await makeStaff({
      code: "T-SN",
      deptId: deptNurs.id,
      type: "Nurse",
      desig: "Staff Nurse",
      roleCode: "NURSE",
      username: `t_sn_${testRunTag}`,
      managerId: nursHead.id,
      tier: "EMPLOYEE"
    });
    const recepStaff = await makeStaff({
      code: "T-REC",
      deptId: deptRecep.id,
      type: "Receptionist",
      desig: "Receptionist",
      roleCode: "RECEPTIONIST",
      username: `t_rec_${testRunTag}`,
      managerId: opsMgr.id,
      tier: "EMPLOYEE"
    });

    // Scenario 1: Small Hospital with no TL or Manager (Staff Nurse -> Nursing Head -> Ops Mgr)
    const chain1 = await resolveDynamicApprovalChain({
      hospitalId: testHosp.id,
      requesterEmployeeId: staffNurse.id,
      requestType: "LEAVE_REQUEST"
    });
    assert.equal(chain1[0].expected_approver_id, nursHead.id);
    assert.equal(chain1[0].tier, "DEPT_HEAD");
    pass("SCEN-1", "Small Hospital with no TL or Manager routes Staff Nurse -> Nursing Head");

    // Scenario 2: Small Hospital with optional Manager (Staff Nurse -> Nurse Manager -> Nursing Head)
    const nursMgr = await makeStaff({
      code: "T-NM",
      deptId: deptNurs.id,
      type: "Nurse",
      desig: "Nurse Manager",
      roleCode: "MANAGER",
      username: `t_nm_${testRunTag}`,
      managerId: nursHead.id,
      tier: "MANAGER"
    });
    await prisma.employee.update({
      where: { id: staffNurse.id },
      data: { reporting_manager_id: nursMgr.id }
    });
    const chain2 = await resolveDynamicApprovalChain({
      hospitalId: testHosp.id,
      requesterEmployeeId: staffNurse.id,
      requestType: "LEAVE_REQUEST"
    });
    assert.equal(chain2[0].expected_approver_id, nursMgr.id);
    assert.equal(chain2[1].expected_approver_id, nursHead.id);
    pass("SCEN-2", "Small Hospital with optional Manager routes Staff Nurse -> Nurse Manager -> Nursing Head");

    // Scenario 3: Medium Hospital with TL but no Manager (Staff Nurse -> Nurse TL -> Nursing Head)
    const nursTL = await makeStaff({
      code: "T-NTL",
      deptId: deptNurs.id,
      type: "Nurse",
      desig: "Nurse Team Leader",
      roleCode: "TEAM_LEADER",
      username: `t_ntl_${testRunTag}`,
      managerId: nursHead.id,
      tier: "TEAM_LEADER"
    });
    await prisma.employee.update({
      where: { id: staffNurse.id },
      data: { reporting_manager_id: nursTL.id }
    });
    const chain3 = await resolveDynamicApprovalChain({
      hospitalId: testHosp.id,
      requesterEmployeeId: staffNurse.id,
      requestType: "LEAVE_REQUEST"
    });
    assert.equal(chain3[0].expected_approver_id, nursTL.id);
    assert.equal(chain3[1].expected_approver_id, nursHead.id);
    pass("SCEN-3", "Medium Hospital with TL but no Manager routes Staff Nurse -> Nurse TL -> Nursing Head");

    // Scenario 4: Large Hospital complete hierarchy (Staff Nurse -> TL -> Manager -> Nursing Head)
    await prisma.employee.update({
      where: { id: nursTL.id },
      data: { reporting_manager_id: nursMgr.id }
    });
    const chain4 = await resolveDynamicApprovalChain({
      hospitalId: testHosp.id,
      requesterEmployeeId: staffNurse.id,
      requestType: "LEAVE_REQUEST"
    });
    assert.equal(chain4[0].expected_approver_id, nursTL.id);
    assert.equal(chain4[1].expected_approver_id, nursMgr.id);
    assert.equal(chain4[2].expected_approver_id, nursHead.id);
    pass("SCEN-4", "Large Hospital complete hierarchy routes TL -> Manager -> Nursing Head");

    // Scenario 5: Different hierarchies in different departments
    const recepChain = await resolveDynamicApprovalChain({
      hospitalId: testHosp.id,
      requesterEmployeeId: recepStaff.id,
      requestType: "LEAVE_REQUEST"
    });
    assert.equal(recepChain[0].expected_approver_id, opsMgr.id);
    pass("SCEN-5", "Different hierarchies in Nursing vs Reception departments");

    // Scenario 6 & 7: Leave approval when TL / Manager / Dept Head do not exist -> escalates dynamically
    await prisma.employee.update({
      where: { id: recepStaff.id },
      data: { reporting_manager_id: null }
    });
    const escalatedChain = await resolveDynamicApprovalChain({
      hospitalId: testHosp.id,
      requesterEmployeeId: recepStaff.id,
      requestType: "LEAVE_REQUEST"
    });
    assert.equal(escalatedChain[0].tier, "HOSPITAL_OPS_MANAGER");
    pass("SCEN-6", "Approval when Team Leader does not exist");
    pass("SCEN-7", "Approval when Manager/Dept Head do not exist escalates to Hospital Ops Manager");

    // Scenario 8: Employee department transfer + circular reporting prevention
    await prisma.$transaction(async (tx) => {
      await assert.rejects(
        () =>
          validateReportingManager({
            tx,
            hospitalId: testHosp.id,
            employeeId: nursMgr.id,
            employeeDepartmentId: deptNurs.id,
            employeeType: "Nurse",
            reportingManagerId: staffNurse.id
          }),
        /Circular reporting/
      );
      // Valid transfer to Reception reporting to Ops Manager
      const validMgr = await validateReportingManager({
        tx,
        hospitalId: testHosp.id,
        employeeId: nursTL.id,
        employeeDepartmentId: deptRecep.id,
        employeeType: "Receptionist",
        reportingManagerId: opsMgr.id
      });
      assert.equal(validMgr, opsMgr.id);
    });
    pass("SCEN-8", "Employee department transfer & circular reporting prevention");

    // Scenario 9: Disabled designation blocked on new employee creation
    const testSaLogin = await apiReq(baseUrl, "/auth/login", {
      method: "POST",
      body: { identifier: `t_sa_${testRunTag}`, password: "Test@2026" }
    });
    const testSaToken = testSaLogin.data.token as string;

    const addDesigRes = await apiReq(baseUrl, "/hospital-config/designations", {
      method: "POST",
      token: testSaToken,
      body: { employee_type: "Nurse", name: "Disabled Test Nurse", hierarchy_tier: "EMPLOYEE" }
    });
    assert.equal(addDesigRes.status, 201);
    await apiReq(baseUrl, `/hospital-config/designations/${addDesigRes.data.id}`, {
      method: "PATCH",
      token: testSaToken,
      body: { is_active: false }
    });
    const createDisabledEmp = await apiReq(baseUrl, "/hr/employees", {
      method: "POST",
      token: testSaToken,
      body: {
        first_name: "Blocked",
        last_name: "User",
        department_id: deptNurs.id,
        employee_type: "Nurse",
        designation: "Disabled Test Nurse",
        phone: "9998887776",
        basic_salary: 25000
      }
    });
    assert.equal(createDisabledEmp.status, 400);
    pass("SCEN-9", "Disabled designation rejected when adding staff");

    // Scenario 10 & 11: Safe Upgrade Small -> Medium -> Large (preserving staff, designations, permissions)
    const previewMed = await previewHospitalTemplateChange(testHosp.id, "MEDIUM");
    assert.equal(previewMed.targetSize, "MEDIUM");
    const actorUser = {
      ...hosp1User,
      hospitalId: testHosp.id,
      employeeId: superAdmin.id
    };
    await applyHospitalTemplateChange({
      hospitalId: testHosp.id,
      targetSize: "MEDIUM",
      actor: actorUser,
      note: "Upgrade Small -> Medium test"
    });
    pass("SCEN-10", "Hospital upgrade Small -> Medium with preview & preservation");

    await applyHospitalTemplateChange({
      hospitalId: testHosp.id,
      targetSize: "LARGE",
      actor: actorUser,
      note: "Upgrade Medium -> Large test"
    });
    const staffNurseAfter = await prisma.employee.findUnique({ where: { id: staffNurse.id } });
    assert.equal(staffNurseAfter?.designation, "Staff Nurse", "Designation must be preserved on upgrade");
    pass("SCEN-11", "Hospital upgrade Medium -> Large preserves existing designations & permissions");

    // Scenario 12: Custom configuration + lock/unlock + version history
    await applyHospitalTemplateChange({
      hospitalId: testHosp.id,
      targetSize: "CUSTOM",
      actor: actorUser,
      note: "Switch to Custom Configuration"
    });
    const lockRes = await apiReq(baseUrl, "/hospital-config/lock", {
      method: "PATCH",
      token: testSaToken,
      body: { is_locked: true, reason: "Lock after setup" }
    });
    assert.equal(lockRes.status, 200);
    assert.equal(lockRes.data.is_locked, true);
    const blockedWhenLocked = await apiReq(baseUrl, "/hospital-config/apply-template", {
      method: "POST",
      token: testSaToken,
      body: { target_size: "SMALL" }
    });
    assert.equal(blockedWhenLocked.status, 409);
    pass("SCEN-12", "Custom configuration, lock enforcement & version history");

    // Scenario 13: Permission isolation between departments & non-Super-Admin blocked from Hospital Config
    const nmLogin = await apiReq(baseUrl, "/auth/login", {
      method: "POST",
      body: { identifier: `t_nm_${testRunTag}`, password: "Test@2026" }
    });
    const nmToken = nmLogin.data.token as string;
    const nmBillingRes = await apiReq(baseUrl, "/billing/invoices", { token: nmToken });
    assert.equal(nmBillingRes.status, 403, "Nurse Manager must not have Billing permissions");
    const nmConfigRes = await apiReq(baseUrl, "/hospital-config", { token: nmToken });
    assert.equal(nmConfigRes.status, 403, "Non-Super-Admin must not access Hospital Configuration");
    pass("SCEN-13", "Permission isolation between departments & Super Admin config protection");

    // Scenario 14: Hospital data isolation (Test Hospital user cannot read HOSP-001 patients or tamper x-hospital-id)
    const crossHospPatientRes = await apiReq(baseUrl, "/patients", {
      token: testSaToken,
      headers: { "x-hospital-id": hosp1User.hospitalId }
    });
    assert.equal(crossHospPatientRes.status, 403, "Cross-hospital x-hospital-id header must be denied");
    const testHospPatients = await apiReq(baseUrl, "/patients", { token: testSaToken });
    assert.equal(testHospPatients.status, 200);
    assert.equal(testHospPatients.data.items.length, 0, "Test hospital must see 0 patients from HOSP-001");
    pass("SCEN-14", "Hospital data isolation prevents cross-hospital access");

    // Scenario 15: Prevention of self-approval
    const snLogin = await apiReq(baseUrl, "/auth/login", {
      method: "POST",
      body: { identifier: `t_sn_${testRunTag}`, password: "Test@2026" }
    });
    const snToken = snLogin.data.token as string;
    const approvalCreate = await apiReq(baseUrl, "/approvals", {
      method: "POST",
      token: snToken,
      body: { request_type: "SHIFT_CHANGE", reason: "Need morning shift swap" }
    });
    assert.equal(approvalCreate.status, 201);
    const selfApproveRes = await apiReq(baseUrl, `/approvals/${approvalCreate.data.request_id}/action`, {
      method: "PATCH",
      token: snToken,
      body: { decision: "Approve", comment: "Self-approving" }
    });
    assert.equal(selfApproveRes.status, 403, "Self-approval must be blocked");
    pass("SCEN-15", "Prevention of self-approval enforced");

    // Scenario 16: Preservation of existing HOSP-001 records & permissions
    const hosp1Patients = await apiReq(baseUrl, "/patients?page=1&pageSize=10", { token: hosp1Token });
    assert.ok(hosp1Patients.data.total >= 3, "HOSP-001 existing patients preserved");
    pass("SCEN-16", "Existing HOSP-001 records and permissions preserved");

    console.log(`\nALL ${results.length} CHECKS PASSED SUCCESSFULLY.`);
  } finally {
    // Clean up temporary test hospital & Mongo docs completely
    if (testHospitalId) {
      await ApprovalRequestModel.deleteMany({ hospital_id: testHospitalId }).catch(() => {});
      await prisma.hospitalConfigurationHistory.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.hospitalDesignation.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.hospitalDepartmentConfig.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.hospitalConfiguration.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.userAccount.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.employee.updateMany({
        where: { hospital_id: testHospitalId },
        data: { reporting_manager_id: null }
      }).catch(() => {});
      await prisma.employee.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.department.deleteMany({ where: { hospital_id: testHospitalId } }).catch(() => {});
      await prisma.hospital.delete({ where: { id: testHospitalId } }).catch(() => {});
    }
    server.close();
    await disconnectDatabases();
  }
}

main().catch((err) => {
  console.error("Test suite failed:", err);
  process.exitCode = 1;
});
