import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  doc,
  getFirestore,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import type { DisplayTimezone, StudyEvent } from "../types/study.js";
import { clearAccessToken, setAccessToken } from "./googleAuth.js";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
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
    providerInfo?: { providerId?: string | null; email?: string | null }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const u = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface CloudStudyState {
  ownerId: string;
  lastDate: string;
  lastEventId?: string;
  timezone: DisplayTimezone;
  completedIds: string[];
  checklistJson?: string;
  customEventsJson?: string;
  sourceLabel?: string;
  updatedAt: string;
}

export function isEmbeddedIframe(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getStandaloneUrl(): string {
  const url = new URL(window.location.href);
  if (url.hostname === "127.0.0.1") {
    url.hostname = "localhost";
  }
  return url.toString();
}

/**
 * Sign in with Google via Firebase Auth popup (with 127.0.0.1 -> localhost normalization).
 * Also seeds in-memory Workspace token if Calendar scope was granted.
 */
export async function signInWithGoogle(options?: {
  includeCalendarScope?: boolean;
}): Promise<User | null> {
  if (window.location.hostname === "127.0.0.1") {
    const standalone = getStandaloneUrl();
    window.location.replace(standalone);
    return null;
  }

  const provider = new GoogleAuthProvider();
  if (options?.includeCalendarScope) {
    provider.addScope("https://www.googleapis.com/auth/calendar.events.readonly");
  }

  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken && options?.includeCalendarScope) {
    setAccessToken(credential.accessToken);
  }
  return result.user;
}

export async function signOutUser(): Promise<void> {
  clearAccessToken();
  await signOut(auth);
}

export function subscribeAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, (user) => {
    if (!user) clearAccessToken();
    callback(user);
  });
}

export function subscribeCloudStudyState(
  userId: string,
  onData: (state: CloudStudyState | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `studyStates/${userId}`;
  const ref = doc(db, "studyStates", userId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as CloudStudyState);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveCloudStudyState(
  userId: string,
  payload: {
    lastDate: string;
    lastEventId?: string;
    timezone: DisplayTimezone;
    completedMap: Record<string, boolean>;
    checklistMap: Record<string, boolean[]>;
    customEvents?: StudyEvent[] | null;
    sourceLabel?: string;
  }
): Promise<void> {
  const path = `studyStates/${userId}`;
  const completedIds = Object.entries(payload.completedMap)
    .filter(([, done]) => Boolean(done))
    .map(([id]) => id)
    .slice(0, 500);

  const checklistJson = JSON.stringify(payload.checklistMap).slice(0, 65500);
  const customEventsJson = payload.customEvents
    ? JSON.stringify(payload.customEvents).slice(0, 199500)
    : undefined;

  const docData: CloudStudyState = {
    ownerId: userId,
    lastDate: payload.lastDate,
    timezone: payload.timezone,
    completedIds,
    checklistJson,
    updatedAt: new Date().toISOString(),
    ...(payload.lastEventId ? { lastEventId: payload.lastEventId.slice(0, 128) } : {}),
    ...(customEventsJson ? { customEventsJson } : {}),
    ...(payload.sourceLabel ? { sourceLabel: payload.sourceLabel.slice(0, 120) } : {}),
  };

  try {
    await setDoc(doc(db, "studyStates", userId), docData, { merge: false });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}
