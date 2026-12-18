// No-auth identity: every row is scoped to the X-Device-Id the client sends.
// This is the prototype's data-ownership boundary (see README).

import { HttpError } from "./http";

export function deviceId(req: Request): string {
  const id = req.headers.get("x-device-id");
  if (!id || id.length < 8) {
    throw new HttpError(400, "Missing or invalid X-Device-Id header.");
  }
  return id;
}
