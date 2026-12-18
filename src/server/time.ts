import { HttpError } from "./http";

/**
 * Parse an ISO-8601 string into a Date. Strings without a zone designator are
 * treated as UTC (matching the old backend), never as server-local time.
 */
export function parseIso(value: string, field = "datetime"): Date {
  const v = value.trim();
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(v);
  const d = new Date(hasZone ? v : `${v}Z`);
  if (!v || Number.isNaN(d.getTime())) throw new HttpError(400, `Invalid ${field}.`);
  return d;
}

/** "15 minutes before", "1 hour before", "2 days before", "At meeting time". */
export function reminderLabel(minutes: number): string {
  if (minutes <= 0) return "At meeting time";
  if (minutes % 1440 === 0) {
    const d = minutes / 1440;
    return `${d} day${d > 1 ? "s" : ""} before`;
  }
  if (minutes % 60 === 0) {
    const h = minutes / 60;
    return `${h} hour${h > 1 ? "s" : ""} before`;
  }
  return `${minutes} minutes before`;
}

/** Format a UTC Date in an IANA zone, e.g. "Thu 17 Dec, 4:10 PM". */
export function friendlyLocal(date: Date, timeZone = "UTC"): string {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).formatToParts(date);
  } catch {
    return friendlyLocal(date, "UTC"); // unknown zone name
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const ampm = get("dayPeriod").toUpperCase();
  return `${get("weekday")} ${get("day")} ${get("month")}, ${get("hour")}:${get("minute")} ${ampm}`;
}
