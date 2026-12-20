import { PAYMENT_MODES, PAYMENT_STATUSES } from '../constants/billing.js';

function roundMoney(num) {
  return Math.round((Number(num) || 0) * 100) / 100;
}

export function derivePaymentStatus(totalAmount, amountPaid) {
  const total = roundMoney(Math.max(0, Number(totalAmount) || 0));
  const paid = roundMoney(Math.max(0, Number(amountPaid) || 0));

  if (total === 0 || paid >= total) return 'Paid';
  if (paid > 0 && paid < total) return 'Partially Paid';
  return 'Unpaid';
}

export function validateTreatmentInput({ treatmentCode, treatmentName, fee }) {
  const errors = {};
  const cleanName = String(treatmentName || '').trim();
  const numericFee = Number(fee);

  if (treatmentCode && String(treatmentCode).trim()) {
    const cleanCode = String(treatmentCode).trim();
    if (!/^[A-Za-z0-9_-]{3,64}$/.test(cleanCode)) {
      errors.treatmentCode =
        'Custom ID must be 3–64 characters using letters, numbers, hyphens, or underscores (e.g. laser_01).';
    }
  }

  if (!cleanName || cleanName.length < 2) {
    errors.treatmentName = 'Treatment name must be at least 2 characters.';
  } else if (cleanName.length > 100) {
    errors.treatmentName = 'Treatment name must be 100 characters or fewer.';
  }

  if (fee === '' || fee === null || fee === undefined || Number.isNaN(numericFee)) {
    errors.fee = 'Please enter a valid fee amount.';
  } else if (numericFee < 0) {
    errors.fee = 'Treatment fee cannot be negative.';
  } else if (numericFee > 500000) {
    errors.fee = 'Treatment fee exceeds the maximum allowed limit (₹5,00,000).';
  }

  return errors;
}

export function calculateBillTotals(items = [], discountInput = 0, amountPaidInput = null) {
  const normalizedItems = (items || []).map((item) => {
    const qty = Math.max(1, parseInt(item.quantity, 10) || 1);
    const unitFee = roundMoney(Math.max(0, Number(item.fee) || 0));
    const originalFee =
      item.originalFee !== undefined ? roundMoney(Math.max(0, Number(item.originalFee) || 0)) : unitFee;
    const lineTotal = roundMoney(qty * unitFee);
    return {
      ...item,
      quantity: qty,
      fee: unitFee,
      originalFee,
      lineTotal,
    };
  });

  const subtotal = roundMoney(normalizedItems.reduce((sum, item) => sum + item.lineTotal, 0));
  const rawDiscount = roundMoney(Math.max(0, Number(discountInput) || 0));
  const clampedDiscount = Math.min(rawDiscount, subtotal);
  const totalAmount = roundMoney(Math.max(0, subtotal - clampedDiscount));

  const hasExplicitPaid =
    amountPaidInput !== null && amountPaidInput !== undefined && amountPaidInput !== '';
  const rawPaid = hasExplicitPaid ? roundMoney(Math.max(0, Number(amountPaidInput) || 0)) : totalAmount;
  const clampedPaid = Math.min(rawPaid, totalAmount);
  const balanceDue = roundMoney(Math.max(0, totalAmount - clampedPaid));
  const paymentStatus = derivePaymentStatus(totalAmount, clampedPaid);

  return {
    items: normalizedItems,
    subtotal,
    discount: rawDiscount,
    effectiveDiscount: clampedDiscount,
    totalAmount,
    amountPaid: rawPaid,
    effectiveAmountPaid: clampedPaid,
    balanceDue,
    paymentStatus,
  };
}

export function validateBillPatientStep({
  patientName,
  patientPhone,
  patientAge,
}) {
  const errors = {};

  if (!String(patientName || '').trim() || String(patientName).trim().length < 2) {
    errors.patientName = 'Patient name is required (at least 2 characters).';
  }

  const digits = String(patientPhone || '').replace(/\D/g, '');
  if (digits.length !== 10) {
    errors.patientPhone = 'Enter a valid 10-digit patient phone number.';
  }

  const ageStr = String(patientAge ?? '').trim();
  const numericAge = Number(ageStr);
  if (!ageStr || Number.isNaN(numericAge) || !Number.isInteger(numericAge) || numericAge < 1 || numericAge > 120) {
    errors.patientAge = 'Enter a valid patient age (1 to 120 years).';
  }

  return errors;
}

export function validateBillTreatmentsStep(treatments) {
  const errors = {};
  if (!Array.isArray(treatments) || treatments.length === 0) {
    errors.treatments = 'Add at least one treatment item to proceed.';
  } else {
    const invalidItem = treatments.find(
      (t) =>
        !String(t.treatmentName || '').trim() ||
        Number.isNaN(Number(t.fee)) ||
        Number(t.fee) < 0 ||
        !Number.isInteger(Number(t.quantity)) ||
        Number(t.quantity) < 1
    );
    if (invalidItem) {
      errors.treatments =
        'All treatments must have a valid name, non-negative fee, and quantity >= 1.';
    }
  }
  return errors;
}

export function validateBillInput({
  patientName,
  patientPhone,
  patientAge,
  billerId,
  billerName,
  treatments,
  discount,
  amountPaid,
  paymentMode,
  paymentStatus,
  canApplyDiscount = true,
}) {
  const errors = {
    ...validateBillPatientStep({ patientName, patientPhone, patientAge }),
    ...validateBillTreatmentsStep(treatments),
  };

  if (!billerId || !String(billerName || '').trim()) {
    errors.billerName = 'Authenticated biller identity is required.';
  }

  const { subtotal, totalAmount } = calculateBillTotals(treatments, discount, amountPaid);
  const numericDiscount = Number(discount) || 0;
  if (Number.isNaN(numericDiscount) || numericDiscount < 0) {
    errors.discount = 'Discount cannot be negative.';
  } else if (numericDiscount > 0 && !canApplyDiscount) {
    errors.discount = 'Your account is not authorized to apply discounts.';
  } else if (numericDiscount > subtotal) {
    errors.discount = 'Discount cannot exceed the subtotal amount.';
  }

  if (amountPaid !== '' && amountPaid !== null && amountPaid !== undefined) {
    const numericPaid = Number(amountPaid);
    if (Number.isNaN(numericPaid) || numericPaid < 0) {
      errors.amountPaid = 'Amount paid cannot be negative.';
    } else if (roundMoney(numericPaid) > totalAmount) {
      errors.amountPaid = 'Amount paid cannot exceed the final payable amount.';
    }
  }

  if (!PAYMENT_MODES.includes(paymentMode)) {
    errors.paymentMode = 'Select a valid payment mode.';
  }

  if (paymentStatus && !PAYMENT_STATUSES.includes(paymentStatus)) {
    errors.paymentStatus = 'Select a valid payment status.';
  }

  return errors;
}
