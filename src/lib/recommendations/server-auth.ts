import { createHash, createPublicKey, verify } from "node:crypto";
import { firebaseConfig } from "../../firebase/config";
import { RecommendationMemo } from "./cache";

export class RecommendationRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export interface FirebaseServerConfig {
  projectId: string;
  apiKey: string;
  authOrigin: string;
  firestoreOrigin: string;
  emulator?: boolean;
}

export function getFirebaseServerConfig(): FirebaseServerConfig {
  const emulator = process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true";
  return {
    projectId: emulator ? "demo-yml" : firebaseConfig.projectId,
    apiKey: firebaseConfig.apiKey,
    authOrigin: emulator
      ? "http://127.0.0.1:9099/identitytoolkit.googleapis.com"
      : "https://identitytoolkit.googleapis.com",
    firestoreOrigin: emulator
      ? "http://127.0.0.1:8080"
      : "https://firestore.googleapis.com",
    emulator,
  };
}

const CERTIFICATE_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
type TokenClaims = {
  sub?: unknown;
  aud?: unknown;
  iss?: unknown;
  exp?: unknown;
  iat?: unknown;
  auth_time?: unknown;
  nbf?: unknown;
};

/** Firebase's documented RS256 checks use Google's public certificates, so no
 * service account or billing-enabled server infrastructure is required. */
export function createTokenVerifier(
  config: FirebaseServerConfig,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
) {
  const verified = new RecommendationMemo<string>(200, now);
  let certificateCache:
    | { keys: Record<string, string>; expiresAt: number }
    | undefined;
  let certificateRequest: Promise<Record<string, string>> | undefined;
  const local =
    config.emulator === true &&
    config.projectId === "demo-yml" &&
    config.authOrigin.startsWith("http://127.0.0.1:9099/");
  const invalid = () =>
    new RecommendationRequestError("Please sign in again.", 401);
  async function publicCertificates() {
    if (certificateCache && certificateCache.expiresAt > now())
      return certificateCache.keys;
    if (certificateRequest) return certificateRequest;
    certificateRequest = (async () => {
      let response: Response;
      try {
        response = await fetcher(CERTIFICATE_URL, {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
      } catch {
        throw new RecommendationRequestError(
          "Sign-in is temporarily unavailable. Please try again.",
          503,
        );
      }
      if (!response.ok)
        throw new RecommendationRequestError(
          "Sign-in is temporarily unavailable. Please try again.",
          503,
        );
      const data: unknown = await response.json();
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw new RecommendationRequestError(
          "Sign-in is temporarily unavailable. Please try again.",
          503,
        );
      const keys = Object.fromEntries(
        Object.entries(data).filter(
          ([, certificate]) => typeof certificate === "string",
        ),
      ) as Record<string, string>;
      if (!Object.keys(keys).length)
        throw new RecommendationRequestError(
          "Sign-in is temporarily unavailable. Please try again.",
          503,
        );
      const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(
        response.headers.get("cache-control") || "",
      );
      // Google's expiration takes precedence over the initial in-flight TTL.
      certificateCache = {
        keys,
        expiresAt:
          now() +
          (maxAge ? Math.max(0, Number(maxAge[1]) * 1000) : 60 * 60 * 1000),
      };
      return keys;
    })();
    try {
      return await certificateRequest;
    } finally {
      certificateRequest = undefined;
    }
  }
  return async (
    authorization: string | null,
  ): Promise<{ uid: string; token: string }> => {
    if (!authorization?.startsWith("Bearer "))
      throw new RecommendationRequestError(
        "Please sign in to see your recommendations.",
        401,
      );
    const token = authorization.slice(7);
    const pieces = token.split(".");
    if (
      token.length > 16384 ||
      pieces.length !== 3 ||
      !pieces[0] ||
      !pieces[1] ||
      pieces.some((piece) => !/^[A-Za-z0-9_-]*$/.test(piece))
    )
      throw invalid();
    let header: { alg?: unknown; kid?: unknown }, claims: TokenClaims;
    try {
      header = JSON.parse(Buffer.from(pieces[0], "base64url").toString("utf8"));
      claims = JSON.parse(Buffer.from(pieces[1], "base64url").toString("utf8"));
    } catch {
      throw invalid();
    }
    const seconds = now() / 1000;
    if (
      !header ||
      !claims ||
      typeof header !== "object" ||
      typeof claims !== "object" ||
      typeof claims.sub !== "string" ||
      !claims.sub ||
      claims.sub.length > 128 ||
      /[\/\u0000-\u001f]/.test(claims.sub) ||
      claims.aud !== config.projectId ||
      claims.iss !== "https://securetoken.google.com/" + config.projectId ||
      typeof claims.exp !== "number" ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= seconds ||
      typeof claims.iat !== "number" ||
      !Number.isFinite(claims.iat) ||
      claims.iat > seconds ||
      typeof claims.auth_time !== "number" ||
      !Number.isFinite(claims.auth_time) ||
      claims.auth_time > seconds ||
      (claims.nbf !== undefined &&
        (typeof claims.nbf !== "number" ||
          !Number.isFinite(claims.nbf) ||
          claims.nbf > seconds))
    )
      throw invalid();
    if (
      local
        ? header.alg !== "none" || pieces[2] !== ""
        : header.alg !== "RS256" ||
          typeof header.kid !== "string" ||
          !header.kid ||
          !pieces[2]
    )
      throw invalid();
    const tokenHash = createHash("sha256").update(token).digest("hex");
    let uid = verified.get(tokenHash);
    if (!uid) {
      if (local) {
        const response = await fetcher(
          config.authOrigin + "/v1/accounts:lookup?key=" + config.apiKey,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ idToken: token }),
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          },
        );
        if (!response.ok) throw invalid();
        const account = (await response.json()).users?.[0];
        if (account?.localId !== claims.sub || account.disabled === true)
          throw invalid();
      } else {
        const keys = await publicCertificates();
        const certificate = keys[header.kid as string];
        if (!certificate) throw invalid();
        let signed = false;
        try {
          signed = verify(
            "RSA-SHA256",
            Buffer.from(pieces[0] + "." + pieces[1]),
            createPublicKey(certificate),
            Buffer.from(pieces[2], "base64url"),
          );
        } catch {
          throw invalid();
        }
        if (!signed) throw invalid();
      }
      uid = claims.sub;
      verified.set(
        tokenHash,
        uid,
        Math.min(5 * 60 * 1000, claims.exp * 1000 - now()),
      );
    }
    return { uid, token };
  };
}

const tokenVerifiers = new Map<
  string,
  ReturnType<typeof createTokenVerifier>
>();
export function verifyRecommendationUser(authorization: string | null) {
  const config = getFirebaseServerConfig();
  let verifier = tokenVerifiers.get(config.projectId);
  if (!verifier) {
    verifier = createTokenVerifier(config);
    tokenVerifiers.set(config.projectId, verifier);
  }
  return verifier(authorization);
}
