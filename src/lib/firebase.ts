import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const BOOTSTRAPPED_ADMIN_EMAIL = 'monishd885@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<{ ok: boolean; offline?: boolean }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration. Firestore client is offline.');
      return { ok: false, offline: true };
    }
    return { ok: false, offline: false };
  }
}

export async function signInWithGooglePopup() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutFirebase() {
  return signOut(auth);
}

export async function registerMessagingServiceWorker(
  onForegroundMessage?: (payload: { title?: string; body?: string }) => void
): Promise<{ supported: boolean; token?: string; reason?: string }> {
  try {
    const supported = await isSupported();
    if (!supported || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return { supported: false, reason: 'Firebase Cloud Messaging is not supported in this browser context.' };
    }
    if (Notification.permission === 'denied') {
      return { supported: true, reason: 'Browser notification permission is denied.' };
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { supported: true, reason: 'Browser notification permission was not granted.' };
    }
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const messaging = getMessaging(app);
    if (onForegroundMessage) {
      onMessage(messaging, (payload) => {
        onForegroundMessage({
          title: payload.notification?.title,
          body: payload.notification?.body,
        });
      });
    }
    try {
      const token = await getToken(messaging, { serviceWorkerRegistration: registration });
      return { supported: true, token };
    } catch {
      // VAPID key may not be configured in starter tier; browser Notification API still works via SW
      return { supported: true, reason: 'Service Worker registered; configure Web Push VAPID key in Firebase Console for remote FCM background push.' };
    }
  } catch (err) {
    return {
      supported: false,
      reason: err instanceof Error ? err.message : 'Unable to initialize messaging.',
    };
  }
}

testConnection();
