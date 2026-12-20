import assert from "node:assert/strict";
import test from "node:test";
import {
  buildHierarchyProfile,
  canActOnApprovalStep,
  resolveApprovalChain,
  resolveDeletionApprovalChain,
  resolvePromotionApprovalChain
} from "../utils/hierarchy";
import { buildPaginatedResponse, parsePagination } from "../utils/pagination";
import {
  computeEffectivePermissions,
  hasEffectivePagePermission,
  hasPermission,
  mapRoleCodeToActor
} from "../utils/rbac";
import { buildSessionDates } from "../utils/schedule";

test("computeEffectivePermissions applies (role + extra) - revoked accurately", () => {
  const rolePerms = {
    patients: ["view"],
    opd: ["view", "vitals"],
    ipd: ["view", "care_log"]
  };
  const extraPerms = {
    billing: ["view"],
    patients: ["edit"]
  };
  const revokedPerms = {
    opd: ["vitals"]
  };

  const effective = computeEffectivePermissions(rolePerms, extraPerms, revokedPerms);

  assert.deepEqual(effective.patients?.sort(), ["edit", "view"]);
  assert.deepEqual(effective.billing, ["view"]);
  assert.deepEqual(effective.opd, ["view"]);
  assert.equal(hasPermission(effective, "billing", "view"), true);
  assert.equal(hasPermission(effective, "opd", "vitals"), false);
});

test("hasPermission grants wildcard access for Super Admin", () => {
  const effective = computeEffectivePermissions({ all: ["*"] }, {}, {});
  assert.equal(hasPermission(effective, "finance", "manage"), true);
  assert.equal(hasPermission(effective, "hr", "payroll"), true);
});

test("mapRoleCodeToActor maps role codes cleanly", () => {
  assert.equal(mapRoleCodeToActor("SUPER_ADMIN"), "Admin");
  assert.equal(mapRoleCodeToActor("BILLING_STAFF"), "Biller");
  assert.equal(mapRoleCodeToActor("WATCHMAN"), "Watchman");
});

test("parsePagination and buildPaginatedResponse enforce bounds", () => {
  const pg = parsePagination({ page: "2", pageSize: "25", search: "  Ramesh " });
  assert.equal(pg.page, 2);
  assert.equal(pg.pageSize, 25);
  assert.equal(pg.skip, 25);
  assert.equal(pg.search, "Ramesh");

  const res = buildPaginatedResponse(["a", "b"], 52, pg);
  assert.equal(res.totalPages, 3);
  assert.equal(res.total, 52);
});

test("buildSessionDates spaces sessions by gapDays and optionally skips Sundays", () => {
  // 2026-12-12 is Saturday. Gap=1 with skipSundays moves Session #2 from Sun Dec 13 -> Mon Dec 14
  const skipSunDates = buildSessionDates("2026-12-12", 3, 1, true).map((d) =>
    d.toISOString().slice(0, 10)
  );
  assert.deepEqual(skipSunDates, ["2026-12-12", "2026-12-14", "2026-12-15"]);

  // Gap=2 without Sunday skip: Sat Dec 12, Mon Dec 14, Wed Dec 16
  const altDates = buildSessionDates("2026-12-12", 3, 2, false).map((d) =>
    d.toISOString().slice(0, 10)
  );
  assert.deepEqual(altDates, ["2026-12-12", "2026-12-14", "2026-12-16"]);
});

test("doctor hierarchy routes Junior/Senior/Chief doctors through Medical Ops Manager -> Hospital Ops Manager", () => {
  const junior = buildHierarchyProfile({ roleCode: "DOCTOR", employeeType: "Doctor", designation: "Junior Doctor", departmentCode: "PHYSIO" });
  const senior = buildHierarchyProfile({ roleCode: "DOCTOR", employeeType: "Doctor", designation: "Senior Physiotherapist", departmentCode: "PHYSIO" });
  const chief = buildHierarchyProfile({ roleCode: "DOCTOR", employeeType: "Doctor", designation: "Chief Doctor", departmentCode: "ORTHO" });

  assert.equal(junior.tier, "DOCTOR_JUNIOR");
  assert.equal(senior.tier, "DOCTOR_SENIOR");
  assert.equal(chief.tier, "DOCTOR_CHIEF");
  assert.equal(chief.reportingToLabel, "Medical Operations Manager");

  const chain = resolveApprovalChain(chief.tier);
  assert.deepEqual(
    chain.map((s) => s.tier),
    ["MEDICAL_OPS_MANAGER", "HOSPITAL_OPS_MANAGER"]
  );
});

test("departmental hierarchy handles Watchman Supervisor and missing intermediate roles gracefully", () => {
  const watchmanChain = resolveApprovalChain("EMPLOYEE", { isWatchman: true, hasTeamLeader: true, hasManager: true });
  assert.deepEqual(
    watchmanChain.map((s) => s.tier),
    ["SUPERVISOR", "MANAGER"]
  );

  const escalated = resolveApprovalChain("EMPLOYEE", { hasTeamLeader: false, hasManager: false, hasDeptHead: true });
  assert.deepEqual(
    escalated.map((s) => s.tier),
    ["DEPT_HEAD"]
  );
});

test("hierarchy approval blocks self-approval and enforces audit log visibility", () => {
  const selfTry = canActOnApprovalStep({
    actorTier: "MANAGER",
    actorEmployeeId: "emp-1",
    actorDepartmentId: "dept-1",
    requesterEmployeeId: "emp-1",
    requesterDepartmentId: "dept-1",
    expectedStepTier: "MANAGER"
  });
  assert.equal(selfTry.allowed, false);

  const crossDept = canActOnApprovalStep({
    actorTier: "DEPT_HEAD",
    actorEmployeeId: "emp-2",
    actorDepartmentId: "dept-2",
    requesterEmployeeId: "emp-1",
    requesterDepartmentId: "dept-1",
    expectedStepTier: "MANAGER"
  });
  assert.equal(crossDept.allowed, false);

  const empAudit = hasEffectivePagePermission({ dashboard: ["view"] }, {}, "EMPLOYEE", "audit", "view");
  const tlAudit = hasEffectivePagePermission({ dashboard: ["view"] }, {}, "TEAM_LEADER", "audit", "view");
  const revokedTlAudit = hasEffectivePagePermission(
    { dashboard: ["view"] },
    { audit: ["view"] },
    "TEAM_LEADER",
    "audit",
    "view"
  );
  assert.equal(empAudit, false);
  assert.equal(tlAudit, true);
  assert.equal(revokedTlAudit, false);
});

test("deletion, promotion, and alternative approver rules work accurately", () => {
  const delDept = resolveDeletionApprovalChain("EMPLOYEE", "department");
  assert.deepEqual(delDept.map((s) => s.tier), ["DEPT_HEAD"]);

  const delExceptional = resolveDeletionApprovalChain("MANAGER", "exceptional");
  assert.deepEqual(delExceptional.map((s) => s.tier), ["HOSPITAL_ADMIN", "SUPER_ADMIN"]);

  const promoToTl = resolvePromotionApprovalChain("TO_TL");
  assert.deepEqual(promoToTl.map((s) => s.tier), ["MANAGER", "DEPT_HEAD", "HOSPITAL_ADMIN"]);

  const promoToHead = resolvePromotionApprovalChain("TO_DEPT_HEAD");
  assert.deepEqual(promoToHead.map((s) => s.tier), ["HOSPITAL_OPS_MANAGER", "HOSPITAL_ADMIN", "SUPER_ADMIN"]);

  // Alternative approver: Dept Head can step in for unavailable Manager within same department
  const altApprove = canActOnApprovalStep({
    actorTier: "DEPT_HEAD",
    actorEmployeeId: "head-1",
    actorDepartmentId: "dept-nurs",
    requesterEmployeeId: "nurse-1",
    requesterDepartmentId: "dept-nurs",
    expectedStepTier: "MANAGER"
  });
  assert.equal(altApprove.allowed, true);
  assert.equal(altApprove.isAlternativeApprover, true);

  // Hospital Admin cannot manage ERP roles/permissions (Super Admin responsibility)
  const adminProfile = buildHierarchyProfile({
    roleCode: "HOSPITAL_ADMIN",
    employeeType: "Admin",
    designation: "Hospital Administrator",
    departmentCode: "ADMIN"
  });
  assert.equal(adminProfile.canManageLogins, true);
  assert.equal(adminProfile.canManageRoles, false);
  assert.equal(
    hasEffectivePagePermission({ hr: ["view"] }, {}, "HOSPITAL_ADMIN", "permissions", "manage"),
    false
  );
});
