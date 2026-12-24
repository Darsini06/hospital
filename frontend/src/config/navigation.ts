export type PageId =
  | "dashboard"
  | "patients"
  | "patients-consultations"
  | "doctors"
  | "doctors-schedules"
  | "appointments"
  | "physio-treatments"
  | "physio"
  | "opd"
  | "ipd"
  | "ipd-logs"
  | "billing"
  | "billing-payments"
  | "finance"
  | "finance-accounts"
  | "hr"
  | "hr-permissions"
  | "hr-leaves"
  | "hr-payroll"
  | "my-salary-slips"
  | "hospital-config"
  | "audit-events"
  | "audit-notes"
  | "audit-logs";

export interface NavItem {
  id: PageId;
  label: string;
  perm: string;
  sub: string;
}

export interface NavGroup {
  id: string;
  title: string;
  items: NavItem[];
}

export const DASHBOARD_NAV: NavItem = {
  id: "dashboard",
  label: "Dashboard",
  perm: "dashboard",
  sub: "Role-Focused Overview, Today's Attendance & Quick Actions"
};

export function canAccessNavPage(
  id: PageId,
  perm: string,
  can: (moduleName: string, action?: string) => boolean,
  tier?: string
): boolean {
  if (id === "hospital-config") return tier === "SUPER_ADMIN";
  if (id === "my-salary-slips") return true;
  if (id.startsWith("audit")) return can("audit", "view");
  if (id === "hr-permissions") return can("permissions", "view") || can("hr", "view") || can("hr", "manage");
  return can(perm, "view");
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: "grp-patients",
    title: "Patient Management",
    items: [
      { id: "patients", label: "Patient Directory", perm: "patients", sub: "Register, Edit, Medical History, Search & Export" },
      { id: "patients-consultations", label: "Consultations", perm: "patients", sub: "Consultation Bookings, Slots, Fees, Status & Follow-Ups" }
    ]
  },
  {
    id: "grp-doctors",
    title: "Doctors & Appointments",
    items: [
      { id: "doctors", label: "Doctors & Fees", perm: "doctors", sub: "Profiles, Consultation Fees & Availability" },
      { id: "doctors-schedules", label: "Weekly Schedules & Leaves", perm: "doctors", sub: "OPD Clinic Hours, Rooms & Unavailability Blocks" },
      { id: "appointments", label: "Appointments & Tokens", perm: "appointments", sub: "Online / Walk-In Queue, Check-In & Start OPD" }
    ]
  },
  {
    id: "grp-physio",
    title: "Physiotherapy Clinic",
    items: [
      { id: "physio-treatments", label: "Treatment Names", perm: "physio", sub: "Add & Manage Clinic Physiotherapy Treatments" },
      { id: "physio", label: "Treatment Plans (Packages)", perm: "physio", sub: "Full-Package / Per-Session Plans, Attendance & Notes" }
    ]
  },
  {
    id: "grp-clinical",
    title: "OPD & IPD Care",
    items: [
      { id: "opd", label: "OPD Visits & Consults", perm: "opd", sub: "Walk-In Visits, Vitals History, Diagnosis & IPD Referrals" },
      { id: "ipd", label: "IPD Ward & Bed Map", perm: "ipd", sub: "IPD Admissions & Ward/Bed Occupancy Switcher" },
      { id: "ipd-logs", label: "10-Day Care Logs", perm: "ipd", sub: "Day-by-Day Shift Nursing Observations & Treatments" }
    ]
  },
  {
    id: "grp-billing",
    title: "Billing & Finance",
    items: [
      { id: "billing", label: "Invoices & Discounts", perm: "billing", sub: "Create Bills, Apply Discounts & Print Receipts" },
      { id: "billing-payments", label: "Payments & Refunds", perm: "billing", sub: "Payment Receipts & Refund Processing" },
      { id: "finance", label: "Transactions Ledger", perm: "finance", sub: "Clinic Income, Expense & Transfer Entries" },
      { id: "finance-accounts", label: "Chart of Accounts", perm: "finance", sub: "Assets, Income & Expense Account Buckets" }
    ]
  },
  {
    id: "grp-hr",
    title: "Staff & Access",
    items: [
      { id: "hr-permissions", label: "Staff & Login Access", perm: "permissions", sub: "Staff Directory, Login Accounts, Roles & Page-Level Access" },
      { id: "hospital-config", label: "Hospital Configuration", perm: "hospital_config", sub: "Hospital Size, Department Hierarchy, Reporting & Upgrades" },
      { id: "hr-leaves", label: "Leaves & Shift Roster", perm: "hr", sub: "Leave Approvals & Daily Shift Schedules" },
      { id: "hr-payroll", label: "Monthly Payroll", perm: "hr", sub: "Salary Breakdowns & Payroll CSV Export" },
      { id: "my-salary-slips", label: "My Salary Slips", perm: "dashboard", sub: "View & Print Your Monthly Salary Slips" }
    ]
  },
  {
    id: "grp-audit",
    title: "Audit & Activity",
    items: [
      { id: "audit-events", label: "Audit Trail", perm: "audit", sub: "Scoped Create, Update & Discount History (Read-Only)" },
      { id: "audit-notes", label: "Clinical Notes", perm: "audit", sub: "All Physio, Consultation & Nursing Notes" },
      { id: "audit-logs", label: "Activity & System Logs", perm: "audit", sub: "User Sign-In Activity & Clinic System Events" }
    ]
  }
];

export const ALL_NAV_ITEMS: NavItem[] = [
  DASHBOARD_NAV,
  ...NAV_GROUPS.flatMap((g) => g.items)
];
