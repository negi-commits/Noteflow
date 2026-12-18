// HTTP helpers shared by every route handler.
//
// Errors use the same `{ "detail": "..." }` shape the old FastAPI backend
// returned, so the frontend's error handling (src/lib/api.ts) is unchanged.

import { NextResponse } from "next/server";
import type { ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status });
}

export function noContent() {
  return new Response(null, { status: 204 });
}

/** Parse + validate a JSON body. Throws 400 (bad JSON) or 422 (bad shape). */
export async function parseJson<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let raw: unknown = {};
  const text = await req.text();
  if (text.trim()) {
    try {
      raw = JSON.parse(text);
    } catch {
      throw new HttpError(400, "Invalid JSON body.");
    }
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const msg = result.error.issues
      .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
      .join("; ");
    throw new HttpError(422, msg);
  }
  return result.data;
}

type Ctx<P> = { params: Promise<P> };
type Handler<P> = (req: Request, ctx: Ctx<P>) => Promise<Response>;

/** Wrap a route handler so thrown errors become `{detail}` JSON responses. */
export function route<P = Record<string, string>>(fn: Handler<P>): Handler<P> {
  return async (req, ctx) => {
    try {
      return await fn(req, ctx);
    } catch (err) {
      if (err instanceof HttpError) return json({ detail: err.message }, err.status);
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} failed:`, err);
      return json({ detail: "An unexpected server error occurred." }, 500);
    }
  };
}
