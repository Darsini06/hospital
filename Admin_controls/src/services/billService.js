import { PAYMENT_MODES } from '../constants/billing';
import { billRepository } from '../repositories';
import { getLocalDateKey, getTodayDateString } from '../utils/billingFormatters';
import {
  calculateBillTotals,
  derivePaymentStatus,
  validateBillInput,
} from '../utils/billingValidators';

export async function getAllBills() {
  return billRepository.listBills();
}

export async function getBillById(billId) {
  return billRepository.getBillById(billId);
}

export async function listKnownPatients() {
  if (typeof billRepository.listKnownPatients === 'function') {
    return billRepository.listKnownPatients();
  }
  return [];
}

export async function searchPatientsByPhone(phoneInput) {
  return billRepository.findPatientsByPhone(phoneInput);
}

export async function createPatientBill(formInput, user) {
  if (!user?.isAuthorized || !user?.permissions?.canCreateBill) {
    throw new Error('You do not have permission to generate bills.');
  }

  const canApplyDiscount = Boolean(user?.permissions?.canApplyDiscount);
  const incomingItems = Array.isArray(formInput.treatments) ? formInput.treatments : [];

  // Enforce read-only catalog fees during bill generation
  const tamperedFee = incomingItems.some(
    (item) => item.originalFee !== undefined && Number(item.fee) !== Number(item.originalFee)
  );
  if (tamperedFee) {
    throw new Error('Treatment unit fees cannot be edited during bill generation.');
  }

  const validationPayload = {
    ...formInput,
    billerId: user.uid,
    billerName: user.name,
    canApplyDiscount,
  };

  const errors = validateBillInput(validationPayload);
  if (Object.keys(errors).length > 0) {
    throw new Error(Object.values(errors)[0]);
  }

  // Authoritative calculations on service layer
  const computed = calculateBillTotals(
    incomingItems,
    canApplyDiscount ? formInput.discount : 0,
    formInput.amountPaid
  );

  const snapshotTreatments = computed.items.map((item) => ({
    treatmentId: item.treatmentId || '',
    treatmentCode: item.treatmentCode || item.treatmentId || '',
    treatmentName: String(item.treatmentName || '').trim(),
    fee: item.fee,
    originalFee: item.originalFee,
    quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
    lineTotal: item.lineTotal,
  }));

  const isDigitalRefMode =
    formInput.paymentMode === 'UPI' || formInput.paymentMode === 'Debit/Credit Card';

  // Always capture exact current date/time automatically when generating bill
  const generatedTimestamp = new Date().toISOString();

  return billRepository.createBill({
    clientRequestId: formInput.clientRequestId || '',
    patientName: String(formInput.patientName || '').trim(),
    patientPhone: String(formInput.patientPhone || '').trim(),
    patientAge: String(formInput.patientAge || '').trim(),
    doctorName: String(formInput.doctorName || '').trim(),
    billDate: generatedTimestamp,
    billerId: user.uid,
    billerName: user.name,
    billerEmail: user.email || '',
    treatments: snapshotTreatments,
    subtotal: computed.subtotal,
    discount: computed.effectiveDiscount,
    totalAmount: computed.totalAmount,
    amountPaid: computed.effectiveAmountPaid,
    balanceDue: computed.balanceDue,
    paymentMode: computed.paymentStatus === 'Paid' || computed.effectiveAmountPaid > 0
      ? formInput.paymentMode
      : formInput.paymentMode,
    paymentReference: isDigitalRefMode ? String(formInput.paymentReference || '').trim() : '',
    paymentStatus: computed.paymentStatus,
    notes: formInput.notes || '',
    isFinalized: true,
  });
}

export async function updateBillRecord(billId, patch, user) {
  if (!user?.isAuthorized) {
    throw new Error('Not authenticated.');
  }
  const existing = await billRepository.getBillById(billId);
  if (!existing) {
    throw new Error('Bill record not found.');
  }
  if (existing.isFinalized && !user?.permissions?.canEditFinalizedBill) {
    throw new Error('Finalized bills cannot be modified by unauthorized staff.');
  }

  const nextPatch = {
    ...patch,
    updatedBy: user.uid,
    updatedByName: user.name,
    updatedByEmail: user.email || '',
  };
  const totalAmount = Number(existing.totalAmount) || 0;

  if (patch.amountPaid !== undefined) {
    const rawPaid = Number(patch.amountPaid);
    if (Number.isNaN(rawPaid) || rawPaid < 0 || rawPaid > totalAmount) {
      throw new Error(`Amount paid must be between ₹0 and ₹${totalAmount}.`);
    }
    const clampedPaid = Math.round(rawPaid * 100) / 100;
    const balanceDue = Math.round(Math.max(0, totalAmount - clampedPaid) * 100) / 100;
    nextPatch.amountPaid = clampedPaid;
    nextPatch.balanceDue = balanceDue;
    nextPatch.paymentStatus = derivePaymentStatus(totalAmount, clampedPaid);
  } else if (patch.paymentStatus === 'Paid') {
    nextPatch.amountPaid = totalAmount;
    nextPatch.balanceDue = 0;
  } else if (patch.paymentStatus === 'Unpaid') {
    nextPatch.amountPaid = 0;
    nextPatch.balanceDue = totalAmount;
  }

  const changes = [];
  if (
    nextPatch.amountPaid !== undefined &&
    Number(nextPatch.amountPaid) !== Number(existing.amountPaid)
  ) {
    changes.push(`Amount Paid: ₹${existing.amountPaid} → ₹${nextPatch.amountPaid}`);
  }
  if (
    nextPatch.balanceDue !== undefined &&
    Number(nextPatch.balanceDue) !== Number(existing.balanceDue)
  ) {
    changes.push(`Balance Due: ₹${existing.balanceDue} → ₹${nextPatch.balanceDue}`);
  }
  if (nextPatch.paymentStatus && nextPatch.paymentStatus !== existing.paymentStatus) {
    changes.push(`Payment Status: ${existing.paymentStatus} → ${nextPatch.paymentStatus}`);
  }
  if (nextPatch.paymentMode && nextPatch.paymentMode !== existing.paymentMode) {
    changes.push(`Payment Mode: ${existing.paymentMode} → ${nextPatch.paymentMode}`);
  }
  if (
    nextPatch.paymentReference !== undefined &&
    nextPatch.paymentReference !== (existing.paymentReference || '')
  ) {
    changes.push(
      `Payment Ref: ${existing.paymentReference || '—'} → ${nextPatch.paymentReference || '—'}`
    );
  }
  if (changes.length === 0) {
    changes.push('Payment details verified (no field changes).');
  }

  nextPatch.auditEntry = {
    action: 'Payment Updated',
    actorId: user.uid,
    actorName: user.name,
    actorEmail: user.email || '',
    channel: 'Billing History · Payment Update Modal',
    timestamp: new Date().toISOString(),
    changes,
  };

  return billRepository.updateBill(billId, nextPatch);
}

export function computeDashboardMetrics(bills = [], treatments = []) {
  const todayKey = getTodayDateString();
  const todaysBills = bills.filter((b) => getLocalDateKey(b.billDate) === todayKey);

  const todaysBillingAmount = todaysBills.reduce(
    (sum, b) => sum + (Number(b.totalAmount) || 0),
    0
  );
  const totalRevenue = bills.reduce((sum, b) => sum + (Number(b.totalAmount) || 0), 0);
  const pendingBillsCount = bills.filter((b) => b.paymentStatus !== 'Paid').length;

  const paymentModeMap = {};
  for (const mode of PAYMENT_MODES) {
    paymentModeMap[mode] = { mode, count: 0, amount: 0 };
  }
  for (const bill of bills) {
    const mode = PAYMENT_MODES.includes(bill.paymentMode) ? bill.paymentMode : 'Other';
    paymentModeMap[mode].count += 1;
    paymentModeMap[mode].amount += Number(bill.amountPaid ?? bill.totalAmount) || 0;
  }

  return {
    totalBills: bills.length,
    todaysBillCount: todaysBills.length,
    todaysBillingAmount: Math.round(todaysBillingAmount * 100) / 100,
    totalRevenue: Math.round(totalRevenue * 100) / 100,
    pendingBillsCount,
    activeTreatmentsCount: treatments.filter((t) => t.isActive).length,
    totalTreatmentsCount: treatments.length,
    recentBills: bills.slice(0, 8),
    availableTreatments: treatments.filter((t) => t.isActive),
    paymentModeSummary: Object.values(paymentModeMap),
  };
}
