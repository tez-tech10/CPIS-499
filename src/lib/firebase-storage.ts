"use client";

import type { FirebaseApp } from "firebase/app";
import { getStorage } from "firebase/storage";

export function getConfiguredStorage(firebaseApp: FirebaseApp) {
  // Use Firebase default bucket resolution from app config.
  // This follows official web docs and avoids custom bucket URL mismatches.
  return getStorage(firebaseApp);
}
