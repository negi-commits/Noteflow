// Server-side configuration. Read lazily so a missing optional key only fails
// the feature that needs it, with a clear message, instead of the whole app.

import { HttpError } from "./http";

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new HttpError(500, `${name} is not configured on the server.`);
  return value;
}

function optional(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export const env = {
  databaseUrl: () => required("DATABASE_URL"),

  // Speech-to-text (Deepgram) and note generation (Groq).
  deepgramKey: () => required("DEEPGRAM_API_KEY"),
  groqKey: () => required("GROQ_API_KEY"),
  groqModel: () => optional("GROQ_CHAT_MODEL") ?? "openai/gpt-oss-120b",
  hasGroq: () => Boolean(optional("GROQ_API_KEY")),
  hasDeepgram: () => Boolean(optional("DEEPGRAM_API_KEY")),

  // Web Push. VAPID_PRIVATE_KEY may be PEM text, base64 of the PEM file, or a
  // raw base64url P-256 private key.
  vapidPrivateKey: () => optional("VAPID_PRIVATE_KEY"),
  vapidSubject: () => optional("VAPID_SUBJECT") ?? "mailto:admin@noteflow.local",

  // Shared secret the scheduler (Supabase pg_cron / Vercel Cron) must send.
  cronSecret: () => optional("CRON_SECRET"),

  // Optional: Supabase Storage, used for recordings too large to upload
  // through a Vercel function (4.5 MB request limit).
  supabaseUrl: () => optional("SUPABASE_URL")?.replace(/\/$/, ""),
  supabaseServiceKey: () => optional("SUPABASE_SERVICE_ROLE_KEY"),
};
