import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../services/firebase/billingFirestore';

const BILLING_STAFF_COLLECTION = 'billing_staff';

export const firestoreStaffRepository = {
  async getStaffProfile(uid) {
    if (!uid) return null;
    try {
      const snap = await getDoc(doc(db, BILLING_STAFF_COLLECTION, uid));
      if (!snap.exists()) return null;
      const data = snap.data() || {};
      return {
        uid: snap.id,
        fullName: data.fullName || '',
        email: data.email || '',
        role: data.role || 'biller',
        isActive: data.isActive !== false,
        canApplyDiscount: data.canApplyDiscount,
        canEditFinalizedBill: data.canEditFinalizedBill,
      };
    } catch {
      // Fail safely when collection is empty or restricted by security rules
      return null;
    }
  },
};
