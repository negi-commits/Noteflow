// Postgres (Supabase) client.
//
// - prepare:false is required by Supabase's transaction pooler (port 6543).
// - One client per serverless instance, cached on globalThis so dev hot-reload
//   doesn't open a new pool on every edit.
// - Timestamp columns are `timestamp without time zone` holding UTC. postgres
//   reads them back as correct UTC Dates; for writes we send naive UTC strings
//   (see pgTs) so nothing depends on the session time zone.

import postgres from "postgres";
import { env } from "./env";

type Sql = ReturnType<typeof postgres>;
const globalForDb = globalThis as unknown as { __noteflowSql?: Sql };

export function db(): Sql {
  if (!globalForDb.__noteflowSql) {
    const url = env.databaseUrl();
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    globalForDb.__noteflowSql = postgres(url, {
      prepare: false,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 15,
      ssl: local ? false : "require",
      onnotice: () => {},
    });
  }
  return globalForDb.__noteflowSql;
}

/** Date -> "YYYY-MM-DD HH:MM:SS.mmm" in UTC, for timestamp-without-tz columns. */
export function pgTs(d: Date): string {
  return d.toISOString().replace("T", " ").replace("Z", "");
}

/** Date -> ISO-8601 UTC string with a trailing Z (or null). */
export function isoZ(d: Date | null | undefined): string | null {
  return d ? new Date(d).toISOString() : null;
}

export const newId = () => crypto.randomUUID();
