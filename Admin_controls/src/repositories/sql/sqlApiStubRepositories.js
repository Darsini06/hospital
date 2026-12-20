import { SQL_API_BASE_URL } from '../../services/firebase/billingFirestore';

/**
 * Future SQL REST API Repository Adapter
 *
 * When the clinic management system moves billing storage to SQL, point
 * `VITE_SQL_API_BASE_URL` to your REST/GraphQL backend and set
 * `VITE_DATA_PROVIDER=sql`. No React pages or components need to be rewritten.
 */
async function requestSqlApi(path, options = {}) {
  if (!SQL_API_BASE_URL) {
    throw new Error(
      'SQL API adapter selected (VITE_DATA_PROVIDER=sql) without VITE_SQL_API_BASE_URL configured.'
    );
  }
  const response = await fetch(`${SQL_API_BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `SQL API request failed (${response.status})`);
  }
  return response.json();
}

export const sqlTreatmentRepository = {
  listTreatments: () => requestSqlApi('/api/treatments'),
  getTreatmentById: (id) => requestSqlApi(`/api/treatments/${encodeURIComponent(id)}`),
  findTreatmentByCode: async (code) => {
    const list = await requestSqlApi('/api/treatments');
    const clean = String(code || '').trim().toUpperCase();
    return list.find((t) => String(t.treatmentCode || t.treatmentId || '').toUpperCase() === clean) || null;
  },
  findTreatmentByName: async (name) => {
    const list = await requestSqlApi('/api/treatments');
    const norm = String(name || '').trim().toLowerCase();
    return list.find((t) => String(t.treatmentName || '').trim().toLowerCase() === norm) || null;
  },
  createTreatment: (payload) =>
    requestSqlApi('/api/treatments', { method: 'POST', body: JSON.stringify(payload) }),
  updateTreatment: (id, patch) =>
    requestSqlApi(`/api/treatments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};

export const sqlBillRepository = {
  listBills: () => requestSqlApi('/api/bills'),
  getBillById: (id) => requestSqlApi(`/api/bills/${encodeURIComponent(id)}`),
  findBillByClientRequestId: (reqId) =>
    requestSqlApi(`/api/bills/by-request/${encodeURIComponent(reqId)}`),
  findPatientsByPhone: (phone) =>
    requestSqlApi(`/api/patients/search?phone=${encodeURIComponent(phone)}`),
  createBill: (payload) =>
    requestSqlApi('/api/bills', { method: 'POST', body: JSON.stringify(payload) }),
  updateBill: (id, patch) =>
    requestSqlApi(`/api/bills/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
};
