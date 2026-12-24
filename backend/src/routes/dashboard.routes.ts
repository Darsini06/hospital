import { Router } from "express";
import mongoose from "mongoose";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { ApprovalRequestModel, AuditEventModel } from "../models/mongo.models";
import { asyncHandler } from "../utils/errors";
import { hasEffectivePagePermission } from "../utils/rbac";

const router = Router();

interface DashboardCountRow {
  total_patients: bigint;
  active_patients: bigint;
  active_appointments: bigint;
  total_plans: bigint;
  total_sessions: bigint;
  attended_sessions: bigint;
  active_ipd: bigint;
  total_beds: bigint;
  available_beds: bigint;
  total_income: string | number;
  total_expense: string | number;
}

interface DeptRevRow {
  id: string;
  name: string;
  amount: string | number;
}

router.get(
  "/overview",
  requirePermission("dashboard", "view"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayDate = new Date(todayStr);
    const tomorrowDate = new Date(todayDate.getTime() + 24 * 60 * 60 * 1000);
    const kind = user.hierarchy.dashboardKind;

    // 1. Always load the logged-in user's specific attendance (today + last 7 days)
    const [todayAttendance, recentMyAttendance, pendingApprovalRequests, pendingLeavesCount] =
      await Promise.all([
        prisma.employeeAttendance.findUnique({
          where: {
            employee_id_attendance_date: {
              employee_id: user.employeeId,
              attendance_date: todayDate
            }
          }
        }),
        prisma.employeeAttendance.findMany({
          where: { employee_id: user.employeeId },
          orderBy: { attendance_date: "desc" },
          take: 7
        }),
        mongoose.connection.readyState === 1
          ? ApprovalRequestModel.countDocuments({
              hospital_id: user.hospitalId,
              status: { $in: ["Pending", "Recommended"] },
              ...(user.hierarchy.rank >= 5
                ? {}
                : user.hierarchy.rank >= 2
                  ? { department_id: user.departmentId }
                  : { requester_employee_id: user.employeeId })
            })
          : Promise.resolve(0),
        prisma.leaveRequest.count({
          where: {
            hospital_id: user.hospitalId,
            status: "Pending",
            ...(user.hierarchy.rank >= 5
              ? {}
              : user.hierarchy.rank >= 2
                ? { employee: { department_id: user.departmentId } }
                : { employee_id: user.employeeId })
          }
        })
      ]);

    const myAttendance = {
      todayDate: todayStr,
      todayRecord: todayAttendance,
      recentRecords: recentMyAttendance
    };

    const canAudit = hasEffectivePagePermission(
      user.permissions,
      user.revokedPermissions,
      user.hierarchy.tier,
      "audit",
      "view"
    );

    // 2. Role-specific dashboard payloads
    if (kind === "billing") {
      const [invStats, pendingInvoices, recentPayments, recentRefunds] = await Promise.all([
        prisma.invoice.findMany({
          where: { hospital_id: user.hospitalId },
          select: {
            id: true,
            total_amount: true,
            paid_amount: true,
            refunded_amount: true,
            status: true,
            invoice_date: true
          }
        }),
        prisma.invoice.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId, status: { in: ["Issued", "Partially-Paid"] } },
          include: { patient: true },
          orderBy: { invoice_date: "desc" },
          take: 8
        }),
        prisma.payment.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId },
          include: { invoice: true, patient: true },
          orderBy: { payment_date: "desc" },
          take: 6
        }),
        prisma.refund.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId },
          include: { invoice: true, patient: true },
          orderBy: { created_at: "desc" },
          take: 5
        })
      ]);

      const activeInv = invStats.filter((i) => i.status !== "Cancelled");
      const totalBilled = activeInv.reduce((s, i) => s + Number(i.total_amount), 0);
      const totalCollected = activeInv.reduce((s, i) => s + Number(i.paid_amount), 0);
      const totalRefunded = activeInv.reduce((s, i) => s + Number(i.refunded_amount), 0);
      const pendingBalance = activeInv.reduce(
        (s, i) => s + Math.max(0, Number(i.total_amount) - Number(i.paid_amount) + Number(i.refunded_amount)),
        0
      );
      const todayBilled = activeInv
        .filter((i) => i.invoice_date >= todayDate && i.invoice_date < tomorrowDate)
        .reduce((s, i) => s + Number(i.total_amount), 0);

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
        kpis: {
          totalInvoices: activeInv.length,
          paidInvoices: activeInv.filter((i) => i.status === "Paid").length,
          unpaidCount: pendingInvoices.length,
          todayBilled,
          totalBilled,
          totalCollected,
          totalRefunded,
          pendingBalance
        },
        roleData: {
          pendingInvoices: pendingInvoices.map((inv) => ({
            ...inv,
            balance_amount: Number(
              (Number(inv.total_amount) - Number(inv.paid_amount) + Number(inv.refunded_amount)).toFixed(2)
            )
          })),
          recentPayments,
          recentRefunds
        }
      });
      return;
    }

    if (kind === "doctor" || kind === "medical_ops") {
      const doctorRec = await prisma.doctor.findFirst({ where: { hospital_id: user.hospitalId, employee_id: user.employeeId } });
      const apptWhere =
        kind === "doctor" && doctorRec
          ? { hospital_id: user.hospitalId, doctor_id: doctorRec.id, status: { not: "Cancelled" } }
          : { hospital_id: user.hospitalId, status: { not: "Cancelled" } };
      const planWhere =
        kind === "doctor" && doctorRec ? { hospital_id: user.hospitalId, doctor_id: doctorRec.id } : { hospital_id: user.hospitalId };

      const [appointments, plans, doctors, opdCount] = await Promise.all([
        prisma.appointment.findMany({
          relationLoadStrategy: "join",
          where: apptWhere,
          include: { patient: true, doctor: { include: { employee: true } }, department: true },
          orderBy: [{ appointment_date: "desc" }, { token_number: "asc" }],
          take: 10
        }),
        prisma.physioTreatmentPlan.findMany({
          relationLoadStrategy: "join",
          where: planWhere,
          include: { patient: true, doctor: { include: { employee: true } } },
          orderBy: { created_at: "desc" },
          take: 8
        }),
        prisma.doctor.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId },
          include: { employee: true, department: true, schedules: { where: { is_active: true }, take: 1 } }
        }),
        prisma.opdVisit.count({
          where: {
            hospital_id: user.hospitalId,
            ...(kind === "doctor" && doctorRec ? { doctor_id: doctorRec.id } : {})
          }
        })
      ]);

      const todayAppts = appointments.filter(
        (a) => a.appointment_date >= todayDate && a.appointment_date < tomorrowDate
      );

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
        kpis: {
          activeAppointments: appointments.length,
          todayAppointments: todayAppts.length,
          waitingQueue: appointments.filter((a) => a.status === "Checked-In" || a.status === "Scheduled").length,
          opdConsults: opdCount,
          activePlans: plans.filter((p) => p.status === "Active").length,
          totalDoctors: doctors.length,
          availableDoctors: doctors.filter((d) => d.is_available_for_booking).length
        },
        roleData: {
          appointments,
          activePlans: plans,
          doctorAvailability: doctors.map((d) => ({
            id: d.id,
            name: `Dr. ${d.employee.first_name} ${d.employee.last_name}`.trim(),
            designation: d.employee.designation,
            department: d.department.name,
            specialization: d.specialization,
            room: d.schedules[0]?.consultation_room ?? "OPD",
            isAvailable: d.is_available_for_booking
          }))
        }
      });
      return;
    }

    if (kind === "nurse") {
      const [admissions, beds, vitalsCount, careLogsCount] = await Promise.all([
        prisma.ipdAdmission.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId, status: "Admitted" },
          include: {
            patient: true,
            department: true,
            current_bed: { include: { room: { include: { ward: true } } } }
          },
          orderBy: { admission_date: "desc" },
          take: 10
        }),
        prisma.bed.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId, is_active: true },
          include: { room: { include: { ward: true } } },
          orderBy: { bed_number: "asc" }
        }),
        prisma.patientVitals.count({ where: { hospital_id: user.hospitalId } }),
        mongoose.connection.readyState === 1
          ? (await import("../models/mongo.models")).IpdDailyCareLogModel.countDocuments({ hospital_id: user.hospitalId })
          : Promise.resolve(0)
      ]);

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
        kpis: {
          activeIpd: admissions.length,
          totalBeds: beds.length,
          availableBeds: beds.filter((b) => b.status === "Available").length,
          occupiedBeds: beds.filter((b) => b.status === "Occupied").length,
          vitalsRecorded: vitalsCount,
          careLogsCount
        },
        roleData: {
          admittedPatients: admissions,
          beds: beds.slice(0, 12)
        }
      });
      return;
    }

    if (kind === "receptionist") {
      const [activePatients, appointments, doctors, issuedInvoices] = await Promise.all([
        prisma.patient.count({ where: { hospital_id: user.hospitalId, is_active: true } }),
        prisma.appointment.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId, status: { not: "Cancelled" } },
          include: { patient: true, doctor: { include: { employee: true } }, department: true },
          orderBy: [{ appointment_date: "desc" }, { token_number: "asc" }],
          take: 10
        }),
        prisma.doctor.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId },
          include: { employee: true, department: true, schedules: { where: { is_active: true }, take: 1 } }
        }),
        prisma.invoice.count({ where: { hospital_id: user.hospitalId, status: { in: ["Issued", "Partially-Paid"] } } })
      ]);

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
        kpis: {
          activePatients,
          totalAppointments: appointments.length,
          waitingTokens: appointments.filter((a) => a.status === "Scheduled" || a.status === "Checked-In").length,
          availableDoctors: doctors.filter((d) => d.is_available_for_booking).length,
          openInvoices: issuedInvoices
        },
        roleData: {
          appointments,
          doctorAvailability: doctors.map((d) => ({
            id: d.id,
            name: `Dr. ${d.employee.first_name} ${d.employee.last_name}`.trim(),
            department: d.department.name,
            specialization: d.specialization,
            room: d.schedules[0]?.consultation_room ?? "OPD",
            isAvailable: d.is_available_for_booking
          }))
        }
      });
      return;
    }

    if (kind === "accountant") {
      const [txList, accountsCount, deptRevRows, totalRefunds] = await Promise.all([
        prisma.financialTransaction.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId },
          include: { account: true, department: true },
          orderBy: { transaction_date: "desc" },
          take: 10
        }),
        prisma.financialAccount.count({ where: { hospital_id: user.hospitalId, is_active: true } }),
        prisma.$queryRaw<DeptRevRow[]>`
          SELECT d.id, d.name,
                 COALESCE(SUM(CASE WHEN ft.transaction_type = 'Income' THEN ft.amount ELSE 0 END), 0) AS amount
          FROM departments d
          LEFT JOIN financial_transactions ft ON ft.department_id = d.id AND ft.hospital_id = ${user.hospitalId}::uuid
          WHERE d.hospital_id = ${user.hospitalId}::uuid AND d.is_active = TRUE
          GROUP BY d.id, d.name
          ORDER BY d.name
        `,
        prisma.refund.aggregate({ where: { hospital_id: user.hospitalId }, _sum: { refund_amount: true } })
      ]);

      const allTx = await prisma.financialTransaction.groupBy({
        by: ["transaction_type"],
        where: { hospital_id: user.hospitalId },
        _sum: { amount: true }
      });
      const totalIncome = Number(allTx.find((t) => t.transaction_type === "Income")?._sum.amount ?? 0);
      const totalExpense = Number(allTx.find((t) => t.transaction_type === "Expense")?._sum.amount ?? 0);

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
        kpis: {
          totalIncome,
          totalExpense,
          netBalance: totalIncome - totalExpense,
          accountsCount,
          totalRefunds: Number(totalRefunds._sum.refund_amount ?? 0)
        },
        roleData: {
          departmentRevenue: deptRevRows.map((d) => ({ id: d.id, name: d.name, amount: Number(d.amount ?? 0) })),
          recentTransactions: txList
        }
      });
      return;
    }

    if (kind === "hr") {
      const [activeStaff, todayAttendanceRows, pendingLeaves, scheduledShifts, latestPayroll] =
        await Promise.all([
          prisma.employee.count({ where: { hospital_id: user.hospitalId, status: "Active" } }),
          prisma.employeeAttendance.findMany({
            relationLoadStrategy: "join",
            where: { hospital_id: user.hospitalId, attendance_date: todayDate },
            include: { employee: { include: { department: true } } },
            orderBy: { check_in_time: "desc" }
          }),
          prisma.leaveRequest.findMany({
            relationLoadStrategy: "join",
            where: { hospital_id: user.hospitalId, status: "Pending" },
            include: { employee: true, leave_type: true },
            orderBy: { created_at: "desc" },
            take: 8
          }),
          prisma.shiftSchedule.count({ where: { hospital_id: user.hospitalId, shift_date: todayDate } }),
          prisma.payrollRun.findFirst({
            where: { hospital_id: user.hospitalId },
            orderBy: [{ payroll_year: "desc" }, { payroll_month: "desc" }]
          })
        ]);

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeaves.length,
        kpis: {
          activeStaff,
          presentToday: todayAttendanceRows.filter((r) => r.status === "Present" || r.status === "Late" || r.status === "Half-Day").length,
          absentToday: todayAttendanceRows.filter((r) => r.status === "Absent").length,
          pendingLeaves: pendingLeaves.length,
          scheduledShifts,
          latestPayrollStatus: latestPayroll ? `${latestPayroll.payroll_month}/${latestPayroll.payroll_year} (${latestPayroll.status})` : "None"
        },
        roleData: {
          todayAttendanceRows: todayAttendanceRows.slice(0, 10),
          pendingLeaves
        }
      });
      return;
    }

    if (kind === "watchman") {
      const [appointments, scheduledShifts] = await Promise.all([
        prisma.appointment.findMany({
          relationLoadStrategy: "join",
          where: { hospital_id: user.hospitalId, status: { not: "Cancelled" } },
          include: { patient: true, doctor: { include: { employee: true } }, department: true },
          orderBy: [{ appointment_date: "desc" }, { token_number: "asc" }],
          take: 10
        }),
        prisma.shiftSchedule.count({ where: { hospital_id: user.hospitalId, shift_date: todayDate } })
      ]);

      res.json({
        dashboardKind: kind,
        dashboardTitle: user.hierarchy.dashboardTitle,
        hierarchy: user.hierarchy,
        myAttendance,
        pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
        kpis: {
          expectedVisits: appointments.length,
          checkedInCount: appointments.filter((a) => a.status === "Checked-In" || a.status === "In-Consultation").length,
          scheduledToday: appointments.filter((a) => a.status === "Scheduled").length,
          scheduledShifts
        },
        roleData: {
          appointments
        }
      });
      return;
    }

    // Default Admin / Hospital Ops Overview
    const [countsRows, deptRevRows, doctors, mongoData] = await Promise.all([
      prisma.$queryRaw<DashboardCountRow[]>`
        SELECT
          (SELECT COUNT(*) FROM patients WHERE hospital_id = ${user.hospitalId}::uuid) AS total_patients,
          (SELECT COUNT(*) FROM patients WHERE hospital_id = ${user.hospitalId}::uuid AND is_active = TRUE) AS active_patients,
          (SELECT COUNT(*) FROM appointments WHERE hospital_id = ${user.hospitalId}::uuid AND status <> 'Cancelled') AS active_appointments,
          (SELECT COUNT(*) FROM physio_treatment_plans WHERE hospital_id = ${user.hospitalId}::uuid) AS total_plans,
          (SELECT COUNT(*) FROM physio_sessions WHERE hospital_id = ${user.hospitalId}::uuid) AS total_sessions,
          (SELECT COUNT(*) FROM physio_sessions WHERE hospital_id = ${user.hospitalId}::uuid AND attendance_status = 'Attended') AS attended_sessions,
          (SELECT COUNT(*) FROM ipd_admissions WHERE hospital_id = ${user.hospitalId}::uuid AND status = 'Admitted') AS active_ipd,
          (SELECT COUNT(*) FROM beds WHERE hospital_id = ${user.hospitalId}::uuid AND is_active = TRUE) AS total_beds,
          (SELECT COUNT(*) FROM beds WHERE hospital_id = ${user.hospitalId}::uuid AND is_active = TRUE AND status = 'Available') AS available_beds,
          COALESCE((SELECT SUM(amount) FROM financial_transactions WHERE hospital_id = ${user.hospitalId}::uuid AND transaction_type = 'Income'), 0) AS total_income,
          COALESCE((SELECT SUM(amount) FROM financial_transactions WHERE hospital_id = ${user.hospitalId}::uuid AND transaction_type = 'Expense'), 0) AS total_expense
      `,
      prisma.$queryRaw<DeptRevRow[]>`
        SELECT d.id, d.name,
               COALESCE(SUM(CASE WHEN ft.transaction_type = 'Income' THEN ft.amount ELSE 0 END), 0) AS amount
        FROM departments d
        LEFT JOIN financial_transactions ft ON ft.department_id = d.id AND ft.hospital_id = ${user.hospitalId}::uuid
        WHERE d.hospital_id = ${user.hospitalId}::uuid AND d.is_clinical = TRUE AND d.is_active = TRUE
        GROUP BY d.id, d.name
        ORDER BY d.name
      `,
      prisma.doctor.findMany({
        relationLoadStrategy: "join",
        where: { hospital_id: user.hospitalId },
        include: {
          employee: true,
          department: true,
          schedules: { where: { is_active: true }, take: 1 },
          appointments: { select: { id: true } }
        }
      }),
      canAudit && mongoose.connection.readyState === 1
        ? Promise.all([
            AuditEventModel.find({ hospital_id: user.hospitalId }).sort({ timestamp: -1 }).limit(6).lean(),
            AuditEventModel.countDocuments({ hospital_id: user.hospitalId })
          ])
        : Promise.resolve([[], 0] as const)
    ]);

    const c = countsRows[0];
    const [recentAudits, totalAuditCount] = mongoData;

    const departmentRevenue = deptRevRows.map((d) => ({
      id: d.id,
      name: d.name,
      amount: Number(d.amount ?? 0)
    }));

    const doctorAvailability = doctors.map((d) => ({
      id: d.id,
      name: `Dr. ${d.employee.first_name} ${d.employee.last_name}`.trim(),
      department: d.department.name,
      specialization: d.specialization,
      room: d.schedules[0]?.consultation_room ?? "OPD",
      isAvailable: d.is_available_for_booking,
      appointmentsCount: d.appointments.length
    }));

    res.json({
      dashboardKind: kind,
      dashboardTitle: user.hierarchy.dashboardTitle,
      hierarchy: user.hierarchy,
      myAttendance,
      pendingApprovalsCount: pendingApprovalRequests + pendingLeavesCount,
      kpis: {
        totalPatients: Number(c?.total_patients ?? 0),
        activePatients: Number(c?.active_patients ?? 0),
        activeAppointments: Number(c?.active_appointments ?? 0),
        totalPlans: Number(c?.total_plans ?? 0),
        totalSessions: Number(c?.total_sessions ?? 0),
        attendedSessions: Number(c?.attended_sessions ?? 0),
        activeIpd: Number(c?.active_ipd ?? 0),
        totalBeds: Number(c?.total_beds ?? 0),
        availableBeds: Number(c?.available_beds ?? 0),
        totalIncome: Number(c?.total_income ?? 0),
        totalExpense: Number(c?.total_expense ?? 0),
        totalAuditCount
      },
      departmentRevenue,
      doctorAvailability,
      recentAudits
    });
  })
);

export default router;
