import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { db } from '../../services/firebase/billingFirestore';
import { toDateObject } from '../../utils/billingFormatters';

const TREATMENTS_COLLECTION = 'treatments';
const COUNTERS_COLLECTION = 'billing_counters';
const TREATMENT_SEQ_DOC_ID = 'treatment_name_seq';

export function buildTreatmentSlug(treatmentName) {
  const slug = String(treatmentName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return slug || 'treatment';
}

function formatTreatmentSequenceCode(treatmentName, seqNum) {
  const slug = buildTreatmentSlug(treatmentName);
  return `${slug}_${String(seqNum).padStart(2, '0')}`;
}

function buildFallbackTreatmentAuditLog(data, customId, createdIso, updatedIso) {
  const entries = [
    {
      action: 'Created Treatment',
      actorId: data.createdBy || '',
      actorName: data.createdByName || 'Staff',
      actorEmail: data.createdByEmail || '',
      channel: 'Treatment Management',
      timestamp: createdIso,
      changes: [
        `ID: ${customId}`,
        `Name: ${data.treatmentName || '—'}`,
        `Fee: ₹${Number(data.fee) || 0}`,
        `Status: ${data.isActive !== false ? 'Active' : 'Inactive'}`,
      ],
    },
  ];
  if (updatedIso && createdIso && updatedIso !== createdIso) {
    entries.unshift({
      action: 'Updated Treatment',
      actorId: data.updatedBy || data.createdBy || '',
      actorName: data.updatedByName || data.createdByName || 'Staff',
      actorEmail: data.updatedByEmail || data.createdByEmail || '',
      channel: 'Treatment Management',
      timestamp: updatedIso,
      changes: [
        `Current Fee: ₹${Number(data.fee) || 0}`,
        `Status: ${data.isActive !== false ? 'Active' : 'Inactive'}`,
      ],
    });
  }
  return entries;
}

function mapTreatmentDoc(docSnap) {
  const data = docSnap.data() || {};
  const customId = data.treatmentCode || data.treatmentId || docSnap.id;
  const createdIso = toDateObject(data.createdAt)?.toISOString() || new Date().toISOString();
  const updatedIso = toDateObject(data.updatedAt)?.toISOString() || createdIso;
  const auditLog =
    Array.isArray(data.auditLog) && data.auditLog.length > 0
      ? data.auditLog
      : buildFallbackTreatmentAuditLog(data, customId, createdIso, updatedIso);

  return {
    docId: docSnap.id,
    treatmentId: customId,
    treatmentCode: customId,
    hasCustomCode: Boolean(data.treatmentCode),
    treatmentName: data.treatmentName || '',
    normalizedName: data.normalizedName || String(data.treatmentName || '').trim().toLowerCase(),
    fee: Number(data.fee) || 0,
    isActive: data.isActive !== false,
    createdBy: data.createdBy || '',
    createdByName: data.createdByName || '',
    createdByEmail: data.createdByEmail || '',
    updatedBy: data.updatedBy || data.createdBy || '',
    updatedByName: data.updatedByName || data.createdByName || '',
    updatedByEmail: data.updatedByEmail || data.createdByEmail || '',
    auditLog,
    createdAt: createdIso,
    updatedAt: updatedIso,
  };
}

export const firestoreTreatmentRepository = {
  async listTreatments() {
    let snap;
    try {
      const q = query(collection(db, TREATMENTS_COLLECTION), orderBy('treatmentName', 'asc'));
      snap = await getDocs(q);
    } catch {
      snap = await getDocs(collection(db, TREATMENTS_COLLECTION));
    }

    const items = snap.docs.map(mapTreatmentDoc);

    const legacyItems = items
      .filter((item) => !item.hasCustomCode)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    if (legacyItems.length > 0) {
      const counterRef = doc(db, COUNTERS_COLLECTION, TREATMENT_SEQ_DOC_ID);
      for (const legacy of legacyItems) {
        try {
          const assignedCode = await runTransaction(db, async (tx) => {
            const docRef = doc(db, TREATMENTS_COLLECTION, legacy.docId);
            const docSnap = await tx.get(docRef);
            if (docSnap.exists() && docSnap.data()?.treatmentCode) {
              return docSnap.data().treatmentCode;
            }
            const counterSnap = await tx.get(counterRef);
            const currentSeq = counterSnap.exists() ? Number(counterSnap.data().lastSeq) || 0 : 0;
            const nextSeq = currentSeq + 1;
            const newCode = formatTreatmentSequenceCode(legacy.treatmentName, nextSeq);
            tx.set(counterRef, { lastSeq: nextSeq, updatedAt: serverTimestamp() }, { merge: true });
            tx.update(docRef, {
              docId: legacy.docId,
              treatmentId: newCode,
              treatmentCode: newCode,
            });
            return newCode;
          });
          legacy.treatmentId = assignedCode;
          legacy.treatmentCode = assignedCode;
          legacy.hasCustomCode = true;
        } catch (err) {
          console.warn('Could not backfill legacy treatment ID:', legacy.docId, err);
        }
      }
    }

    items.sort((a, b) => a.treatmentName.localeCompare(b.treatmentName));
    return items;
  },

  async getTreatmentById(docIdOrCode) {
    if (!docIdOrCode) return null;
    const directSnap = await getDoc(doc(db, TREATMENTS_COLLECTION, docIdOrCode));
    if (directSnap.exists()) return mapTreatmentDoc(directSnap);

    const all = await this.listTreatments();
    const targetLower = String(docIdOrCode).toLowerCase();
    return (
      all.find(
        (t) =>
          t.docId === docIdOrCode ||
          String(t.treatmentCode || '').toLowerCase() === targetLower ||
          String(t.treatmentId || '').toLowerCase() === targetLower
      ) || null
    );
  },

  async findTreatmentByName(treatmentName) {
    const cleanNormalized = String(treatmentName || '').trim().toLowerCase();
    if (!cleanNormalized) return null;
    const all = await this.listTreatments();
    return all.find((t) => t.normalizedName === cleanNormalized) || null;
  },

  async findTreatmentByCode(treatmentCode) {
    const cleanCode = String(treatmentCode || '').trim().toLowerCase();
    if (!cleanCode) return null;
    const all = await this.listTreatments();
    return all.find((t) => String(t.treatmentCode || '').toLowerCase() === cleanCode) || null;
  },

  async createTreatment({
    treatmentCode = '',
    treatmentName,
    fee,
    isActive = true,
    createdBy = '',
    createdByName = '',
    createdByEmail = '',
    channel = 'Treatment Management UI',
  }) {
    const cleanName = String(treatmentName || '').trim();
    const numericFee = Math.round(Number(fee) * 100) / 100;
    const explicitCode = String(treatmentCode || '').trim();

    const counterRef = doc(db, COUNTERS_COLLECTION, TREATMENT_SEQ_DOC_ID);
    const newDocRef = doc(collection(db, TREATMENTS_COLLECTION));
    const nowIso = new Date().toISOString();

    await runTransaction(db, async (tx) => {
      let assignedCode = explicitCode;
      if (!assignedCode) {
        const counterSnap = await tx.get(counterRef);
        const currentSeq = counterSnap.exists() ? Number(counterSnap.data().lastSeq) || 0 : 0;
        const nextSeq = currentSeq + 1;
        assignedCode = formatTreatmentSequenceCode(cleanName, nextSeq);
        tx.set(
          counterRef,
          { lastSeq: nextSeq, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }

      const initialAuditEntry = {
        action: 'Created Treatment',
        actorId: String(createdBy || ''),
        actorName: String(createdByName || 'Staff'),
        actorEmail: String(createdByEmail || ''),
        channel,
        timestamp: nowIso,
        changes: [
          `ID assigned: ${assignedCode}`,
          `Name: ${cleanName}`,
          `Standard Fee: ₹${numericFee}`,
          `Status: ${isActive ? 'Active' : 'Inactive'}`,
        ],
      };

      tx.set(newDocRef, {
        docId: newDocRef.id,
        treatmentId: assignedCode,
        treatmentCode: assignedCode,
        treatmentName: cleanName,
        normalizedName: cleanName.toLowerCase(),
        fee: numericFee,
        isActive: Boolean(isActive),
        createdBy: String(createdBy || ''),
        createdByName: String(createdByName || ''),
        createdByEmail: String(createdByEmail || ''),
        updatedBy: String(createdBy || ''),
        updatedByName: String(createdByName || ''),
        updatedByEmail: String(createdByEmail || ''),
        auditLog: [initialAuditEntry],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const createdSnap = await getDoc(newDocRef);
    return mapTreatmentDoc(createdSnap);
  },

  async updateTreatment(docIdOrCode, patch) {
    if (!docIdOrCode) throw new Error('Treatment ID is required.');
    const existing = await this.getTreatmentById(docIdOrCode);
    if (!existing) throw new Error('Treatment record not found.');

    const docRef = doc(db, TREATMENTS_COLLECTION, existing.docId);
    const updates = {
      updatedAt: serverTimestamp(),
    };

    if (patch.treatmentCode !== undefined && String(patch.treatmentCode).trim()) {
      const cleanCode = String(patch.treatmentCode).trim();
      updates.treatmentCode = cleanCode;
      updates.treatmentId = cleanCode;
    }
    if (patch.treatmentName !== undefined) {
      const cleanName = String(patch.treatmentName).trim();
      updates.treatmentName = cleanName;
      updates.normalizedName = cleanName.toLowerCase();
    }
    if (patch.fee !== undefined) {
      updates.fee = Math.round(Number(patch.fee) * 100) / 100;
    }
    if (patch.isActive !== undefined) {
      updates.isActive = Boolean(patch.isActive);
    }
    if (patch.updatedBy !== undefined) updates.updatedBy = String(patch.updatedBy || '');
    if (patch.updatedByName !== undefined) updates.updatedByName = String(patch.updatedByName || '');
    if (patch.updatedByEmail !== undefined) {
      updates.updatedByEmail = String(patch.updatedByEmail || '');
    }

    if (patch.auditEntry) {
      const prevLog = Array.isArray(existing.auditLog) ? existing.auditLog : [];
      updates.auditLog = [patch.auditEntry, ...prevLog].slice(0, 30);
    }

    await updateDoc(docRef, updates);
    const updatedSnap = await getDoc(docRef);
    if (!updatedSnap.exists()) throw new Error('Treatment record not found.');
    return mapTreatmentDoc(updatedSnap);
  },
};
