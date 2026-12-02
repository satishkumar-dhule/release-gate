import { FirebaseApp, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User as FirebaseUser,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  Firestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
const metaEnv = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env ||
  {}) as Record<string, string | undefined>;

const resolvedFirebaseConfig = {
  apiKey: (metaEnv.VITE_FIREBASE_API_KEY || '').trim(),
  projectId: (metaEnv.VITE_FIREBASE_PROJECT_ID || '').trim(),
  appId: (metaEnv.VITE_FIREBASE_APP_ID || '').trim(),
  authDomain: (metaEnv.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  firestoreDatabaseId: (metaEnv.VITE_FIREBASE_FIRESTORE_DATABASE_ID || '').trim(),
  storageBucket: (metaEnv.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (metaEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
};

export function isFirebaseConfigured(): boolean {
  return Boolean(resolvedFirebaseConfig.apiKey && resolvedFirebaseConfig.projectId);
}

let app: FirebaseApp | null = null;
export let db: Firestore | null = null;
export let auth: Auth | null = null;
export const googleProvider = new GoogleAuthProvider();

if (isFirebaseConfigured()) {
  try {
    app = initializeApp(resolvedFirebaseConfig);
    db = resolvedFirebaseConfig.firestoreDatabaseId
      ? getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId)
      : getFirestore(app);
    auth = getAuth(app);
  } catch {
    app = null;
    db = null;
    auth = null;
  }
}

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
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Startup connectivity validation when Firebase credentials are supplied via environment variables.
 */
export async function testFirestoreConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

/**
 * Defensive payload sanitization matching firebase-blueprint.json constraints.
 */
export function sanitizeBlueprintId(raw: string, maxLen = 128): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
  return cleaned || 'default-id';
}

export function sanitizeBlueprintHandle(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .slice(0, 64);
  return cleaned.length >= 2 ? cleaned : `usr-${cleaned || 'operator'}`;
}

export function sanitizeBlueprintSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return cleaned.length >= 2 ? cleaned : 'enterprise-org';
}

/**
 * Atomically provisions/updates the signed-in Google user's Split-Collection profile
 * (/users/{uid}/public/profile and /users/{uid}/private/pii) and default Organization
 * (/orgs/{orgId} + /orgs/{orgId}/members/{uid}) in Cloud Firestore.
 */
export async function syncFirebaseUserAndOrg(params: {
  user: FirebaseUser;
  orgId: string;
  orgSlug: string;
  orgName: string;
  plan: 'FREE' | 'PRO' | 'ENTERPRISE';
  region: string;
}): Promise<void> {
  if (!db) return;
  const uid = sanitizeBlueprintId(params.user.uid);
  const orgId = sanitizeBlueprintId(params.orgId);
  const orgSlug = sanitizeBlueprintSlug(params.orgSlug);
  const orgName = (params.orgName || 'Enterprise Organization').trim().slice(0, 120);
  const email = (params.user.email || 'operator@enterprise.io').trim().slice(0, 254);
  const handle = sanitizeBlueprintHandle(email.split('@')[0] || uid);
  const displayName = (params.user.displayName || handle).trim().slice(0, 100);

  const publicProfileRef = doc(db, 'users', uid, 'public', 'profile');
  const privatePiiRef = doc(db, 'users', uid, 'private', 'pii');
  const orgRef = doc(db, 'orgs', orgId);
  const memberRef = doc(db, 'orgs', orgId, 'members', uid);

  try {
    const existingProfileSnap = await getDoc(publicProfileRef);
    if (!existingProfileSnap.exists()) {
      await setDoc(publicProfileRef, {
        uid,
        handle,
        displayName,
        jobTitle: 'Principal Release Architect',
        defaultOrgId: orgId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/public/profile`);
  }

  try {
    const existingPiiSnap = await getDoc(privatePiiRef);
    if (!existingPiiSnap.exists()) {
      await setDoc(privatePiiRef, {
        uid,
        email,
        lastLoginRegion: params.region.slice(0, 64),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/pii`);
  }

  try {
    const existingOrgSnap = await getDoc(orgRef);
    if (!existingOrgSnap.exists()) {
      const batch = writeBatch(db);
      batch.set(orgRef, {
        orgId,
        slug: orgSlug,
        name: orgName,
        ownerId: uid,
        plan: params.plan,
        region: params.region.slice(0, 32),
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(memberRef, {
        orgId,
        userId: uid,
        handle,
        role: 'OWNER',
        addedBy: uid,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orgs/${orgId}`);
  }
}

export async function appendFirestoreOrgAuditLog(params: {
  orgId: string;
  action: string;
  summary: string;
}): Promise<void> {
  if (!db || !auth?.currentUser) return;
  const orgId = sanitizeBlueprintId(params.orgId);
  const logId = sanitizeBlueprintId(
    `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  );
  const logRef = doc(db, 'orgs', orgId, 'auditLogs', logId);
  try {
    await setDoc(logRef, {
      logId,
      orgId,
      actorUid: sanitizeBlueprintId(auth.currentUser.uid),
      action: params.action.trim().slice(0, 80),
      summary: params.summary.trim().slice(0, 400),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orgs/${orgId}/auditLogs/${logId}`);
  }
}

export {
  collection,
  doc,
  firebaseSignOut,
  getDoc,
  onAuthStateChanged,
  onSnapshot,
  query,
  signInWithPopup,
  where,
};
