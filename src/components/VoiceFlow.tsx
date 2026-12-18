"use client";

// The whole NoteFlow capture experience on one screen, with as little typing
// as possible:
//
//   tap the mic -> "What is the subject, Sir?" (spoken + shown)
//   -> the user says the subject -> meeting recording starts by itself
//   -> stop -> transcribed + summarised automatically
//   -> review: Edit / Keep / Delete each point, Keep all & save / Delete all,
//      and Approve / Decline for any meeting the AI heard ("Monday at 4 pm").
//      Approve schedules it with a push reminder 15 minutes before.
//
// Everything is autosaved to IndexedDB as a draft, so nothing is lost.

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mic, Square, Pause, Play, Pencil, Check, Trash2, Loader2, AlertCircle, Save,
  CalendarClock, RotateCcw,
} from "lucide-react";
import { transcribe, generatePoints, saveNote, createMeeting } from "@/lib/api";
import { putDraft, getDraft, deleteDraft, putAudio, getAudio } from "@/lib/idb";
import type { Draft, DraftPoint, SuggestedMeeting, WorkflowStage } from "@/lib/types";
import { formatClock } from "@/lib/format";
import ConfirmModal from "@/components/ConfirmModal";
import { useIdleAutosave } from "@/lib/useIdleAutosave";
import { measureLevel, recentLevel, SILENCE_PEAK } from "@/lib/audioLevel";
import { indianGreeting } from "@/lib/greeting";
import { prepareSpeech, speak } from "@/lib/speech";

const SUBJECT_PROMPT = "What is the subject, Sir?";
// Subject listening: stop when the person goes quiet after speaking.
const SPEECH_PEAK = 0.06; // louder than this = speaking
const QUIET_AFTER_SPEECH_MS = 1300;
const NO_SPEECH_GIVE_UP_MS = 5000;
const SUBJECT_MAX_MS = 9000;

type Phase = "idle" | "asking" | "listening";

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random()}`);
const pad = (n: number) => String(n).padStart(2, "0");

function isIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
}

function pickMime() {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/** Google Assistant-style dots: they wave while NoteFlow speaks, and stretch
 *  into bars while it listens. */
function AssistantDots({ mode }: { mode: "speaking" | "listening" }) {
  const colors = ["#4285F4", "#EA4335", "#FBBC05", "#34A853"];
  return (
    <span className={`assistant-dots ${mode}`} aria-hidden>
      {colors.map((c, i) => (
        <span key={c} style={{ background: c, animationDelay: `${i * 0.12}s` }} />
      ))}
    </span>
  );
}

/** "the subject is CRM update." -> "CRM update" */
function cleanSubject(text: string) {
  let s = text.trim().replace(/^(the\s+)?(meeting\s+)?subject\s+(is\s+)?/i, "").replace(/[.!?]+$/, "").trim();
  if (s) s = s[0].toUpperCase() + s.slice(1);
  return s.slice(0, 80);
}

const whenText = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

function newDraft(): Draft {
  const now = new Date();
  return {
    id: uid(),
    subject: "",
    // Date and time are taken automatically from when recording starts.
    meetingDate: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    meetingTime: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    participants: "",
    category: "",
    description: "",
    workflowStage: "subject",
    transcript: "",
    editedTranscript: "",
    points: [],
    meetings: [],
    hasAudio: false,
    lastSavedAt: now.toISOString(),
  };
}

export default function VoiceFlow() {
  const router = useRouter();
  const params = useSearchParams();
  const resumeId = params.get("resume");
  const startParam = params.get("start");

  const [draft, setDraft] = useState<Draft>(() => newDraft());
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [stage, setStage] = useState<WorkflowStage>("subject");
  const [phase, setPhase] = useState<Phase>("idle");
  const [ready, setReady] = useState(false);

  // Recording state
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const subjectStopRef = useRef<((mode: "done" | "skip") => void) | null>(null);
  const subjectPromiseRef = useRef<Promise<string> | null>(null);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [subjectPending, setSubjectPending] = useState(false);
  const [busyText, setBusyText] = useState("");
  const [error, setError] = useState("");
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);

  // Fetch the spoken question (Deepgram voice) as soon as the screen opens, so
  // it plays instantly on tap — iPhone only allows sound started by a tap.
  useEffect(() => {
    prepareSpeech(SUBJECT_PROMPT);
  }, []);

  // Re-check the time every minute so the greeting switches on time (IST)
  // even if the app is left open.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  /* ---- drafts ----------------------------------------------------------- */
  const saveTimer = useRef<number | null>(null);
  const update = useCallback((patch: Partial<Draft>, nextStage?: WorkflowStage) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch, lastSavedAt: new Date().toISOString() };
      if (nextStage) next.workflowStage = nextStage;
      draftRef.current = next;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => putDraft(next), 500);
      return next;
    });
    if (nextStage) setStage(nextStage);
  }, []);

  useEffect(() => {
    const flush = () => {
      if (draftRef.current.workflowStage !== "subject") putDraft(draftRef.current);
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (lastAudioUrl) URL.revokeObjectURL(lastAudioUrl);
    };
  }, [lastAudioUrl]);

  // Let the global "unfinished draft" banner hide while a capture is running.
  const capturing = !(stage === "subject" && phase === "idle");
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("noteflow:capture", { detail: capturing }));
  }, [capturing]);

  /* ---- microphone (one stream reused for every take; iOS needs this) ---- */
  async function getMic(): Promise<MediaStream> {
    const cur = streamRef.current;
    if (cur?.getAudioTracks().some((t) => t.readyState === "live" && !t.muted)) return cur;
    cur?.getTracks().forEach((t) => t.stop());
    const fresh = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = fresh;
    return fresh;
  }
  function releaseMic() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }
  useEffect(() => () => releaseMic(), []);

  function micError(e: unknown) {
    const name = (e as DOMException)?.name;
    setError(
      name === "NotAllowedError"
        ? "Microphone access is blocked. Allow the microphone for NoteFlow in your phone's settings, then try again."
        : name === "NotFoundError"
        ? "No microphone was found on this device."
        : "Could not start the microphone. Please try again."
    );
  }

  /* ---- step 1: ask for the subject and listen --------------------------- */
  function listenForSubject(stream: MediaStream): Promise<Blob | null> {
    return new Promise((resolve) => {
      const mime = pickMime();
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      let speechAt = 0;
      let lastLoud = 0;
      let mode: "done" | "skip" = "done";
      let checking = false;

      const stop = (m: "done" | "skip") => {
        mode = m;
        if (rec.state !== "inactive") rec.stop();
      };
      subjectStopRef.current = stop;
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        window.clearInterval(timer);
        subjectStopRef.current = null;
        resolve(mode === "skip" || !chunks.length ? null : new Blob(chunks, { type: rec.mimeType || mime }));
      };

      // Every half second, check the last moment of audio: once the person
      // has spoken and then gone quiet, the subject is done.
      const timer = window.setInterval(async () => {
        const elapsed = Date.now() - startedAt;
        if (elapsed > SUBJECT_MAX_MS) return stop("done");
        if (!speechAt && elapsed > NO_SPEECH_GIVE_UP_MS) return stop("done");
        if (checking || !chunks.length) return;
        checking = true;
        const peak = await recentLevel(new Blob(chunks, { type: rec.mimeType || mime }), 0.6);
        checking = false;
        if (peak == null) return; // can't measure here: Done button / time limit handle it
        const now = Date.now();
        if (peak > SPEECH_PEAK) {
          if (!speechAt) speechAt = now;
          lastLoud = now;
        } else if (speechAt && now - lastLoud > QUIET_AFTER_SPEECH_MS) {
          stop("done");
        }
      }, 500);
      rec.start(250);
    });
  }

  function transcribeSubject(blob: Blob) {
    setSubjectPending(true);
    subjectPromiseRef.current = (async () => {
      try {
        const type = blob.type || "audio/webm";
        const text = await transcribe(new File([blob], `subject.${type.includes("mp4") ? "m4a" : "webm"}`, { type }));
        const s = cleanSubject(text);
        if (s) update({ subject: s });
        return s;
      } catch {
        return "";
      } finally {
        setSubjectPending(false);
      }
    })();
  }

  async function begin() {
    if (stage !== "subject" || phase !== "idle") return;
    setError("");
    const fresh = newDraft();
    setDraft(fresh);
    draftRef.current = fresh;
    subjectPromiseRef.current = null;
    setPhase("asking");
    // Speak first (inside the tap, which iPhone requires for audio), then open the mic.
    await speak(SUBJECT_PROMPT);
    let stream: MediaStream;
    try {
      stream = await getMic();
    } catch (e) {
      micError(e);
      setPhase("idle");
      return;
    }
    setPhase("listening");
    const subjectBlob = await listenForSubject(stream);
    setPhase("idle");
    startRecording(stream);
    if (subjectBlob) transcribeSubject(subjectBlob);
  }

  /* ---- step 2: record the meeting ---------------------------------------- */
  function startRecording(stream: MediaStream) {
    setError("");
    const mime = pickMime();
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = rec;
    chunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size) chunksRef.current.push(e.data);
    };
    rec.onstop = () => onRecordingStopped(rec.mimeType || mime || "audio/webm");
    rec.start(1000);
    setSeconds(0);
    setRecording(true);
    setPaused(false);
    update({}, "recording");
  }

  async function recordAgain() {
    try {
      startRecording(await getMic());
    } catch (e) {
      micError(e);
    }
  }

  useEffect(() => {
    if (!recording || paused) return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording, paused]);

  function stopRecording() {
    const r = recorderRef.current;
    if (r && r.state !== "inactive") r.stop();
  }

  async function onRecordingStopped(type: string) {
    setRecording(false);
    setPaused(false);
    const blob = new Blob(chunksRef.current, { type });
    if (!blob.size) {
      setError("No audio was captured. Tap the mic to try again.");
      return;
    }
    setLastAudioUrl(URL.createObjectURL(blob));
    putAudio(draftRef.current.id, blob);
    update({ hasAudio: true }, "transcript");
    await processAudio(blob, type);
  }

  /* ---- step 3: transcribe + write notes, automatically ------------------- */
  async function processAudio(blob: Blob, type: string) {
    setError("");
    setBusyText("Transcribing your meeting…");
    try {
      const text = await transcribe(new File([blob], `recording.${type.includes("mp4") ? "m4a" : "webm"}`, { type }));
      if (!text.trim()) {
        const level = await measureLevel(blob);
        setError(
          level && level.peak < SILENCE_PEAK
            ? isIOS()
              ? "Your iPhone's microphone recorded silence. Close NoteFlow completely (swipe it away), reopen it, and try again."
              : "Your microphone recorded silence. Check it isn't muted or blocked, then try again."
            : "We heard audio but couldn't make out any words. Hold the phone closer and try again. Use the player to check the recording."
        );
        update({}, "recording");
        return;
      }
      update({ transcript: text, editedTranscript: text });
      await writeNotes(text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Transcription failed. Your audio is saved — try again.");
      update({}, "recording");
    }
  }

  async function writeNotes(text: string) {
    setError("");
    setBusyText("Writing your notes…");
    try {
      // The spoken subject is transcribed in parallel; wait for it briefly.
      const spoken = subjectPromiseRef.current ? await subjectPromiseRef.current : "";
      const subject = spoken || draftRef.current.subject;
      const res = await generatePoints(text, subject || undefined);
      update(
        {
          subject: subject || res.title || "",
          points: res.points.map((c) => ({ id: uid(), content: c, status: "pending" as const })),
          meetings: res.meetings.map((m) => ({ id: uid(), ...m, status: "pending" as const })),
        },
        "review"
      );
      releaseMic(); // done recording: turn the mic indicator off
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not write your notes. Please try again.");
    } finally {
      setBusyText("");
    }
  }

  /* ---- start-up: resume a draft, or auto-start from the Record button ---- */
  useEffect(() => {
    let active = true;
    (async () => {
      if (resumeId) {
        const d = await getDraft(resumeId);
        if (active && d) {
          setDraft({ meetings: [], ...d });
          draftRef.current = { meetings: [], ...d };
          setReady(true);
          if (d.workflowStage === "review") return setStage("review");
          if (d.workflowStage === "transcript") {
            setStage("transcript");
            const text = d.editedTranscript || d.transcript;
            if (text) return void writeNotes(text);
            const audio = d.hasAudio ? await getAudio(d.id) : null;
            if (audio) return void processAudio(audio, audio.type || "audio/webm");
          }
          setStage("recording"); // tap the mic to record this note
          return;
        }
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeId]);

  // The bottom-bar Record button: on this page it starts directly (keeping the
  // tap, so the question can be spoken); from other pages it arrives as ?start=1.
  const beginRef = useRef(begin);
  beginRef.current = begin;
  useEffect(() => {
    const onRecord = () => beginRef.current();
    window.addEventListener("noteflow:record", onRecord);
    return () => window.removeEventListener("noteflow:record", onRecord);
  }, []);
  useEffect(() => {
    if (ready && startParam === "1" && !resumeId) {
      router.replace("/");
      beginRef.current();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, startParam]);

  async function discard() {
    await deleteDraft(draftRef.current.id);
    releaseMic();
    setDraft(newDraft());
    setStage("subject");
    setPhase("idle");
    setError("");
    setLastAudioUrl(null);
    router.replace("/");
  }

  if (!ready) return <div className="py-20 text-center text-slate-400">Loading…</div>;

  /* ---- screens ----------------------------------------------------------- */
  if (stage === "review") {
    return (
      <ReviewStep
        draft={draft}
        onChange={(patch) => update(patch)}
        onSaved={async () => {
          await deleteDraft(draft.id);
          router.push("/notes");
        }}
        onDiscard={discard}
      />
    );
  }

  const greeting = indianGreeting(new Date(clock));
  const isListening = stage === "subject" && phase === "listening";
  const isAsking = stage === "subject" && phase === "asking";
  const processing = stage === "transcript";

  let title = `${greeting}, Sir`;
  let hint = "Tap the mic to start a meeting note.";
  if (isAsking || isListening) {
    title = SUBJECT_PROMPT;
    hint = isListening ? "Listening… say the subject, then pause." : "";
  } else if (stage === "recording") {
    title = draft.subject || (subjectPending ? "Getting the subject…" : "Meeting note");
    hint = recording
      ? paused
        ? "Paused — tap the button to finish."
        : "Recording… tap the button to finish."
      : "Tap the mic to record.";
  } else if (processing) {
    title = draft.subject || "Meeting note";
    hint = busyText || "Working…";
  }

  const onBigButton = () => {
    if (stage === "subject") {
      if (phase === "idle") begin();
      else if (phase === "listening") subjectStopRef.current?.("done");
    } else if (stage === "recording") {
      if (recording) stopRecording();
      else recordAgain();
    }
  };

  const tone = recording
    ? paused
      ? "bg-amber-500 shadow-amber-500/30"
      : "bg-red-600 shadow-red-600/30 recording-pulse"
    : isAsking || isListening
    ? "bg-white ring-1 ring-slate-200 shadow-slate-300/60"
    : "bg-blue-600 shadow-blue-600/30";

  return (
    <div className="flex min-h-[calc(100dvh-11rem)] flex-col items-center justify-center text-center">
      <p className="text-sm font-medium text-slate-400">NoteFlow</p>
      <h1 className="mt-2 max-w-md text-2xl font-bold leading-tight">{title}</h1>

      <button
        type="button"
        onClick={onBigButton}
        disabled={processing || isAsking}
        aria-label={
          recording ? "Stop and write notes" : isListening ? "Done saying the subject" : "Start recording"
        }
        className={`mt-8 flex h-36 w-36 items-center justify-center rounded-full text-white shadow-xl transition active:scale-95 disabled:opacity-80 ${tone}`}
      >
        {isAsking ? (
          <AssistantDots mode="speaking" />
        ) : isListening ? (
          <AssistantDots mode="listening" />
        ) : processing ? (
          <Loader2 className="animate-spin" size={48} />
        ) : recording ? (
          <Square size={42} fill="currentColor" />
        ) : (
          <Mic size={56} />
        )}
      </button>

      {(stage === "recording" || processing) && (
        <p className="mt-6 text-4xl font-bold tabular-nums">{formatClock(seconds)}</p>
      )}
      {hint && <p className="mt-3 max-w-xs text-sm text-slate-500">{hint}</p>}

      {isListening && (
        <button
          onClick={() => subjectStopRef.current?.("skip")}
          className="mt-5 rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-600 active:scale-95"
        >
          Skip subject
        </button>
      )}

      {recording && (
        <button
          onClick={() => {
            const r = recorderRef.current;
            if (!r) return;
            if (paused) r.resume();
            else r.pause();
            setPaused(!paused);
          }}
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold active:scale-95"
        >
          {paused ? <Play size={16} /> : <Pause size={16} />} {paused ? "Resume" : "Pause"}
        </button>
      )}

      {error && (
        <div className="mt-6 flex max-w-md items-start gap-2 rounded-xl bg-red-50 p-3 text-left text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {processing && error && (
        <button
          onClick={() => writeNotes(draftRef.current.editedTranscript || draftRef.current.transcript)}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white active:scale-95"
        >
          <RotateCcw size={16} /> Try again
        </button>
      )}

      {lastAudioUrl && stage === "recording" && !recording && (
        <div className="mt-4 w-full max-w-md text-left">
          <p className="mb-1.5 text-xs font-medium text-slate-500">Listen to your last recording</p>
          <audio controls src={lastAudioUrl} className="w-full" />
        </div>
      )}

      {stage === "recording" && !recording && (
        <button onClick={discard} className="mt-6 text-sm font-medium text-slate-400 underline-offset-2 hover:underline">
          Start over
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Review: points (Edit / Keep / Delete) + suggested meetings (Approve / Decline) */

function ReviewStep({
  draft,
  onChange,
  onSaved,
  onDiscard,
}: {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editingSubject, setEditingSubject] = useState(false);
  const [busyMeeting, setBusyMeeting] = useState<string | null>(null);

  const points = draft.points;
  const meetings = draft.meetings ?? [];
  const keptCount = points.filter((p) => p.status !== "deleted").length;
  const visibleMeetings = meetings.filter((m) => m.status !== "declined");
  const recordedAt = draft.meetingDate
    ? whenText(`${draft.meetingDate}T${draft.meetingTime || "00:00"}`)
    : "";

  const setPoints = (next: DraftPoint[]) => onChange({ points: next });
  const setMeetings = (next: SuggestedMeeting[]) => onChange({ meetings: next });

  function setStatus(id: string, status: DraftPoint["status"]) {
    setPoints(points.map((p) => (p.id === id ? { ...p, status } : p)));
  }
  function commitEdit(id: string) {
    setPoints(points.map((p) => (p.id === id ? { ...p, content: editText, status: "kept" } : p)));
    setEditingId(null);
  }

  // Ask out loud about the first meeting suggestion (best effort).
  const asked = useRef(false);
  useEffect(() => {
    const first = meetings.find((m) => m.status === "pending");
    if (!first || asked.current) return;
    asked.current = true;
    speak(`Should I schedule ${first.title} on ${whenText(first.start_time)}?`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function approve(m: SuggestedMeeting) {
    setBusyMeeting(m.id);
    setError("");
    try {
      const created = await createMeeting({
        title: m.title,
        start_time: m.start_time,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
        description: draft.subject ? `From your note: ${draft.subject}` : "",
        reminders: [{ minutes_before: 15 }],
      });
      setMeetings(
        meetings.map((x) => (x.id === m.id ? { ...x, status: "approved", meetingId: created.id } : x))
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not schedule that meeting.");
    } finally {
      setBusyMeeting(null);
    }
  }
  const decline = (m: SuggestedMeeting) =>
    setMeetings(meetings.map((x) => (x.id === m.id ? { ...x, status: "declined" } : x)));

  // Auto-save after 5 minutes of inactivity so nothing is lost.
  useIdleAutosave(
    () => {
      if (!saving && points.some((p) => p.status !== "deleted")) keepAllAndSave();
    },
    5 * 60 * 1000,
    points.length > 0
  );

  async function keepAllAndSave() {
    setSaving(true);
    setError("");
    try {
      const keep = points.filter((p) => p.status !== "deleted");
      if (keep.length === 0) {
        setError("No points to save. Keep at least one, or delete all to discard.");
        setSaving(false);
        return;
      }
      await saveNote({
        title: draft.subject || `Voice note — ${new Date().toLocaleDateString()}`,
        source: "voice",
        original_transcript: draft.transcript,
        edited_transcript: draft.editedTranscript || draft.transcript,
        points: keep.map((p, i) => ({ content: p.content, status: "kept" as const, sort_order: i })),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save your note.");
      setSaving(false);
    }
  }

  return (
    <div className="pb-24">
      {/* Subject + automatic date/time */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        {editingSubject ? (
          <input
            autoFocus
            value={draft.subject}
            onChange={(e) => onChange({ subject: e.target.value })}
            onBlur={() => setEditingSubject(false)}
            onKeyDown={(e) => e.key === "Enter" && setEditingSubject(false)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-base font-bold outline-none focus:border-blue-500"
          />
        ) : (
          <button onClick={() => setEditingSubject(true)} className="flex w-full items-start justify-between gap-3 text-left">
            <span className="text-lg font-bold">{draft.subject || "Untitled meeting"}</span>
            <Pencil size={15} className="mt-1.5 shrink-0 text-slate-400" />
          </button>
        )}
        {recordedAt && <p className="mt-1 text-sm text-slate-500">Recorded {recordedAt}</p>}
      </div>

      {/* Meetings the AI heard */}
      {visibleMeetings.length > 0 && (
        <div className="mt-4 space-y-3">
          {visibleMeetings.map((m) => (
            <div
              key={m.id}
              className={`rounded-2xl border p-4 ${
                m.status === "approved" ? "border-emerald-200 bg-emerald-50" : "border-blue-200 bg-blue-50"
              }`}
            >
              <div className="flex items-start gap-3">
                <CalendarClock className={m.status === "approved" ? "text-emerald-600" : "text-blue-600"} size={22} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-600">
                    {m.status === "approved" ? "Scheduled · reminder 15 min before" : "Schedule this meeting?"}
                  </p>
                  <p className="mt-0.5 font-bold text-slate-900">{m.title}</p>
                  <p className="text-sm text-slate-700">
                    {whenText(m.start_time)}
                    {!m.time_given && " (no time was said — 10:00 assumed)"}
                  </p>
                </div>
              </div>
              {m.status === "pending" && (
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => approve(m)}
                    disabled={busyMeeting === m.id}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60 active:scale-95"
                  >
                    {busyMeeting === m.id ? <Loader2 className="animate-spin" size={15} /> : <Check size={15} />} Approve
                  </button>
                  <button
                    onClick={() => decline(m)}
                    disabled={busyMeeting === m.id}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 active:scale-95"
                  >
                    Decline
                  </button>
                </div>
              )}
            </div>
          ))}
          {visibleMeetings.some((m) => m.status === "pending") && (
            <p className="px-1 text-xs text-slate-400">Suggestions you don’t approve are not scheduled.</p>
          )}
        </div>
      )}

      {/* Points */}
      <div className="mt-4 space-y-3">
        {points.map((p, i) => (
          <div
            key={p.id}
            className={`rounded-2xl border p-4 ${
              p.status === "deleted"
                ? "border-slate-200 bg-slate-50 opacity-60"
                : p.status === "kept"
                ? "border-emerald-200 bg-emerald-50/40"
                : "border-slate-200 bg-white"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400">POINT {i + 1}</span>
              <StatusTag status={p.status} />
            </div>
            {editingId === p.id ? (
              <textarea
                autoFocus
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={3}
                className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-[15px] leading-6 outline-none focus:border-blue-500"
              />
            ) : (
              <p
                className={`mt-2 text-[15px] leading-6 ${
                  p.status === "deleted" ? "text-slate-400 line-through" : "text-slate-800"
                }`}
              >
                {p.content}
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {editingId === p.id ? (
                <>
                  <ActionBtn onClick={() => commitEdit(p.id)} tone="blue">
                    <Check size={15} /> Save edit
                  </ActionBtn>
                  <ActionBtn onClick={() => setEditingId(null)}>Cancel</ActionBtn>
                </>
              ) : (
                <>
                  <ActionBtn
                    onClick={() => {
                      setEditingId(p.id);
                      setEditText(p.content);
                    }}
                  >
                    <Pencil size={15} /> Edit
                  </ActionBtn>
                  {p.status !== "kept" && (
                    <ActionBtn onClick={() => setStatus(p.id, "kept")} tone="green">
                      <Check size={15} /> Keep
                    </ActionBtn>
                  )}
                  {p.status !== "deleted" ? (
                    <ActionBtn onClick={() => setStatus(p.id, "deleted")} tone="red">
                      <Trash2 size={15} /> Delete
                    </ActionBtn>
                  ) : (
                    <ActionBtn onClick={() => setStatus(p.id, "pending")}>Restore</ActionBtn>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {(draft.editedTranscript || draft.transcript) && (
        <details className="mt-4 rounded-2xl border border-slate-200 bg-white p-4">
          <summary className="cursor-pointer text-sm font-semibold text-slate-600">Show transcript</summary>
          <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">
            {draft.editedTranscript || draft.transcript}
          </p>
        </details>
      )}

      <p className="mt-4 text-center text-xs text-slate-400">
        Your draft saves automatically, and this note auto-saves if you’re idle for 5 minutes.
      </p>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" /> <span>{error}</span>
        </div>
      )}

      {/* Spacer so the last point isn't hidden behind the action bar + nav */}
      <div className="h-28" aria-hidden />

      {/* Action bar, above the bottom nav on mobile */}
      <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 border-t border-slate-200 bg-white p-3 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] md:bottom-0 md:left-64">
        <div className="mx-auto flex max-w-2xl gap-3">
          <button
            onClick={() => setConfirmDelete(true)}
            className="flex-1 rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-600 active:scale-95"
          >
            Delete all
          </button>
          <button
            onClick={keepAllAndSave}
            disabled={saving}
            className="inline-flex flex-[1.4] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 active:scale-95"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            Keep all & save ({keptCount})
          </button>
        </div>
      </div>

      {confirmDelete && (
        <ConfirmModal
          title="Delete all points?"
          body="This discards every generated point for this meeting and removes the draft. Meetings you already approved stay scheduled. This cannot be undone."
          confirmLabel="Delete all"
          onCancel={() => setConfirmDelete(false)}
          onConfirm={onDiscard}
        />
      )}
    </div>
  );
}

function StatusTag({ status }: { status: DraftPoint["status"] }) {
  const map = {
    pending: ["Pending", "bg-amber-100 text-amber-700"],
    kept: ["Kept", "bg-emerald-100 text-emerald-700"],
    deleted: ["Deleted", "bg-slate-200 text-slate-500"],
  } as const;
  const [label, cls] = map[status];
  return <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${cls}`}>{label}</span>;
}

function ActionBtn({
  children,
  onClick,
  tone = "slate",
}: {
  children: React.ReactNode;
  onClick: () => void;
  tone?: "slate" | "blue" | "green" | "red";
}) {
  const tones = {
    slate: "border-slate-300 text-slate-600",
    blue: "border-blue-300 text-blue-700 bg-blue-50",
    green: "border-emerald-300 text-emerald-700 bg-emerald-50",
    red: "border-red-300 text-red-600 bg-red-50",
  };
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold active:scale-95 ${tones[tone]}`}
    >
      {children}
    </button>
  );
}
