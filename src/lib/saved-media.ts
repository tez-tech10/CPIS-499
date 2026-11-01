import { collection, query, where, type Firestore } from "firebase/firestore";
import {
  getMediaKeys,
  getTmdbReference,
  storedMediaKey,
  type MediaItem,
  type StoredMediaRecord,
} from "./media-model";

export function savedMediaQuery(
  db: Firestore,
  uid: string,
  path: "mediaLists" | "ratings",
  media: MediaItem,
) {
  const ids = [media.id];
  if (media.type === "anime")
    ids.push(getTmdbReference(media.type, media.id).sourceId);
  return query(
    collection(db, "users", uid, path),
    where(path === "mediaLists" ? "mediaItemId" : "mediaId", "in", [
      ...new Set(ids),
    ]),
  );
}
export function latestSavedMedia<
  T extends StoredMediaRecord & { updatedAt?: { toMillis?: () => number } },
>(records: T[] | null, media: MediaItem) {
  const keys = new Set(getMediaKeys(media));
  return (
    records
      ?.filter((record) => keys.has(storedMediaKey(record)))
      .sort(
        (a, b) =>
          (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0),
      )[0] || null
  );
}
