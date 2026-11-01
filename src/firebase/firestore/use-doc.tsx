'use client';
    
import { useState, useEffect } from 'react';
import {
  DocumentReference,
  onSnapshot,
  DocumentData,
  FirestoreError,
  DocumentSnapshot,
} from 'firebase/firestore';

/** Utility type to add an 'id' field to a given type T. */
type WithId<T> = T & { id: string };

/**
 * Interface for the return value of the useDoc hook.
 * @template T Type of the document data.
 */
export interface UseDocResult<T> {
  data: WithId<T> | null; // Document data with ID, or null.
  isLoading: boolean;       // True if loading.
  error: FirestoreError | Error | null; // Error object, or null.
}

/**
 * React hook to subscribe to a single Firestore document in real-time.
 * Handles nullable references.
 * 
 * IMPORTANT! YOU MUST MEMOIZE the inputted memoizedTargetRefOrQuery or BAD THINGS WILL HAPPEN
 * use useMemo to memoize it per React guidence.  Also make sure that it's dependencies are stable
 * references
 *
 *
 * @template T Optional type for document data. Defaults to any.
 * @param {DocumentReference<DocumentData> | null | undefined} docRef -
 * The Firestore DocumentReference. Waits if null/undefined.
 * @returns {UseDocResult<T>} Object with data, isLoading, error.
 */
export function useDoc<T = any>(
  memoizedDocRef: DocumentReference<DocumentData> | null | undefined,
): UseDocResult<T> {
  type StateDataType = WithId<T> | null;
  type DocState = UseDocResult<T> & {
    ref: DocumentReference<DocumentData> | null;
  };

  const currentDocRef = memoizedDocRef ?? null;
  const [state, setState] = useState<DocState>({
    ref: currentDocRef,
    data: null,
    isLoading: !!currentDocRef,
    error: null,
  });

  if (state.ref !== currentDocRef) {
    setState({
      ref: currentDocRef,
      data: null,
      isLoading: !!currentDocRef,
      error: null,
    });
  }

  useEffect(() => {
    if (!currentDocRef) return;

    let active = true;
    const unsubscribe = onSnapshot(
      currentDocRef,
      (snapshot: DocumentSnapshot<DocumentData>) => {
        if (!active) return;
        let data: StateDataType = null;
        if (snapshot.exists()) {
          data = { ...(snapshot.data() as T), id: snapshot.id };
        }
        setState({ ref: currentDocRef, data, error: null, isLoading: false });
      },
      (error: FirestoreError) => {
        if (!active) return;
        console.warn('Firestore document listener failed:', error);
        setState({ ref: currentDocRef, data: null, error, isLoading: false });
      }
    );

    return () => { active = false; unsubscribe(); };
  }, [currentDocRef]); // Re-run if the memoizedDocRef changes.

  return { data: state.data, isLoading: state.isLoading, error: state.error };
}
