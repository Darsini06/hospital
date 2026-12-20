import { DATA_PROVIDER } from '../services/firebase/billingFirestore';
import { firestoreTreatmentRepository } from './firestore/firestoreTreatmentRepository';
import { firestoreBillRepository } from './firestore/firestoreBillRepository';
import { firestoreStaffRepository } from './firestore/firestoreStaffRepository';
import { sqlTreatmentRepository, sqlBillRepository } from './sql/sqlApiStubRepositories';

const useSql = DATA_PROVIDER === 'sql';

export const treatmentRepository = useSql
  ? sqlTreatmentRepository
  : firestoreTreatmentRepository;

export const billRepository = useSql
  ? sqlBillRepository
  : firestoreBillRepository;

export const staffRepository = firestoreStaffRepository;
