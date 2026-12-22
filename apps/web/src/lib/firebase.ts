"use client";

import { getApp, getApps, initializeApp } from "firebase/app";
import { GoogleAuthProvider, getAuth, signInWithPopup, signOut, type User } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import firebaseConfig from "./firebase-applet-config.json";

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createOfflineCapableFirestore(): Firestore {
  if (typeof window === "undefined") {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  try {
    return initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createOfflineCapableFirestore();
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
        u?.providerData?.map((p) => ({ providerId: p.providerId, email: p.email })) || [],
    },
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface SignInResult {
  user: User | null;
  needsStandaloneBrowser?: boolean;
  standaloneUrl?: string;
  errorMessage?: string;
}

export async function signInWithGooglePopup(): Promise<SignInResult> {
  if (typeof window === "undefined") {
    return { user: null, errorMessage: "Ambiente sem janela de navegador." };
  }

  // Normaliza 127.0.0.1 para localhost (Firebase Auth pré-autoriza localhost)
  const standaloneUrl = new URL(window.location.href);
  if (standaloneUrl.hostname === "127.0.0.1") {
    standaloneUrl.hostname = "localhost";
    window.location.replace(standaloneUrl.toString());
    return { user: null };
  }

  try {
    const cred = await signInWithPopup(auth, new GoogleAuthProvider());
    return { user: cred.user };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || "";
    const isPopupIssue =
      window.self !== window.top ||
      code === "auth/popup-blocked" ||
      code === "auth/popup-closed-by-user" ||
      code === "auth/cancelled-popup-request" ||
      code === "auth/unauthorized-domain";

    return {
      user: null,
      needsStandaloneBrowser: isPopupIssue,
      standaloneUrl: standaloneUrl.toString(),
      errorMessage:
        code === "auth/unauthorized-domain"
          ? "Domínio ainda propagando na autenticação (aguarde ~60s e recarregue) ou abra em uma aba externa."
          : err instanceof Error
            ? err.message
            : "Falha ao autenticar com o Google.",
    };
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
}
