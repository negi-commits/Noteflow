// Web Push (VAPID) with the `web-push` library.
//
// VAPID_PRIVATE_KEY can be the PEM the old Python backend generated (as text,
// or base64 of the .pem file) or a raw base64url P-256 key. Keeping the same
// key means existing phone subscriptions stay valid after the migration.

import { createECDH, createPrivateKey } from "node:crypto";
import { sendNotification } from "web-push"; // v4 has named exports only
import { env } from "./env";

type Vapid = { publicKey: string; privateKey: string; subject: string };
let cached: Vapid | null | undefined;

function loadVapid(): Vapid | null {
  if (cached !== undefined) return cached;
  const raw = env.vapidPrivateKey();
  if (!raw) return (cached = null);
  try {
    let pem: string | null = null;
    if (raw.includes("BEGIN")) {
      pem = raw.replace(/\\n/g, "\n");
    } else {
      const decoded = Buffer.from(raw, "base64").toString("utf8");
      if (decoded.includes("BEGIN")) pem = decoded;
    }
    const d = pem
      ? Buffer.from((createPrivateKey(pem).export({ format: "jwk" }) as JsonWebKey).d!, "base64url")
      : Buffer.from(raw, "base64url"); // raw 32-byte private key
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(d);
    cached = {
      publicKey: ecdh.getPublicKey().toString("base64url"),
      privateKey: d.toString("base64url"),
      subject: env.vapidSubject(),
    };
  } catch (err) {
    console.error("VAPID_PRIVATE_KEY is invalid; push disabled:", (err as Error).message);
    cached = null;
  }
  return cached;
}

export const pushAvailable = () => loadVapid() !== null;
export const vapidPublicKey = () => loadVapid()?.publicKey ?? null;

export type StoredSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };

/** Send one push. status 404/410 means the subscription is gone. */
export async function sendPush(
  subscription: StoredSubscription,
  payload: object
): Promise<{ ok: boolean; status: number | null }> {
  const v = loadVapid();
  if (!v) return { ok: false, status: null };
  try {
    const res = await sendNotification(subscription, JSON.stringify(payload), {
      TTL: 3600,
      vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey },
    });
    return { ok: true, status: res.statusCode };
  } catch (err) {
    const status = (err as { statusCode?: number }).statusCode ?? null;
    console.warn(`Push failed (status=${status}): ${(err as Error).message}`);
    return { ok: false, status };
  }
}
