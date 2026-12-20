import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../services/firebase/billingFirestore';
import { toDateObject } from '../../utils/billingFormatters';

const BILLS_COLLECTION = 'bills';
const BOOKINGS_COLLECTION = 'bookings';
const COUNTERS_COLLECTION = 'billing_counters';
const BILL_SEQ_DOC_ID = 'bill_seq';

function normalizePhoneDigits(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function buildFallbackBillAuditLog(data, billNumber, totalAmount, amountPaid, balanceDue, createdIso, updatedIso) {
  const entries = [
    {
      action: 'Bill Generated',
      actorId: data.billerId || '',
      actorName: data.billerName || 'Staff',
      actorEmail: data.billerEmail || '',
      channel: 'Create Patient Bill',
      timestamp: createdIso,
      changes: [
        `Bill No.: ${billNumber || '—'}`,
        `Total Amount: ₹${totalAmount}`,
        `Amount Paid: ₹${amountPaid} (${data.paymentMode || 'Cash'})`,
        `Balance Due: ₹${balanceDue}`,
        `Status: ${data.paymentStatus || 'Paid'}`,
      ],
    },
  ];
  if (updatedIso && createdIso && updatedIso !== createdIso) {
    entries.unshift({
      action: 'Bill Updated',
      actorId: data.updatedBy || data.billerId || '',
      actorName: data.updatedByName || data.billerName || 'Staff',
      actorEmail: data.updatedByEmail || data.billerEmail || '',
      channel: 'Billing History',
      timestamp: updatedIso,
      changes: [
        `Amount Paid: ₹${amountPaid}`,
        `Balance Due: ₹${balanceDue}`,
        `Status: ${data.paymentStatus || 'Paid'}`,
      ],
    });
  }
  return entries;
}

function mapBillDoc(docSnap) {
  const data = docSnap.data() || {};
  const billDateObj = toDateObject(data.billDate) || toDateObject(data.createdAt);
  const createdIso = toDateObject(data.createdAt)?.toISOString() || new Date().toISOString();
  const updatedIso = toDateObject(data.updatedAt)?.toISOString() || createdIso;
  const totalAmount = Number(data.totalAmount) || 0;
  const amountPaid =
    data.amountPaid !== undefined ? Number(data.amountPaid) || 0 : totalAmount;
  const balanceDue =
    data.balanceDue !== undefined
      ? Number(data.balanceDue) || 0
      : Math.max(0, totalAmount - amountPaid);

  const auditLog =
    Array.isArray(data.auditLog) && data.auditLog.length > 0
      ? data.auditLog
      : buildFallbackBillAuditLog(
          data,
          data.billNumber || docSnap.id,
          totalAmount,
          amountPaid,
          balanceDue,
          createdIso,
          updatedIso
        );

  return {
    billId: data.billId || docSnap.id,
    billNumber: data.billNumber || '',
    clientRequestId: data.clientRequestId || '',
    patientName: data.patientName || '',
    patientPhone: data.patientPhone || '',
    patientPhoneDigits: data.patientPhoneDigits || normalizePhoneDigits(data.patientPhone),
    patientAge: data.patientAge !== undefined && data.patientAge !== null ? String(data.patientAge) : '',
    doctorName: data.doctorName || '',
    billDate: billDateObj?.toISOString() || createdIso,
    billerId: data.billerId || '',
    billerName: data.billerName || '',
    billerEmail: data.billerEmail || '',
    updatedBy: data.updatedBy || data.billerId || '',
    updatedByName: data.updatedByName || data.billerName || '',
    updatedByEmail: data.updatedByEmail || data.billerEmail || '',
    auditLog,
    treatments: Array.isArray(data.treatments)
      ? data.treatments.map((item) => ({
          treatmentId: item.treatmentId || '',
          treatmentCode: item.treatmentCode || item.treatmentId || '',
          treatmentName: item.treatmentName || '',
          fee: Number(item.fee) || 0,
          originalFee:
            item.originalFee !== undefined ? Number(item.originalFee) || 0 : Number(item.fee) || 0,
          quantity: Number(item.quantity) || 1,
          lineTotal: Number(item.lineTotal) || (Number(item.fee) || 0) * (Number(item.quantity) || 1),
        }))
      : [],
    subtotal: Number(data.subtotal) || 0,
    discount: Number(data.discount) || 0,
    totalAmount,
    amountPaid,
    balanceDue,
    paymentMode: data.paymentMode || 'Cash',
    paymentReference: data.paymentReference || '',
    paymentStatus: data.paymentStatus || 'Paid',
    notes: data.notes || '',
    isFinalized: data.isFinalized !== false,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

function formatSequentialBillNumber(seqNum, billDateObj) {
  const year = (billDateObj || new Date()).getFullYear();
  return `BILL-${year}-${String(seqNum).padStart(4, '0')}`;
}

export const firestoreBillRepository = {
  async listBills() {
    let snap;
    try {
      const q = query(collection(db, BILLS_COLLECTION), orderBy('createdAt', 'desc'));
      snap = await getDocs(q);
    } catch {
      snap = await getDocs(collection(db, BILLS_COLLECTION));
    }

    const items = snap.docs.map(mapBillDoc);
    items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return items;
  },

  async getBillById(billId) {
    if (!billId) return null;
    const snap = await getDoc(doc(db, BILLS_COLLECTION, billId));
    return snap.exists() ? mapBillDoc(snap) : null;
  },

  async findBillByClientRequestId(clientRequestId) {
    if (!clientRequestId) return null;
    try {
      const q = query(
        collection(db, BILLS_COLLECTION),
        where('clientRequestId', '==', clientRequestId),
        limit(1)
      );
      const snap = await getDocs(q);
      if (snap.empty) return null;
      return mapBillDoc(snap.docs[0]);
    } catch {
      return null;
    }
  },

  async listKnownPatients() {
    const matches = new Map();

    try {
      const bills = await this.listBills();
      for (const bill of bills) {
        const bDigits = normalizePhoneDigits(bill.patientPhone);
        if (!bDigits) continue;
        const key = `${bDigits}|${bill.patientName.toLowerCase()}`;
        if (!matches.has(key)) {
          matches.set(key, {
            source: 'bills',
            phoneDigits: bDigits,
            patientName: bill.patientName,
            patientPhone: bill.patientPhone,
            patientAge: bill.patientAge || '',
            doctorName: bill.doctorName || '',
            lastBillNumber: bill.billNumber,
            lastVisitDate: bill.billDate,
          });
        }
      }
    } catch {
      // ignore read failure
    }

    try {
      const bookingSnap = await getDocs(collection(db, BOOKINGS_COLLECTION));
      bookingSnap.docs.forEach((d) => {
        const data = d.data() || {};
        const bkDigits = normalizePhoneDigits(data.phone);
        if (bkDigits && data.customerName) {
          const key = `${bkDigits}|${String(data.customerName).toLowerCase()}`;
          if (!matches.has(key)) {
            matches.set(key, {
              source: 'bookings',
              phoneDigits: bkDigits,
              patientName: data.customerName,
              patientPhone: data.phone,
              patientAge: data.age ? String(data.age) : '',
              doctorName: '',
              lastVisitDate: toDateObject(data.createdAt)?.toISOString() || '',
            });
          }
        }
      });
    } catch {
      // Safe fallback when bookings read is restricted
    }

    return Array.from(matches.values());
  },

  async findPatientsByPhone(phoneInput) {
    const cleanDigits = normalizePhoneDigits(phoneInput);
    if (!cleanDigits) return [];

    const allKnown = await this.listKnownPatients();
    return allKnown
      .filter((p) => p.phoneDigits.startsWith(cleanDigits) || p.phoneDigits.includes(cleanDigits))
      .sort((a, b) => {
        const aStarts = a.phoneDigits.startsWith(cleanDigits) ? 0 : 1;
        const bStarts = b.phoneDigits.startsWith(cleanDigits) ? 0 : 1;
        return aStarts - bStarts;
      })
      .slice(0, 8);
  },

  async createBill(billInput) {
    if (billInput.clientRequestId) {
      const existing = await this.findBillByClientRequestId(billInput.clientRequestId);
      if (existing) return existing;
    }

    const billDateObj = toDateObject(billInput.billDate) || new Date();
    const newBillRef = doc(collection(db, BILLS_COLLECTION));
    const counterRef = doc(db, COUNTERS_COLLECTION, BILL_SEQ_DOC_ID);
    const nowIso = new Date().toISOString();

    const createdBillNumber = await runTransaction(db, async (tx) => {
      const counterSnap = await tx.get(counterRef);
      const currentSeq = counterSnap.exists() ? Number(counterSnap.data().lastSeq) || 0 : 0;
      const nextSeq = currentSeq + 1;
      const billNumber = formatSequentialBillNumber(nextSeq, billDateObj);

      const initialAuditEntry = {
        action: 'Bill Generated',
        actorId: String(billInput.billerId || ''),
        actorName: String(billInput.billerName || '').trim(),
        actorEmail: String(billInput.billerEmail || ''),
        channel: 'Create Patient Bill Screen',
        timestamp: nowIso,
        changes: [
          `Bill Number: ${billNumber}`,
          `Treatments: ${(billInput.treatments || []).length} item(s)`,
          `Total Amount: ₹${Math.round(Number(billInput.totalAmount) * 100) / 100}`,
          `Amount Paid: ₹${Math.round(Number(billInput.amountPaid) * 100) / 100} (${billInput.paymentMode})`,
          `Balance Due: ₹${Math.round(Number(billInput.balanceDue) * 100) / 100}`,
          `Payment Status: ${billInput.paymentStatus}`,
        ],
      };

      tx.set(
        counterRef,
        {
          lastSeq: nextSeq,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      tx.set(newBillRef, {
        billId: newBillRef.id,
        billNumber,
        clientRequestId: billInput.clientRequestId || '',
        patientName: String(billInput.patientName || '').trim(),
        patientPhone: String(billInput.patientPhone || '').trim(),
        patientPhoneDigits: normalizePhoneDigits(billInput.patientPhone),
        patientAge: String(billInput.patientAge || '').trim(),
        doctorName: String(billInput.doctorName || '').trim(),
        billDate: Timestamp.fromDate(billDateObj),
        billerId: String(billInput.billerId || ''),
        billerName: String(billInput.billerName || '').trim(),
        billerEmail: String(billInput.billerEmail || ''),
        updatedBy: String(billInput.billerId || ''),
        updatedByName: String(billInput.billerName || '').trim(),
        updatedByEmail: String(billInput.billerEmail || ''),
        auditLog: [initialAuditEntry],
        treatments: (billInput.treatments || []).map((t) => ({
          treatmentId: String(t.treatmentId || ''),
          treatmentCode: String(t.treatmentCode || t.treatmentId || ''),
          treatmentName: String(t.treatmentName || '').trim(),
          fee: Math.round(Number(t.fee) * 100) / 100,
          originalFee:
            t.originalFee !== undefined
              ? Math.round(Number(t.originalFee) * 100) / 100
              : Math.round(Number(t.fee) * 100) / 100,
          quantity: Math.max(1, parseInt(t.quantity, 10) || 1),
          lineTotal: Math.round(Number(t.lineTotal) * 100) / 100,
        })),
        subtotal: Math.round(Number(billInput.subtotal) * 100) / 100,
        discount: Math.round(Number(billInput.discount) * 100) / 100,
        totalAmount: Math.round(Number(billInput.totalAmount) * 100) / 100,
        amountPaid: Math.round(Number(billInput.amountPaid) * 100) / 100,
        balanceDue: Math.round(Number(billInput.balanceDue) * 100) / 100,
        paymentMode: billInput.paymentMode,
        paymentReference: String(billInput.paymentReference || '').trim(),
        paymentStatus: billInput.paymentStatus,
        notes: String(billInput.notes || '').trim(),
        isFinalized: billInput.isFinalized !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      return billNumber;
    });

    const createdSnap = await getDoc(newBillRef);
    if (createdSnap.exists()) {
      return mapBillDoc(createdSnap);
    }

    return {
      ...billInput,
      billId: newBillRef.id,
      billNumber: createdBillNumber,
      billDate: billDateObj.toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  },

  async updateBill(billId, patch) {
    if (!billId) throw new Error('Bill ID is required.');
    const docRef = doc(db, BILLS_COLLECTION, billId);
    const existingSnap = await getDoc(docRef);
    const existing = existingSnap.exists() ? mapBillDoc(existingSnap) : null;

    const updates = {
      updatedAt: serverTimestamp(),
    };

    if (patch.amountPaid !== undefined) {
      updates.amountPaid = Math.round(Number(patch.amountPaid) * 100) / 100;
    }
    if (patch.balanceDue !== undefined) {
      updates.balanceDue = Math.round(Number(patch.balanceDue) * 100) / 100;
    }
    if (patch.paymentStatus !== undefined) updates.paymentStatus = patch.paymentStatus;
    if (patch.paymentMode !== undefined) updates.paymentMode = patch.paymentMode;
    if (patch.paymentReference !== undefined) {
      updates.paymentReference = String(patch.paymentReference || '').trim();
    }
    if (patch.notes !== undefined) updates.notes = String(patch.notes).trim();
    if (patch.isFinalized !== undefined) updates.isFinalized = Boolean(patch.isFinalized);
    if (patch.updatedBy !== undefined) updates.updatedBy = String(patch.updatedBy || '');
    if (patch.updatedByName !== undefined) updates.updatedByName = String(patch.updatedByName || '');
    if (patch.updatedByEmail !== undefined) {
      updates.updatedByEmail = String(patch.updatedByEmail || '');
    }

    if (patch.auditEntry) {
      const prevLog = Array.isArray(existing?.auditLog) ? existing.auditLog : [];
      updates.auditLog = [patch.auditEntry, ...prevLog].slice(0, 30);
    }

    await updateDoc(docRef, updates);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Bill record not found.');
    return mapBillDoc(snap);
  },
};
