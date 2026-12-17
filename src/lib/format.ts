import type { Meeting } from "./types";

export function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(d);
}

export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(iso)
  );
}

export function formatTimeOnly(iso: string): string {
  return new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(
    new Date(iso)
  );
}

export function relativeFromNow(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const mins = Math.round(abs / 60000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const sign = diffMs >= 0 ? 1 : -1;
  if (mins < 60) return rtf.format(sign * mins, "minute");
  const hours = Math.round(mins / 60);
  if (hours < 24) return rtf.format(sign * hours, "hour");
  const days = Math.round(hours / 24);
  return rtf.format(sign * days, "day");
}

export interface GroupedMeetings {
  today: Meeting[];
  tomorrow: Meeting[];
  upcoming: Meeting[];
  past: Meeting[];
  completed: Meeting[];
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function groupMeetings(meetings: Meeting[]): GroupedMeetings {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);

  const g: GroupedMeetings = {
    today: [],
    tomorrow: [],
    upcoming: [],
    past: [],
    completed: [],
  };

  for (const m of meetings) {
    if (m.status === "completed") {
      g.completed.push(m);
      continue;
    }
    const start = new Date(m.start_time);
    if (sameDay(start, now)) g.today.push(m);
    else if (sameDay(start, tomorrow)) g.tomorrow.push(m);
    else if (start.getTime() > now.getTime()) g.upcoming.push(m);
    else g.past.push(m);
  }
  return g;
}
