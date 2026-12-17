import { getVapidKey, subscribePush, unsubscribePush } from "./api";

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

type EnableResult = { ok: true } | { ok: false; reason: string };

export async function enablePush(): Promise<EnableResult> {
  if (!pushSupported()) {
    return { ok: false, reason: "This browser does not support push notifications." };
  }

  // 1. Permission
  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission === "denied") {
    return {
      ok: false,
      reason:
        "Notifications are blocked for this site. Open the browser site settings (lock icon → Notifications) and set it to Allow, then try again.",
    };
  }
  if (permission !== "granted") {
    return { ok: false, reason: "Notification permission was not granted." };
  }

  // 2. Service worker must be registered + ready
  await registerServiceWorker();
  let reg: ServiceWorkerRegistration;
  try {
    reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, rej) =>
        setTimeout(() => rej(new Error("timeout")), 8000)
      ),
    ]);
  } catch {
    return {
      ok: false,
      reason:
        "The service worker didn't activate. Fully close and reopen the app (on iPhone, open it from the Home Screen icon) and try again.",
    };
  }

  // 3. VAPID public key from the server
  let key: string;
  try {
    key = (await getVapidKey()).publicKey;
  } catch {
    return { ok: false, reason: "The server is not configured for push notifications." };
  }
  const appKey = urlBase64ToUint8Array(key) as unknown as BufferSource;

  // 4. Subscribe (handle an existing subscription made with a different key)
  async function freshSubscribe(): Promise<PushSubscription> {
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey });
  }

  try {
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await freshSubscribe();
    }
    await subscribePush(sub.toJSON() as PushSubscriptionJSON);
    return { ok: true };
  } catch (e) {
    const err = e as DOMException;
    const msg = err?.message || String(e);
    // Existing subscription uses a different applicationServerKey → replace it.
    if (
      err?.name === "InvalidStateError" ||
      /different applicationServerKey|already exists/i.test(msg)
    ) {
      try {
        const old = await reg.pushManager.getSubscription();
        if (old) await old.unsubscribe();
        const sub = await freshSubscribe();
        await subscribePush(sub.toJSON() as PushSubscriptionJSON);
        return { ok: true };
      } catch (e2) {
        return { ok: false, reason: `Could not subscribe: ${(e2 as Error).message || e2}` };
      }
    }
    // Surface the real reason instead of failing silently.
    return {
      ok: false,
      reason: `Could not subscribe to push: ${err?.name ? err.name + " — " : ""}${msg}`,
    };
  }
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (sub) {
    try {
      await unsubscribePush(sub.endpoint);
    } catch {
      /* ignore */
    }
    await sub.unsubscribe();
  }
}
