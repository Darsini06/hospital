// Existing Firebase configuration reused from Main_page & Students_registry (project: dradbul)
// Uses separate Firestore collections (`treatments`, `bills`, `billing_counters`, `billing_staff`)
// so existing collections (`bookings`, `students`, `invitations`) are never modified or overwritten.

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyDLYexNCXNvm7DHG64u_uT3GjnqzTT_J68',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'dradbul.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'dradbul',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'dradbul.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '182080535539',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:182080535539:web:7cbed514b8b0907f27f086',
};

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

// Authorized Admin UIDs matching existing Main_page & Students_registry apps
export const ADMIN_UID_1 = import.meta.env.VITE_ADMIN_UID_1 || 'aFB15LVHkgZIrTkRGcNUWuKHz8v1';
export const ADMIN_UID_2 = import.meta.env.VITE_ADMIN_UID_2 || 'X6SymTC5b1dU6wHI41NdmgmMZfq1';
export const ADMIN_UID_3 = import.meta.env.VITE_ADMIN_UID_3 || 'NEDmK9CR5qcifuyKSLamhrZ6bHa2';
export const ADMIN_UID_4 = import.meta.env.VITE_ADMIN_UID_4 || 'ADMIN_USER_UID_4';
export const ADMIN_UIDS = [ADMIN_UID_1, ADMIN_UID_2, ADMIN_UID_3, ADMIN_UID_4].filter(
  (uid) => uid && uid !== 'ADMIN_USER_UID_4'
);

export const DATA_PROVIDER = (import.meta.env.VITE_DATA_PROVIDER || 'firestore').toLowerCase();
export const SQL_API_BASE_URL = import.meta.env.VITE_SQL_API_BASE_URL || '';

export default app;
