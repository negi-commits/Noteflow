import { getDeviceId } from "./device";
import type {
  Note,
  Meeting,
  UpcomingReminder,
  NoteSource,
  PointStatus,
} from "./types";

// Resolve the backend base URL.
// Default: same origin ("") — the Next.js server proxies /api and /health to
// the FastAPI backend (see next.config.ts rewrites). This keeps everything on
// one origin, so a single HTTPS tunnel or deploy works with no CORS or
// mixed-content problems, and it works unchanged on a phone.
// Override with NEXT_PUBLIC_API_URL only to target a separate API origin.
export function apiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/$/, "");
  return "";
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("X-Device-Id", getDeviceId());
  if (init.body && !(init.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(
      "Cannot reach the server. Make sure the backend is running.",
      0
    );
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const detail =
      (data && (data.detail || data.message)) || `Request failed (${res.status})`;
    throw new ApiError(
      typeof detail === "string" ? detail : JSON.stringify(detail),
      res.status
    );
  }
  return data as T;
}

// ---- Transcription ----------------------------------------------------------
export async function transcribe(file: File): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  const data = await request<{ transcript: string }>("/api/transcribe", {
    method: "POST",
    body: form,
  });
  return data.transcript || "";
}

// ---- Notes ------------------------------------------------------------------
export function generatePoints(transcript: string, subject?: string) {
  return request<{ subject: string | null; points: string[]; model: string }>(
    "/api/notes/generate",
    { method: "POST", body: JSON.stringify({ transcript, subject }) }
  );
}

export function saveNote(payload: {
  title: string;
  source: NoteSource;
  original_transcript?: string;
  edited_transcript?: string;
  summary?: string;
  points: { content: string; status: PointStatus; sort_order: number }[];
}) {
  return request<Note>("/api/notes", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export const listNotes = () => request<Note[]>("/api/notes");
export const getNote = (id: string) => request<Note>(`/api/notes/${id}`);
export const deleteNote = (id: string) =>
  request<void>(`/api/notes/${id}`, { method: "DELETE" });

export const updateNote = (
  id: string,
  body: { title?: string; edited_transcript?: string; summary?: string }
) => request<Note>(`/api/notes/${id}`, { method: "PUT", body: JSON.stringify(body) });

export const updatePoint = (
  noteId: string,
  pointId: string,
  body: { content?: string; status?: PointStatus }
) =>
  request<Note>(`/api/notes/${noteId}/points/${pointId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });

// ---- Meetings ---------------------------------------------------------------
export const listMeetings = () => request<Meeting[]>("/api/meetings");
export const getMeeting = (id: string) => request<Meeting>(`/api/meetings/${id}`);

export function createMeeting(payload: {
  title: string;
  description?: string;
  start_time: string;
  end_time?: string | null;
  timezone: string;
  location?: string;
  meeting_link?: string;
  reminders: { minutes_before: number; label?: string }[];
}) {
  return request<Meeting>("/api/meetings", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export const updateMeeting = (id: string, payload: Record<string, unknown>) =>
  request<Meeting>(`/api/meetings/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });

export const completeMeeting = (id: string) =>
  request<Meeting>(`/api/meetings/${id}/complete`, { method: "POST" });

export const deleteMeeting = (id: string) =>
  request<void>(`/api/meetings/${id}`, { method: "DELETE" });

export const listUpcomingReminders = () =>
  request<UpcomingReminder[]>("/api/reminders");

export function parseMeetingVoice(transcript: string) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return request<{
    title: string;
    start_time: string;
    description: string;
    reminder_minutes: number[];
    transcript: string;
  }>("/api/meetings/parse", {
    method: "POST",
    body: JSON.stringify({ transcript, now: new Date().toISOString(), timezone }),
  });
}

// ---- Push -------------------------------------------------------------------
export const getVapidKey = () =>
  request<{ publicKey: string }>("/api/push/public-key");

export const subscribePush = (sub: PushSubscriptionJSON) =>
  request<{ success: boolean }>("/api/push/subscribe", {
    method: "POST",
    body: JSON.stringify(sub),
  });

export const unsubscribePush = (endpoint: string) =>
  request<{ success: boolean }>("/api/push/unsubscribe", {
    method: "POST",
    body: JSON.stringify({ endpoint }),
  });

export const sendTestPush = () =>
  request<{ success: boolean; sent: number }>("/api/push/test", {
    method: "POST",
  });

export const health = () =>
  request<{ status: string; push: boolean; groq_configured: boolean }>(
    "/health"
  ).catch(() => null);
