// Stable per-device identity for the no-auth prototype.
// Generated once and stored in localStorage; sent on every API request.

const KEY = "noteflow-device-id";

export function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  let id = window.localStorage.getItem(KEY);
  if (!id) {
    id =
      (crypto.randomUUID && crypto.randomUUID()) ||
      `dev-${Math.random().toString(36).slice(2)}${Date.now()}`;
    window.localStorage.setItem(KEY, id);
  }
  return id;
}
