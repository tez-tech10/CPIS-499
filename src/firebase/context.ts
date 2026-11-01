import { createContext } from "react";

import type { FirebaseContextState } from "./provider";

export const FirebaseContext = createContext<FirebaseContextState | undefined>(
  undefined,
);
