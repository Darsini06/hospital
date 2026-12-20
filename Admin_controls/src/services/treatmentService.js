import { treatmentRepository } from '../repositories';
import { validateTreatmentInput } from '../utils/billingValidators';

export async function getTreatments({ activeOnly = false, search = '' } = {}) {
  const all = await treatmentRepository.listTreatments();
  const q = String(search || '').trim().toLowerCase();

  return all.filter((item) => {
    if (activeOnly && !item.isActive) return false;
    if (q) {
      const matchName = item.treatmentName.toLowerCase().includes(q);
      const matchCode = String(item.treatmentCode || item.treatmentId || '')
        .toLowerCase()
        .includes(q);
      if (!matchName && !matchCode) return false;
    }
    return true;
  });
}

export async function createTreatment(
  {
    treatmentCode = '',
    treatmentName,
    fee,
    isActive = true,
    channel = 'Treatment Management UI',
  },
  user
) {
  if (!user?.isAuthorized || !user?.permissions?.canManageTreatments) {
    throw new Error('You do not have permission to add treatments.');
  }

  const errors = validateTreatmentInput({ treatmentCode, treatmentName, fee });
  if (Object.keys(errors).length > 0) {
    throw new Error(Object.values(errors)[0]);
  }

  const cleanCode = String(treatmentCode || '').trim();
  if (cleanCode) {
    const existingCode = await treatmentRepository.findTreatmentByCode(cleanCode);
    if (existingCode) {
      throw new Error(`Treatment ID "${existingCode.treatmentCode}" is already in use.`);
    }
  }

  const existing = await treatmentRepository.findTreatmentByName(treatmentName);
  if (existing) {
    throw new Error(`Treatment "${existing.treatmentName}" already exists.`);
  }

  return treatmentRepository.createTreatment({
    treatmentCode: cleanCode,
    treatmentName: String(treatmentName).trim(),
    fee: Number(fee),
    isActive,
    createdBy: user.uid,
    createdByName: user.name,
    createdByEmail: user.email || '',
    channel,
  });
}

export async function updateTreatment(
  treatmentId,
  { treatmentCode, treatmentName, fee, isActive },
  user
) {
  if (!user?.isAuthorized || !user?.permissions?.canManageTreatments) {
    throw new Error('You do not have permission to edit treatments.');
  }

  const errors = validateTreatmentInput({ treatmentCode, treatmentName, fee });
  if (Object.keys(errors).length > 0) {
    throw new Error(Object.values(errors)[0]);
  }

  const existing = await treatmentRepository.getTreatmentById(treatmentId);
  if (!existing) throw new Error('Treatment record not found.');

  const cleanCode = treatmentCode !== undefined ? String(treatmentCode).trim() : undefined;
  if (cleanCode) {
    const existingCode = await treatmentRepository.findTreatmentByCode(cleanCode);
    if (
      existingCode &&
      existingCode.treatmentId !== existing.treatmentId &&
      existingCode.docId !== existing.docId
    ) {
      throw new Error(`Another treatment already uses ID "${existingCode.treatmentCode}".`);
    }
  }

  const duplicate = await treatmentRepository.findTreatmentByName(treatmentName);
  if (
    duplicate &&
    duplicate.treatmentId !== existing.treatmentId &&
    duplicate.docId !== existing.docId
  ) {
    throw new Error(`Another treatment named "${duplicate.treatmentName}" already exists.`);
  }

  const changes = [];
  const nextName = String(treatmentName).trim();
  const nextFee = Math.round(Number(fee) * 100) / 100;
  if (cleanCode && cleanCode !== existing.treatmentCode) {
    changes.push(`ID: ${existing.treatmentCode} → ${cleanCode}`);
  }
  if (nextName !== existing.treatmentName) {
    changes.push(`Name: "${existing.treatmentName}" → "${nextName}"`);
  }
  if (nextFee !== Number(existing.fee)) {
    changes.push(`Fee: ₹${existing.fee} → ₹${nextFee}`);
  }
  if (Boolean(isActive) !== Boolean(existing.isActive)) {
    changes.push(`Status: ${existing.isActive ? 'Active' : 'Inactive'} → ${isActive ? 'Active' : 'Inactive'}`);
  }
  if (changes.length === 0) changes.push('Saved treatment details verified (no field changes).');

  const auditEntry = {
    action: 'Edited Treatment',
    actorId: user.uid,
    actorName: user.name,
    actorEmail: user.email || '',
    channel: 'Treatment Management · Edit Form',
    timestamp: new Date().toISOString(),
    changes,
  };

  return treatmentRepository.updateTreatment(existing.docId, {
    ...(cleanCode ? { treatmentCode: cleanCode } : {}),
    treatmentName: nextName,
    fee: nextFee,
    isActive,
    updatedBy: user.uid,
    updatedByName: user.name,
    updatedByEmail: user.email || '',
    auditEntry,
  });
}

export async function setTreatmentActiveStatus(treatmentId, isActive, user) {
  if (!user?.isAuthorized || !user?.permissions?.canManageTreatments) {
    throw new Error('You do not have permission to update treatment status.');
  }
  const existing = await treatmentRepository.getTreatmentById(treatmentId);
  if (!existing) throw new Error('Treatment record not found.');

  const nextStatus = Boolean(isActive);
  const auditEntry = {
    action: nextStatus ? 'Activated Treatment' : 'Deactivated Treatment',
    actorId: user.uid,
    actorName: user.name,
    actorEmail: user.email || '',
    channel: 'Treatment Management · Status Toggle',
    timestamp: new Date().toISOString(),
    changes: [
      `Status: ${existing.isActive ? 'Active' : 'Inactive'} → ${nextStatus ? 'Active' : 'Inactive'}`,
    ],
  };

  return treatmentRepository.updateTreatment(existing.docId, {
    isActive: nextStatus,
    updatedBy: user.uid,
    updatedByName: user.name,
    updatedByEmail: user.email || '',
    auditEntry,
  });
}
