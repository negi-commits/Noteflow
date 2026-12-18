"use client";

import { useEffect, useRef, useState } from "react";
import {
  CalendarClock, Plus, Trash2, Pencil, Check, X, MapPin, Link2, Bell, Loader2,
  CheckCircle2, Mic, Square, Sparkles, AlertCircle,
} from "lucide-react";
import {
  listMeetings, createMeeting, updateMeeting, completeMeeting, deleteMeeting,
  transcribe, parseMeetingVoice, ApiError,
} from "@/lib/api";
import type { Meeting } from "@/lib/types";
import { groupMeetings, formatDateTime } from "@/lib/format";
import ConfirmModal from "@/components/ConfirmModal";

const REMINDER_OPTIONS = [
  { minutes: 0, label: "At meeting time" },
  { minutes: 5, label: "5 minutes before" },
  { minutes: 15, label: "15 minutes before" },
  { minutes: 30, label: "30 minutes before" },
  { minutes: 60, label: "1 hour before" },
  { minutes: 1440, label: "1 day before" },
];

const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

export default function MeetingsPage() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [form, setForm] = useState<Meeting | "new" | null>(null);
  const [confirmDel, setConfirmDel] = useState<Meeting | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);

  async function refresh() {
    try {
      setMeetings(await listMeetings());
      setOffline(false);
    } catch (e) {
      setOffline(e instanceof ApiError && e.status === 0);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    refresh();
  }, []);

  const groups = groupMeetings(meetings);
  const sections: [string, Meeting[]][] = [
    ["Today", groups.today],
    ["Tomorrow", groups.tomorrow],
    ["Upcoming", groups.upcoming],
    ["Past", groups.past],
    ["Completed", groups.completed],
  ];
  const isEmpty = meetings.length === 0;

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Meetings</h1>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setVoiceOpen(true)}
            aria-label="Set a reminder by voice"
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm font-semibold text-blue-700 active:scale-95"
          >
            <Mic size={16} /> Speak
          </button>
          <button
            onClick={() => setForm("new")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2.5 text-sm font-semibold text-white active:scale-95"
          >
            <Plus size={16} /> New
          </button>
        </div>
      </div>
      <p className="mt-1 text-sm text-slate-500">Schedule meetings, or tap Speak to set a reminder by voice.</p>

      {offline && (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          Can’t reach the backend. Start it in the <code>backend</code> folder.
        </div>
      )}

      {loading ? (
        <div className="mt-5 space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          ))}
        </div>
      ) : isEmpty ? (
        <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <CalendarClock className="mx-auto text-slate-300" size={28} />
          <p className="mt-2 font-semibold">No meetings scheduled</p>
          <p className="mt-1 text-sm text-slate-500">Create one to get a reminder before it starts.</p>
        </div>
      ) : (
        sections.map(([label, items]) =>
          items.length === 0 ? null : (
            <section key={label} className="mt-6">
              <h2 className="mb-2 text-sm font-bold text-slate-500">{label.toUpperCase()}</h2>
              <div className="space-y-3">
                {items.map((m) => (
                  <MeetingCard
                    key={m.id}
                    meeting={m}
                    onEdit={() => setForm(m)}
                    onDelete={() => setConfirmDel(m)}
                    onComplete={async () => {
                      await completeMeeting(m.id);
                      refresh();
                    }}
                  />
                ))}
              </div>
            </section>
          )
        )
      )}

      {form && (
        <MeetingForm
          meeting={form === "new" ? null : form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            refresh();
          }}
        />
      )}

      {confirmDel && (
        <ConfirmModal
          title="Delete meeting?"
          body="This removes the meeting and cancels its reminders. This cannot be undone."
          confirmLabel="Delete"
          onCancel={() => setConfirmDel(null)}
          onConfirm={async () => {
            await deleteMeeting(confirmDel.id);
            setConfirmDel(null);
            refresh();
          }}
        />
      )}

      {voiceOpen && (
        <VoiceMeetingModal
          onClose={() => setVoiceOpen(false)}
          onSaved={() => {
            setVoiceOpen(false);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function fmtLocalDate(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function VoiceMeetingModal({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [stage, setStage] = useState<"idle" | "recording" | "processing" | "form">("idle");
  const [error, setError] = useState("");
  const [transcript, setTranscript] = useState("");
  const [prefill, setPrefill] = useState<MeetingPrefill | null>(null);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  async function start() {
    setError("");
    chunksRef.current = [];
    try {
      // Reuse one mic stream per modal: re-opening it per take makes iPhone
      // record silence from the second take on. Released when the modal closes.
      const current = streamRef.current;
      const usable = current?.getAudioTracks().some((t) => t.readyState === "live" && !t.muted);
      const stream =
        current && usable
          ? current
          : await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
      if (stream !== current) current?.getTracks().forEach((t) => t.stop());
      streamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        // Mic stays open for a retry; the unmount effect releases it.
        const type = rec.mimeType || mime || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size === 0) {
          setError("No audio captured. Please try again.");
          setStage("idle");
          return;
        }
        await process(blob, type);
      };
      rec.start();
      setStage("recording");
    } catch (e) {
      const err = e as DOMException;
      setError(
        err?.name === "NotAllowedError"
          ? "Microphone access was denied. Allow it and try again."
          : "Could not start recording."
      );
      setStage("idle");
    }
  }

  function stop() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
      setStage("processing");
    }
  }

  async function process(blob: Blob, type: string) {
    setStage("processing");
    setError("");
    try {
      const ext = type.includes("mp4") ? "m4a" : "webm";
      const file = new File([blob], `reminder.${ext}`, { type });
      const text = await transcribe(file);
      setTranscript(text);
      if (!text.trim()) {
        setError("Couldn't hear anything. Please try again.");
        setStage("idle");
        return;
      }
      const parsed = await parseMeetingVoice(text);
      const d = new Date(parsed.start_time);
      if (isNaN(d.getTime())) {
        setError("Couldn't work out a time from that. Try saying a date and time.");
        setStage("idle");
        return;
      }
      const known = REMINDER_OPTIONS.map((o) => o.minutes);
      const reminderMinutes = parsed.reminder_minutes.filter((m) => known.includes(m));
      setPrefill({
        title: parsed.title,
        date: fmtLocalDate(d),
        time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
        description: parsed.description,
        reminderMinutes: reminderMinutes.length ? reminderMinutes : [15],
      });
      // Done with the mic: release it before showing the form.
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setStage("form");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not understand that. Please try again.");
      setStage("idle");
    }
  }

  // Once parsed, hand off to the normal form (prefilled) for confirmation.
  if (stage === "form" && prefill) {
    return <MeetingForm meeting={null} prefill={prefill} onClose={onClose} onSaved={onSaved} />;
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-slate-200 p-4">
        <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
          <X size={20} />
        </button>
        <h1 className="font-bold">Set a reminder by voice</h1>
      </div>

      <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
        <div
          className={`flex h-28 w-28 items-center justify-center rounded-full ${
            stage === "recording" ? "bg-red-600 recording-pulse" : "bg-blue-600"
          } text-white`}
        >
          {stage === "processing" ? <Loader2 className="animate-spin" size={44} /> : <Mic size={44} />}
        </div>

        <p className="mt-6 text-lg font-semibold">
          {stage === "recording"
            ? "Listening…"
            : stage === "processing"
            ? "Understanding…"
            : "Tap and say your reminder"}
        </p>
        <p className="mt-2 max-w-xs text-sm text-slate-500">
          {stage === "processing"
            ? "Transcribing and working out the time."
            : stage === "recording"
            ? "Tap stop when you're done."
            : "e.g. “Remind me to call the client tomorrow at 3 pm, 15 minutes before.”"}
        </p>

        {transcript && stage !== "form" && (
          <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm italic text-slate-600">“{transcript}”</p>
        )}

        <div className="mt-8">
          {stage === "idle" && (
            <button
              onClick={start}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-3.5 font-semibold text-white active:scale-95"
            >
              <Mic size={18} /> Start speaking
            </button>
          )}
          {stage === "recording" && (
            <button
              onClick={stop}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-6 py-3.5 font-semibold text-white active:scale-95"
            >
              <Square size={16} /> Stop
            </button>
          )}
          {stage === "processing" && (
            <span className="inline-flex items-center gap-2 text-blue-700">
              <Sparkles size={18} /> Parsing your reminder…
            </span>
          )}
        </div>

        {error && (
          <div className="mt-6 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-left text-sm text-red-700">
            <AlertCircle size={18} className="mt-0.5 shrink-0" /> <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function MeetingCard({
  meeting,
  onEdit,
  onDelete,
  onComplete,
}: {
  meeting: Meeting;
  onEdit: () => void;
  onDelete: () => void;
  onComplete: () => void;
}) {
  const pendingReminders = meeting.reminders.filter((r) => r.status === "pending");
  const done = meeting.status === "completed";
  return (
    <div className={`rounded-2xl border p-4 ${done ? "border-slate-200 bg-slate-50" : "border-slate-200 bg-white"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={`font-semibold ${done ? "text-slate-500 line-through" : ""}`}>{meeting.title}</p>
          <p className="mt-0.5 text-sm text-slate-500">{formatDateTime(meeting.start_time)}</p>
        </div>
        {done && <CheckCircle2 className="shrink-0 text-emerald-500" size={20} />}
      </div>

      {meeting.description && (
        <p className="mt-2 line-clamp-2 text-sm text-slate-500">{meeting.description}</p>
      )}

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
        {meeting.location && (
          <span className="inline-flex items-center gap-1">
            <MapPin size={12} /> {meeting.location}
          </span>
        )}
        {meeting.meeting_link && (
          <a href={meeting.meeting_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600">
            <Link2 size={12} /> Join link
          </a>
        )}
        {pendingReminders.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <Bell size={12} /> {pendingReminders.length} reminder(s)
          </span>
        )}
      </div>

      {!done && (
        <div className="mt-3 flex gap-2">
          <button onClick={onComplete} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 active:scale-95">
            <Check size={14} /> Complete
          </button>
          <button onClick={onEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 active:scale-95">
            <Pencil size={14} /> Edit
          </button>
          <button onClick={onDelete} className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 active:scale-95">
            <Trash2 size={14} /> Delete
          </button>
        </div>
      )}
    </div>
  );
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export interface MeetingPrefill {
  title: string;
  date: string;
  time: string;
  description: string;
  reminderMinutes: number[];
}

function MeetingForm({
  meeting,
  prefill,
  onClose,
  onSaved,
}: {
  meeting: Meeting | null;
  prefill?: MeetingPrefill;
  onClose: () => void;
  onSaved: () => void;
}) {
  const start = meeting ? new Date(meeting.start_time) : null;
  const [title, setTitle] = useState(meeting?.title ?? prefill?.title ?? "");
  const [date, setDate] = useState(
    start
      ? `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`
      : prefill?.date ?? new Date().toISOString().slice(0, 10)
  );
  const [time, setTime] = useState(
    start ? `${pad(start.getHours())}:${pad(start.getMinutes())}` : prefill?.time ?? "09:00"
  );
  const [description, setDescription] = useState(meeting?.description ?? prefill?.description ?? "");
  const [location, setLocation] = useState(meeting?.location ?? "");
  const [link, setLink] = useState(meeting?.meeting_link ?? "");
  const [selected, setSelected] = useState<number[]>(
    meeting
      ? REMINDER_OPTIONS.filter((o) =>
          meeting.reminders.some((r) => r.offset_label === o.label)
        ).map((o) => o.minutes)
      : prefill?.reminderMinutes ?? [15]
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function toggle(min: number) {
    setSelected((prev) => (prev.includes(min) ? prev.filter((m) => m !== min) : [...prev, min]));
  }

  async function submit() {
    if (!title.trim()) {
      setError("Please enter a meeting title.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const startLocal = new Date(`${date}T${time || "09:00"}`);
      if (isNaN(startLocal.getTime())) {
        setError("Please choose a valid date and time.");
        setBusy(false);
        return;
      }
      const payload = {
        title: title.trim(),
        description,
        start_time: startLocal.toISOString(),
        timezone: LOCAL_TZ,
        location,
        meeting_link: link,
        reminders: selected.map((m) => ({ minutes_before: m })),
      };
      if (meeting) await updateMeeting(meeting.id, payload);
      else await createMeeting(payload);
      onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save the meeting.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-slate-200 p-4">
        <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
          <X size={20} />
        </button>
        <h1 className="font-bold">{meeting ? "Edit meeting" : "New meeting"}</h1>
        <button
          onClick={submit}
          disabled={busy}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 active:scale-95"
        >
          {busy ? <Loader2 className="animate-spin" size={16} /> : <Check size={16} />} Save
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        <Field label="Meeting title" required>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className="fld" placeholder="e.g. CRM Automation Review" autoFocus />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date" required>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="fld" />
          </Field>
          <Field label="Start time" required>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="fld" />
          </Field>
        </div>
        <Field label="Description">
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="fld resize-y" />
        </Field>
        <Field label="Location (optional)">
          <input value={location} onChange={(e) => setLocation(e.target.value)} className="fld" placeholder="Room 3 / Office" />
        </Field>
        <Field label="Meeting link (optional)">
          <input value={link} onChange={(e) => setLink(e.target.value)} className="fld" placeholder="https://meet…" />
        </Field>

        <div>
          <p className="mb-2 text-sm font-semibold text-slate-700">Reminders</p>
          <div className="flex flex-wrap gap-2">
            {REMINDER_OPTIONS.map((o) => {
              const on = selected.includes(o.minutes);
              return (
                <button
                  key={o.minutes}
                  onClick={() => toggle(o.minutes)}
                  className={`rounded-full border px-3.5 py-2 text-sm font-medium active:scale-95 ${
                    on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 text-slate-600"
                  }`}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-slate-400">
            Reminders are sent as push notifications from the server, even when the app is closed
            (requires notifications enabled in Settings). Times use your zone: {LOCAL_TZ}.
          </p>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      <style jsx global>{`
        .fld {
          width: 100%;
          border: 1px solid #e2e8f0;
          border-radius: 0.9rem;
          padding: 0.75rem 0.85rem;
          outline: none;
          background: #fff;
        }
        .fld:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12);
        }
      `}</style>
    </div>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
    </label>
  );
}
