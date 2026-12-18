import { getDeviceId } from "./device";
import type {
  Note,
  Meeting,
  UpcomingReminder,
  NoteSource,
  PointStatus,
} from "./types";

// The API lives in this same Next.js app (src/app/api/*), so every request is
// same-origin: no base URL, no CORS, and it works unchanged on a phone.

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
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  let data: { detail?: unknown; message?: unknown } | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Not JSON (e.g. a platform error page). Never surface raw HTML/text.
    if (!res.ok) {
      throw new ApiError(
        res.status === 413
          ? "That recording is too large to upload."
          : `The server returned an error (${res.status}). Please try again.`,
        res.status
      );
    }
    throw new ApiError("The server returned an unexpected response.", res.status);
  }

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
// Vercel functions accept request bodies up to 4.5 MB (~3 min of audio), so
// larger recordings are uploaded straight to Supabase Storage via a signed URL
// and transcribed from there.
const DIRECT_UPLOAD_LIMIT = 4_000_000;

export async function transcribe(file: File): Promise<string> {
  if (file.size > DIRECT_UPLOAD_LIMIT) return transcribeViaStorage(file);
  const form = new FormData();
  form.append("file", file);
  const data = await request<{ transcript: string }>("/api/transcribe", {
    method: "POST",
    body: form,
  });
  return data.transcript || "";
}

async function transcribeViaStorage(file: File): Promise<string> {
  const contentType = file.type || "audio/webm";
  const { uploadUrl, path } = await request<{ uploadUrl: string; path: string }>(
    "/api/transcribe/upload-url",
    { method: "POST", body: JSON.stringify({ contentType }) }
  );

  let put: Response;
  try {
    put = await fetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType, "x-upsert": "false" },
      body: file,
    });
  } catch {
    throw new ApiError("Uploading the recording failed. Check your connection and try again.", 0);
  }
  if (!put.ok) throw new ApiError(`Uploading the recording failed (${put.status}).`, put.status);

  const data = await request<{ transcript: string }>("/api/transcribe/from-storage", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
  return data.transcript || "";
}

// ---- Notes ------------------------------------------------------------------
export function generatePoints(transcript: string, subject?: string) {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return request<{
    subject: string | null;
    points: string[];
    model: string;
    title: string;
    meetings: { title: string; start_time: string; time_given: boolean }[];
  }>("/api/notes/generate", {
    method: "POST",
    body: JSON.stringify({ transcript, subject, now: new Date().toISOString(), timezone }),
  });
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
