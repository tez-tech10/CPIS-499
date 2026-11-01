"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "firebase/auth";
import type { RecommendationResponse } from "@/lib/recommendations/client";
const cache = new Map<
  string,
  { expires: number; request: Promise<RecommendationResponse> }
>();
const refreshActivityForUsers = new Set<string>();

export function invalidateRecommendationClientCache(
  uid: string,
  refreshActivity = false,
) {
  cache.delete(uid);
  if (refreshActivity) refreshActivityForUsers.add(uid);
}
function loadRecommendations(user: User, refresh = false) {
  const pendingActivityRefresh = refreshActivityForUsers.delete(user.uid);
  const refreshActivity = refresh || pendingActivityRefresh;
  const existing = cache.get(user.uid);
  if (!refresh && existing && existing.expires > Date.now())
    return existing.request;
  if (cache.size >= 50) cache.delete(cache.keys().next().value!);
  const request = user
    .getIdToken()
    .then(async (token) => {
      const response = await fetch(
        "/api/recommendations" +
          (refreshActivity
            ? "?refresh=1&activity=1"
            : refresh
              ? "?refresh=1"
              : ""),
        {
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
          signal: AbortSignal.timeout(45000),
        },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          typeof result?.error === "string"
            ? result.error
            : "Recommendations are unavailable. Please try again.",
        );
      return result as RecommendationResponse;
    })
    .catch((error) => {
      // A failed, older refresh must not remove a newer request for this user.
      if (cache.get(user.uid)?.request === request) cache.delete(user.uid);
      throw error;
    });
  cache.set(user.uid, { expires: Date.now() + 300000, request });
  return request;
}
export function useRecommendations(user: User | null) {
  const requestVersion = useRef(0);
  const activeUid = useRef<string | null>(user?.uid || null);
  const [state, setState] = useState<{
    uid?: string;
    data: RecommendationResponse | null;
    loading: boolean;
    error: string;
  }>({ data: null, loading: !!user, error: "" });
  useEffect(() => {
    activeUid.current = user?.uid || null;
    if (!user) return;
    const version = ++requestVersion.current;
    loadRecommendations(user)
      .then((data) => {
        if (
          requestVersion.current === version &&
          activeUid.current === user.uid
        )
          setState({ uid: user.uid, data, loading: false, error: "" });
      })
      .catch((error) => {
        if (
          requestVersion.current === version &&
          activeUid.current === user.uid
        )
          setState({
            uid: user.uid,
            data: null,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "Recommendations are unavailable. Please try again shortly.",
          });
      });
    // UID and request version reject responses after logout or a newer refresh.
    return () => {
      activeUid.current = null;
    };
  }, [user]);
  const refresh = useCallback(async () => {
    if (!user || activeUid.current !== user.uid) return;
    const version = ++requestVersion.current;
    setState((previous) => ({
      uid: user.uid,
      data: previous.uid === user.uid ? previous.data : null,
      loading: true,
      error: "",
    }));
    try {
      const data = await loadRecommendations(user, true);
      if (requestVersion.current === version && activeUid.current === user.uid)
        setState({ uid: user.uid, data, loading: false, error: "" });
    } catch (error) {
      if (requestVersion.current === version && activeUid.current === user.uid)
        setState((previous) => ({
          ...previous,
          uid: user.uid,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : "Recommendations are unavailable. Please try again shortly.",
        }));
    }
  }, [user]);
  if (!user || state.uid !== user.uid)
    return { data: null, loading: !!user, error: "", refresh };
  return {
    data: state.data,
    loading: state.loading,
    error: state.error,
    refresh,
  };
}
