import { initializeApp } from 'firebase/app';
import { getAuth, type Auth } from 'firebase/auth';

/**
 * Firebase web config for project hub-church-reecy, app "hub-web"
 * (1:436962662420:web:627c879d4afce2f7a5ef01), fetched with the Firebase CLI:
 *   firebase apps:sdkconfig WEB 1:436962662420:web:627c879d4afce2f7a5ef01 --project hub-church-reecy
 * A Firebase web config is public by design: it identifies the project, it is
 * not a secret. Access is controlled by Firebase Auth and backend checks.
 */
export const firebaseConfig = {
  apiKey: "AIzaSyADRZC5wJkn9ZWvH-TsqNQhkzYyOgpZK8s",
  authDomain: "hub-church-reecy.firebaseapp.com",
  projectId: "hub-church-reecy",
  storageBucket: "hub-church-reecy.firebasestorage.app",
  messagingSenderId: "436962662420",
  appId: "1:436962662420:web:627c879d4afce2f7a5ef01",
  measurementId: "G-TQV4WT1F32",
};

export const firebaseApp = initializeApp(firebaseConfig);
export const auth: Auth = getAuth(firebaseApp);

/** localStorage flag: '1' while the Explore Demo sandbox is active. */
export const DEMO_KEY = 'hub.demo';

export function isDemoMode(): boolean {
  try { return localStorage.getItem(DEMO_KEY) === '1'; } catch { return false; }
}

export function setDemoMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(DEMO_KEY, '1');
    else localStorage.removeItem(DEMO_KEY);
  } catch { /* storage unavailable */ }
}
