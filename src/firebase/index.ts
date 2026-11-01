'use client';

import { firebaseConfig } from '@/firebase/config';
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, initializeFirestore } from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

let appCheckInstance: unknown = null;
const emulatorApps = new Set<string>();
const RECAPTCHA_TEST_SITE_KEY = '6LeIxAcTAAAAAJcZVRqyHh71UMIEGNQ_MXjiZKhI';

export function getInitializedAppCheck() {
  return appCheckInstance;
}

function shouldInitializeAppCheck() {
  if (typeof window === 'undefined') return false;
  const siteKey = process.env.NEXT_PUBLIC_FIREBASE_RECAPTCHA_SITE_KEY?.trim();
  if (!siteKey) return false;
  const debugToken = process.env.NODE_ENV !== 'production' && process.env.NEXT_PUBLIC_FIREBASE_APPCHECK_DEBUG === 'true';
  if (siteKey === RECAPTCHA_TEST_SITE_KEY && !debugToken) return false;
  return process.env.NODE_ENV === 'production' || !!debugToken;
}

function initializeOptionalAppCheck(firebaseApp: FirebaseApp) {
  if (!shouldInitializeAppCheck()) return;

  const siteKey = process.env.NEXT_PUBLIC_FIREBASE_RECAPTCHA_SITE_KEY?.trim();
  if (!siteKey) return;

  try {
    if (process.env.NODE_ENV !== 'production') {
      const debugToken = process.env.NEXT_PUBLIC_FIREBASE_APPCHECK_DEBUG === 'true';
      if (debugToken) {
        (window as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      }
    }

    appCheckInstance = initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (error) {
    console.error('App Check initialization failed:', error);
  }
}

// IMPORTANT: DO NOT MODIFY THIS FUNCTION
export function initializeFirebase() {
  if (!getApps().length) {
    // Important! initializeApp() is called without any arguments because Firebase App Hosting
    // integrates with the initializeApp() function to provide the environment variables needed to
    // populate the FirebaseOptions in production. It is critical that we attempt to call initializeApp()
    // without arguments.
    let firebaseApp;
    try {
      // Attempt to initialize via Firebase App Hosting environment variables
      firebaseApp = initializeApp();
    } catch (e) {
      // Only warn in production because it's normal to use the firebaseConfig to initialize
      // during development

      firebaseApp = initializeApp(firebaseConfig);
    }

    // App Check is optional locally. In development, only enable it when a
    // real debug token is supplied, so local image saves do not require Console setup.
    initializeOptionalAppCheck(firebaseApp);

    return getSdks(firebaseApp);
  }

  if (!appCheckInstance) initializeOptionalAppCheck(getApp());

  // If already initialized, return the SDKs with the already initialized App
  return getSdks(getApp());
}

export function getSdks(firebaseApp: FirebaseApp) {
  // Firestore can hit internal watch-stream assertions in some Next.js/Turbopack dev environments.
  // Force long polling + disable fetch streams for maximum stability.
  let firestore;
  try {
    firestore = initializeFirestore(firebaseApp, {
      experimentalForceLongPolling: true,
      useFetchStreams: false,
    } as any);
  } catch {
    firestore = getFirestore(firebaseApp);
  }

  const auth = getAuth(firebaseApp);
  if (process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" && !emulatorApps.has(firebaseApp.name)) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(firestore, "127.0.0.1", 8080);
    emulatorApps.add(firebaseApp.name);
  }
  return { firebaseApp, auth, firestore };
}

export * from './provider';
export * from './client-provider';
export * from './firestore/use-collection';
export * from './firestore/use-doc';
export * from './non-blocking-updates';
export * from './non-blocking-login';
export * from './errors';
export * from './error-emitter';
