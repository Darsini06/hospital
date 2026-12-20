// Clinic metadata and billing domain constants
// Clinic identity reused from existing Main_page/src/data/content.js

export const CLINIC_INFO = {
  clinicName: 'Reality Laser Clinic & Research Center',
  subHeading: 'Dr. Abdul Cader Physiotherapy & Rehabilitation',
  doctorName: 'Dr. Abdul Cader',
  credentials: 'Manipulative P.T., PhD(Arthritis), FNR (Neuro)',
  address: 'B/58/1, B/58/2, Jawahar Nagar, NGO B Colony, Tirunelveli - 627007',
  phone: '+91 63856 08613',
  email: 'contact@drabdulphysiotherapist.com',
  timings: 'Mon - Sat: 9:00 AM - 8:00 PM',
};

export const DOCTOR_SUGGESTIONS = [
  'Dr. Abdul Cader',
];

export const PAYMENT_MODES = ['Cash', 'UPI', 'Debit/Credit Card', 'Other'];

export const PAYMENT_STATUSES = ['Paid', 'Partially Paid', 'Unpaid'];

export const BILLING_ROLES = {
  ADMIN: 'admin',
  SENIOR_BILLER: 'senior_biller',
  BILLER: 'biller',
};

export const ROLE_PERMISSIONS = {
  [BILLING_ROLES.ADMIN]: {
    label: 'Admin',
    canCreateBill: true,
    canManageTreatments: true,
    canApplyDiscount: true,
    canEditBillFee: true,
    canEditFinalizedBill: true,
    canViewHistory: true,
    canViewDashboard: true,
  },
  [BILLING_ROLES.SENIOR_BILLER]: {
    label: 'Senior Biller',
    canCreateBill: true,
    canManageTreatments: true,
    canApplyDiscount: true,
    canEditBillFee: true,
    canEditFinalizedBill: true,
    canViewHistory: true,
    canViewDashboard: true,
  },
  [BILLING_ROLES.BILLER]: {
    label: 'Billing Staff',
    canCreateBill: true,
    canManageTreatments: true,
    canApplyDiscount: false,
    canEditBillFee: false,
    canEditFinalizedBill: false,
    canViewHistory: true,
    canViewDashboard: true,
  },
};
