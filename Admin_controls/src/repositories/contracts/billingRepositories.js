/**
 * Repository Contracts for Clinic Billing Management
 *
 * Keeping database operations isolated inside repository implementations ensures
 * the frontend and business-logic services stay 100% decoupled from Firestore.
 * When migrating to the SQL clinic backend later, implement these exact methods
 * in `sqlApiRepositories.js` and switch `VITE_DATA_PROVIDER=sql`.
 *
 * TreatmentRepository:
 *  - listTreatments(): Promise<Treatment[]>
 *  - getTreatmentById(treatmentId): Promise<Treatment | null>
 *  - findTreatmentByName(name): Promise<Treatment | null>
 *  - createTreatment(payload): Promise<Treatment>
 *  - updateTreatment(treatmentId, patch): Promise<Treatment>
 *
 * BillRepository:
 *  - listBills(): Promise<Bill[]>
 *  - getBillById(billId): Promise<Bill | null>
 *  - findBillByClientRequestId(clientRequestId): Promise<Bill | null>
 *  - createBill(payload): Promise<Bill>
 *  - updateBill(billId, patch): Promise<Bill>
 *
 * StaffRepository:
 *  - getStaffProfile(uid): Promise<BillingStaff | null>
 */

export const REPOSITORY_CONTRACTS_VERSION = '1.0.0';
