// Reminder scheduler entry point. Called every minute by Supabase pg_cron
// (POST) or Vercel Cron (GET). Requires "Authorization: Bearer <CRON_SECRET>".

import { timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";
import { HttpError, json, route } from "@/server/http";
import { runReminderSweep } from "@/server/services/reminderSweep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorize(req: Request) {
  const secret = env.cronSecret();
  if (!secret) throw new HttpError(500, "CRON_SECRET is not configured on the server.");
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new HttpError(401, "Unauthorized.");
  }
}

const handler = route(async (req) => {
  authorize(req);
  return json(await runReminderSweep());
});

export const GET = handler;
export const POST = handler;
