import {
  getFirebaseServerConfig,
  RecommendationRequestError,
} from "./server-auth";

type FirestoreValue = {
  stringValue?: string;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  nullValue?: null;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
};
type FirestoreDocument = {
  name: string;
  fields?: Record<string, FirestoreValue>;
};
export type ActivityDocument = Record<string, unknown> & { documentId: string };

export function decodeFirestoreValue(value: FirestoreValue): unknown {
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.booleanValue !== undefined) return value.booleanValue;
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.doubleValue !== undefined) return value.doubleValue;
  if (value.timestampValue !== undefined) return value.timestampValue;
  if (value.arrayValue)
    return (value.arrayValue.values || []).map(decodeFirestoreValue);
  if (value.mapValue) return decodeFirestoreFields(value.mapValue.fields || {});
  return null;
}
function decodeFirestoreFields(fields: Record<string, FirestoreValue>) {
  return Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [
      name,
      decodeFirestoreValue(value),
    ]),
  );
}
function decodeDocument(document: FirestoreDocument): ActivityDocument {
  return {
    ...decodeFirestoreFields(document.fields || {}),
    documentId: document.name.split("/").pop() || "",
  };
}
export function encodeFirestoreValue(value: unknown): FirestoreValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number")
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  if (Array.isArray(value))
    return { arrayValue: { values: value.map(encodeFirestoreValue) } };
  if (typeof value === "object")
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value).map(([key, entry]) => [
            key,
            encodeFirestoreValue(entry),
          ]),
        ),
      },
    };
  throw new Error("Unsupported Firestore value");
}

/** Every request uses the verified user's ID token. Firestore security rules
 * enforce the same access as the browser; this service has no admin bypass. */
export class UserActivityFirestore {
  private readonly root: string;
  private readonly documentRoot: string;
  constructor(
    private readonly token: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    const config = getFirebaseServerConfig();
    this.documentRoot =
      "projects/" + config.projectId + "/databases/(default)/documents";
    this.root = config.firestoreOrigin + "/v1/" + this.documentRoot;
  }
  private async request(
    path: string,
    body?: unknown,
    method = body ? "POST" : "GET",
  ) {
    const response = await this.fetcher(this.root + path, {
      method,
      headers: {
        Authorization: "Bearer " + this.token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new RecommendationRequestError(
        "Your recommendations are temporarily unavailable. Please try again.",
        response.status === 401 ? 401 : 503,
      );
    }
    return response.json();
  }
  async get(path: string): Promise<ActivityDocument | null> {
    const result = await this.request(
      "/" + path.split("/").map(encodeURIComponent).join("/"),
    );
    return result?.fields ? decodeDocument(result) : null;
  }
  async query(
    parent: string,
    collectionId: string,
    limit: number,
    options: { orderBy?: string; where?: unknown; fields?: string[] } = {},
  ): Promise<ActivityDocument[]> {
    const rows = await this.request(
      (parent
        ? "/" + parent.split("/").map(encodeURIComponent).join("/")
        : "") + ":runQuery",
      {
        structuredQuery: {
          from: [{ collectionId }],
          limit,
          ...(options.orderBy
            ? {
                orderBy: [
                  {
                    field: { fieldPath: options.orderBy },
                    direction: "DESCENDING",
                  },
                ],
              }
            : {}),
          ...(options.where ? { where: options.where } : {}),
          ...(options.fields
            ? {
                select: {
                  fields: options.fields.map((fieldPath) => ({ fieldPath })),
                },
              }
            : {}),
        },
      },
    );
    return (rows || []).flatMap((row: { document?: FirestoreDocument }) =>
      row.document ? [decodeDocument(row.document)] : [],
    );
  }
  async readLikedPosts(
    uid: string,
    postIds: string[],
  ): Promise<ActivityDocument[]> {
    if (!postIds.length) return [];
    const identifiers = {
      fieldFilter: {
        field: { fieldPath: "__name__" },
        op: "IN",
        value: {
          arrayValue: {
            values: postIds
              .slice(0, 20)
              .map((id) => ({
                referenceValue: this.documentRoot + "/posts/" + id,
              })),
          },
        },
      },
    };
    // A query over known IDs must still prove public visibility or ownership to
    // the rules. This excludes somebody else's subsequently private post.
    const results = await Promise.all([
      this.query("", "posts", 20, {
        fields: ["taggedMedia", "createdAt", "updatedAt"],
        where: {
          compositeFilter: {
            op: "AND",
            filters: [
              identifiers,
              {
                fieldFilter: {
                  field: { fieldPath: "visibility" },
                  op: "EQUAL",
                  value: { stringValue: "public" },
                },
              },
            ],
          },
        },
      }),
      this.query("", "posts", 20, {
        fields: ["taggedMedia", "createdAt", "updatedAt"],
        where: {
          compositeFilter: {
            op: "AND",
            filters: [
              identifiers,
              {
                fieldFilter: {
                  field: { fieldPath: "userId" },
                  op: "EQUAL",
                  value: { stringValue: uid },
                },
              },
            ],
          },
        },
      }),
    ]);
    return [
      ...new Map(
        results.flat().map((post) => [post.documentId, post]),
      ).values(),
    ];
  }
  async setPrivate(
    uid: string,
    documentId: string,
    data: Record<string, unknown>,
  ) {
    await this.request(
      "/users/" +
        encodeURIComponent(uid) +
        "/private/" +
        encodeURIComponent(documentId),
      {
        fields: Object.fromEntries(
          Object.entries(data).map(([key, value]) => [
            key,
            encodeFirestoreValue(value),
          ]),
        ),
      },
      "PATCH",
    );
  }
}
