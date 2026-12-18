// Supabase Storage via its REST API (no SDK), used only for recordings too
// large to send through a Vercel function (4.5 MB request-body limit).
//
// Flow: server creates a short-lived signed UPLOAD url -> browser PUTs the
// audio straight to Supabase -> server creates a signed READ url -> Deepgram
// downloads it -> server deletes the file. The service-role key never leaves
// the server.

import { env } from "./env";
import { HttpError } from "./http";

export const RECORDINGS_BUCKET = "recordings";

function config() {
  const url = env.supabaseUrl();
  const key = env.supabaseServiceKey();
  if (!url || !key) {
    throw new HttpError(
      501,
      "This recording is too long to upload directly. Long recordings need Supabase Storage " +
        "(set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server)."
    );
  }
  return { url, key };
}

async function storage(path: string, init: RequestInit = {}) {
  const { url, key } = config();
  // New Supabase secret keys ("sb_secret_...") go in the apikey header only.
  // Legacy service_role keys are JWTs ("eyJ...") and also work as a Bearer token.
  const isJwt = key.startsWith("eyJ");
  return fetch(`${url}/storage/v1${path}`, {
    ...init,
    headers: {
      apikey: key,
      ...(isJwt ? { Authorization: `Bearer ${key}` } : {}),
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

async function fail(res: Response, what: string): Promise<never> {
  const body = await res.json().catch(() => null);
  throw new HttpError(502, `${what} failed (${res.status}): ${body?.message ?? body?.error ?? "unknown error"}`);
}

let bucketReady = false;

/** Create the private bucket on first use (idempotent). */
export async function ensureBucket() {
  if (bucketReady) return;
  const existing = await storage(`/bucket/${RECORDINGS_BUCKET}`);
  if (!existing.ok) {
    const created = await storage("/bucket", {
      method: "POST",
      body: JSON.stringify({ id: RECORDINGS_BUCKET, name: RECORDINGS_BUCKET, public: false }),
    });
    if (!created.ok) {
      const body = await created.json().catch(() => null);
      if (!/exist|duplicate/i.test(JSON.stringify(body))) {
        throw new HttpError(502, `Creating storage bucket failed: ${body?.message ?? created.status}`);
      }
    }
  }
  bucketReady = true;
}

/** Signed URL the browser can PUT the file to (valid ~2 hours). */
export async function createSignedUploadUrl(objectPath: string): Promise<string> {
  await ensureBucket();
  const res = await storage(`/object/upload/sign/${RECORDINGS_BUCKET}/${objectPath}`, {
    method: "POST",
    body: "{}",
  });
  if (!res.ok) await fail(res, "Creating upload URL");
  const { url } = await res.json();
  return `${config().url}/storage/v1${url}`;
}

/** Signed URL Deepgram can GET the file from. */
export async function createSignedReadUrl(objectPath: string, expiresIn = 900): Promise<string> {
  const res = await storage(`/object/sign/${RECORDINGS_BUCKET}/${objectPath}`, {
    method: "POST",
    body: JSON.stringify({ expiresIn }),
  });
  if (!res.ok) await fail(res, "Creating download URL");
  const { signedURL } = await res.json();
  return `${config().url}/storage/v1${signedURL}`;
}

export async function removeObject(objectPath: string) {
  await storage(`/object/${RECORDINGS_BUCKET}`, {
    method: "DELETE",
    body: JSON.stringify({ prefixes: [objectPath] }),
  }).catch(() => {});
}

/** Uploads are namespaced per device so one device can't touch another's. */
export const devicePrefix = (device: string) => device.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);

export function extensionFor(type: string) {
  if (type.includes("mp4") || type.includes("m4a")) return "m4a";
  if (type.includes("mpeg") || type.includes("mp3") || type.includes("mpga")) return "mp3";
  if (type.includes("wav")) return "wav";
  if (type.includes("ogg")) return "ogg";
  if (type.includes("flac")) return "flac";
  return "webm";
}
