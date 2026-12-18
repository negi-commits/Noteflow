// Health/status for the Settings page: is the server up, and which features
// are configured. Same shape as the old FastAPI /health, plus extra flags.

import { db } from "@/server/db";
import { env } from "@/server/env";
import { json } from "@/server/http";
import { pushAvailable } from "@/server/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  let database = false;
  try {
    await db()`select 1`;
    database = true;
  } catch {
    /* reported below */
  }
  return json({
    status: database ? "healthy" : "degraded",
    push: pushAvailable(),
    ai_model: env.groqModel(),
    groq_configured: env.hasGroq(),
    deepgram_configured: env.hasDeepgram(),
    database,
    long_recordings: Boolean(env.supabaseUrl() && env.supabaseServiceKey()),
  });
}
