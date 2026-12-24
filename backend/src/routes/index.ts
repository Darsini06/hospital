import { Router } from "express";
import { authenticate } from "../middleware/auth.middleware";
import appointmentsRoutes from "./appointments.routes";
import approvalsRoutes from "./approvals.routes";
import auditRoutes from "./audit.routes";
import authRoutes from "./auth.routes";
import billingRoutes from "./billing.routes";
import clinicalRoutes from "./clinical.routes";
import consultationsRoutes, { consultationWebhookRouter } from "./consultations.routes";
import dashboardRoutes from "./dashboard.routes";
import doctorsRoutes from "./doctors.routes";
import financeRoutes from "./finance.routes";
import hospitalConfigRoutes from "./hospitalConfig.routes";
import hrRoutes from "./hr.routes";
import patientsRoutes from "./patients.routes";
import physioRoutes from "./physio.routes";

const router = Router();

router.use("/auth", authRoutes);
router.use("/consultations", consultationWebhookRouter);

// All clinic ERP endpoints below require a valid authenticated JWT session
router.use(authenticate);
router.use("/dashboard", dashboardRoutes);
router.use("/patients", patientsRoutes);
router.use("/consultations", consultationsRoutes);
router.use("/doctors", doctorsRoutes);
router.use("/appointments", appointmentsRoutes);
router.use("/physio", physioRoutes);
router.use("/clinical", clinicalRoutes);
router.use("/billing", billingRoutes);
router.use("/hr", hrRoutes);
router.use("/hospital-config", hospitalConfigRoutes);
router.use("/approvals", approvalsRoutes);
router.use("/finance", financeRoutes);
router.use("/audit", auditRoutes);

export default router;
