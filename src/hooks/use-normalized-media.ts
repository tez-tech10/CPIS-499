"use client";
import { useEffect, useState } from "react";
import { getMediaDetails } from "@/lib/media-service";
import {
  normalizeStoredMedia,
  storedMediaKey,
  type MediaItem,
  type StoredMediaRecord,
} from "@/lib/media-model";

// Shared, bounded cache: a legacy title referenced in several cards is resolved once.
const cache = new Map<string, Promise<MediaItem | null>>();
let activeRequests = 0;
const waiting: (() => void)[] = [];
async function resolveLegacy(
  type: string,
  id: string,
): Promise<MediaItem | null> {
  if (activeRequests >= 4)
    await new Promise<void>((resolve) => waiting.push(resolve));
  else activeRequests++;
  try {
    return await getMediaDetails(type, id);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else activeRequests--;
  }
}
function lookup(type: string, id: string) {
  const key = type + "_" + id;
  if (!cache.has(key)) {
    if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
    cache.set(
      key,
      resolveLegacy(type, id)
        .catch(() => null)
        .then((media) => {
          if (!media) cache.delete(key); // A provider outage must not become a permanent classification.
          return media;
        }),
    );
  }
  return cache.get(key)!;
}
export function useNormalizedMedia<T extends StoredMediaRecord>(
  records: T[] | null | undefined,
) {
  const refs = [
    ...new Map(
      (records || [])
        .filter(
          (record) =>
            !record.source &&
            ["tv", "movie", "anime"].includes(
              record.mediaType || record.type || "",
            ),
        )
        .map((record) => [
          storedMediaKey(record),
          {
            key: storedMediaKey(record),
            type: record.mediaType || record.type!,
            id: record.mediaItemId || record.mediaId || record.id!,
          },
        ]),
    ).values(),
  ];
  const signature = JSON.stringify(refs);
  const [state, setState] = useState<{
    signature: string;
    resolved: Record<string, MediaItem>;
    failed: boolean;
  }>({ signature: "", resolved: {}, failed: false });
  useEffect(() => {
    let active = true;
    const references: { key: string; type: string; id: string }[] =
      JSON.parse(signature);
    Promise.all(
      references.map(async (ref) => ({
        key: ref.key,
        media: await lookup(ref.type, ref.id),
      })),
    ).then((results) => {
      if (active)
        setState({
          signature,
          resolved: Object.fromEntries(
            results.flatMap((result) =>
              result.media ? [[result.key, result.media]] : [],
            ),
          ),
          failed: results.some((result) => !result.media),
        });
    });
    return () => {
      active = false;
    };
  }, [signature]);
  const current = state.signature === signature;
  return {
    data: (records || []).map((record) =>
      current && state.resolved[storedMediaKey(record)]
        ? normalizeStoredMedia(record, state.resolved[storedMediaKey(record)])
        : record,
    ),
    isLoading: refs.length > 0 && !current,
    unresolved: current && state.failed,
  };
}
