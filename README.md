# PhysioCare & Hospital ERP — Full-Stack Production Application

Complete Physiotherapy & Hospital Management ERP built with **React + Vite + TypeScript**, **Node.js + Express + TypeScript**, **PostgreSQL (Prisma ORM)**, and **MongoDB (Mongoose ODM)**.

## Architecture Overview

- **`backend/`** (`Node.js + Express + TypeScript`)
  - **PostgreSQL + Prisma (`33 tables`)** — Core relational operations: Departments, Merged Roles + Per-User Overrides, Staff (`employees` + `user_accounts`), Doctors & Schedules, Patients (`UHID`), Appointments & Tokens, Physio Treatment Plans & Sessions, OPD Visits, Vitals, Consultations, IPD Wards/Rooms/Beds/Admissions, Billing/Invoices/Payments/Refunds, Payroll, Financial Ledger, and `audit_outbox`.
  - **MongoDB + Mongoose (`7 collections`)** — Flexible clinical documents and high-volume audits: `audit_events`, `clinical_and_general_notes`, `patient_medical_histories`, `ipd_daily_care_logs`, `user_activity_logs`, `system_event_logs`, and `error_logs`.
  - **Transactional Outbox Sync Worker** — Every PostgreSQL mutation writes to `audit_outbox` in the same ACID transaction; the background worker delivers events idempotently to MongoDB `audit_events` and cleans up delivered rows.
- **`frontend/`** (`React + Vite + TypeScript`)
  - Role-based UI with standalone **Admin Dashboard**, collapsible clinical/admin modules, **Audit & Activity** at the bottom, and **My Profile** + **Logout** in the sidebar footer.

## Setup Instructions

### 1. Backend Configuration (`backend/.env`)
```bash
cd backend
cp .env.example .env
```
Update `DATABASE_URL` (PostgreSQL / Supabase), `MONGODB_URI`, and `JWT_SECRET` in `backend/.env`.

### 2. Install, Generate Prisma Client, Push Schema & Seed
```bash
cd backend
npm install
npm run prisma:generate
npm run prisma:push
npm run seed
```
*(If using the Supabase SQL triggers/views directly, run `supabase_physio_erp_schema.sql` first, then run `npm run prisma:push` or `ALTER TABLE user_accounts ADD COLUMN IF NOT EXISTS password_hash VARCHAR(255);` before `npm run seed`.)*

### 3. Run Backend & Frontend
```bash
# Terminal 1 — Backend API (port 4000)
cd backend
npm run dev

# Terminal 2 — Frontend UI (port 5173)
cd frontend
npm install
npm run dev
```

## Seeded Staff Accounts (Development)
Default password set by `npm run seed`: `Clinic@2026`
- `vignesh.admin` (Super Admin)
- `dr.arun` (Doctor / Chief Physiotherapist)
- `nurse.priya` (Nurse + Extra Billing View override)
- `biller.darsini` (Billing Staff)
- `recep.anitha` (Receptionist)
- `hr.deepak` (HR Manager)
- `acc.suresh` (Accountant)
- `sec.raju` (Watchman)
