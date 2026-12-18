"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Mic, Square, Pause, Play, ArrowLeft, ArrowRight, Sparkles,
  Pencil, Check, Trash2, Loader2, AlertCircle, Save,
} from "lucide-react";
import { transcribe, generatePoints, saveNote } from "@/lib/api";
import { putDraft, getDraft, deleteDraft, putAudio } from "@/lib/idb";
import type { Draft, DraftPoint, WorkflowStage } from "@/lib/types";
import { formatClock } from "@/lib/format";
import ConfirmModal from "@/components/ConfirmModal";
import { useIdleAutosave } from "@/lib/useIdleAutosave";
import { measureLevel, SILENCE_PEAK } from "@/lib/audioLevel";

// iOS WebKit can capture SILENCE in the 2nd+ MediaRecorder session when an
// AudioContext is also attached to the same mic stream. The live level meter is
// purely cosmetic, so we skip it on iOS to keep recordings reliable.
function isIOS() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1)
  );
}

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random()}`;
}
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function emptyDraft(): Draft {
  return {
    id: uid(),
    subject: "",
    meetingDate: todayISO(),
    meetingTime: "",
    participants: "",
    category: "",
    description: "",
    workflowStage: "subject",
    transcript: "",
    editedTranscript: "",
    points: [],
    hasAudio: false,
    lastSavedAt: new Date().toISOString(),
  };
}

export default function VoicePage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-slate-400">Loading…</div>}>
      <VoiceWizard />
    </Suspense>
  );
}

function VoiceWizard() {
  const router = useRouter();
  const params = useSearchParams();
  const resumeId = params.get("resume");

  const [draft, setDraft] = useState<Draft>(() => emptyDraft());
  const [stage, setStage] = useState<WorkflowStage>("subject");
  const [ready, setReady] = useState(false);

  // Load a resumed draft (or start fresh).
  useEffect(() => {
    let active = true;
    (async () => {
      if (resumeId) {
        const d = await getDraft(resumeId);
        if (active && d) {
          setDraft(d);
          setStage(d.workflowStage === "done" ? "subject" : d.workflowStage);
          setReady(true);
          return;
        }
      }
      if (active) setReady(true);
    })();
    return () => {
      active = false;
    };
  }, [resumeId]);

  // Debounced autosave to IndexedDB whenever the draft changes.
  const saveTimer = useRef<number | null>(null);
  const persist = useCallback((next: Draft) => {
    const withTime = { ...next, lastSavedAt: new Date().toISOString() };
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      putDraft(withTime);
    }, 500);
  }, []);

  const update = useCallback(
    (patch: Partial<Draft>, newStage?: WorkflowStage) => {
      setDraft((prev) => {
        const next = { ...prev, ...patch };
        if (newStage) next.workflowStage = newStage;
        persist(next);
        return next;
      });
      if (newStage) setStage(newStage);
    },
    [persist]
  );

  // Flush immediately when leaving the page / tab (mobile-safe).
  useEffect(() => {
    const flush = () => {
      putDraft({ ...draft, workflowStage: stage, lastSavedAt: new Date().toISOString() });
    };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", flush);
    };
  }, [draft, stage]);

  if (!ready) {
    return <div className="py-20 text-center text-slate-400">Loading…</div>;
  }

  return (
    <div>
      <button
        onClick={() => router.push("/")}
        className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500"
      >
        <ArrowLeft size={16} /> Dashboard
      </button>

      <StepHeader stage={stage} />

      {stage === "subject" && (
        <SubjectStep
          draft={draft}
          onChange={(patch) => update(patch)}
          onContinue={() => update({}, "recording")}
        />
      )}
      {stage === "recording" && (
        <RecordingStep
          draft={draft}
          onBack={() => update({}, "subject")}
          onTranscribed={(transcript) =>
            update({ transcript, editedTranscript: transcript, hasAudio: true }, "transcript")
          }
          onAudio={(blob) => putAudio(draft.id, blob)}
        />
      )}
      {stage === "transcript" && (
        <TranscriptStep
          draft={draft}
          onChange={(editedTranscript) => update({ editedTranscript })}
          onBack={() => update({}, "recording")}
          onGenerated={(points) =>
            update(
              { points: points.map((c) => ({ id: uid(), content: c, status: "pending" as const })) },
              "review"
            )
          }
        />
      )}
      {stage === "review" && (
        <ReviewStep
          draft={draft}
          onChangePoints={(points) => update({ points })}
          onBack={() => update({}, "transcript")}
          onSaved={async () => {
            await deleteDraft(draft.id);
            router.push("/notes");
          }}
          onDiscard={async () => {
            await deleteDraft(draft.id);
            router.push("/");
          }}
        />
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------- */

const STEPS: { key: WorkflowStage; label: string }[] = [
  { key: "subject", label: "Subject" },
  { key: "recording", label: "Record" },
  { key: "transcript", label: "Transcript" },
  { key: "review", label: "Review" },
];

function StepHeader({ stage }: { stage: WorkflowStage }) {
  const idx = STEPS.findIndex((s) => s.key === stage);
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-bold">New voice note</h1>
      <div className="mt-4 flex items-center gap-1.5">
        {STEPS.map((s, i) => (
          <div key={s.key} className="flex flex-1 items-center gap-1.5">
            <div
              className={`h-1.5 flex-1 rounded-full ${
                i <= idx ? "bg-blue-600" : "bg-slate-200"
              }`}
            />
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs font-medium text-slate-400">
        Step {idx + 1} of {STEPS.length} — {STEPS[idx]?.label}
      </p>
    </div>
  );
}

/* ---- Step 1: subject --------------------------------------------------- */
function SubjectStep({
  draft,
  onChange,
  onContinue,
}: {
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  onContinue: () => void;
}) {
  const canContinue = draft.subject.trim().length > 0;
  return (
    <div className="space-y-4">
      <Field label="Meeting subject" required>
        <input
          autoFocus
          value={draft.subject}
          onChange={(e) => onChange({ subject: e.target.value })}
          placeholder="e.g. CRM Automation Discussion"
          className="input"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date">
          <input
            type="date"
            value={draft.meetingDate}
            onChange={(e) => onChange({ meetingDate: e.target.value })}
            className="input"
          />
        </Field>
        <Field label="Time (optional)">
          <input
            type="time"
            value={draft.meetingTime}
            onChange={(e) => onChange({ meetingTime: e.target.value })}
            className="input"
          />
        </Field>
      </div>
      <Field label="Participants (optional)">
        <input
          value={draft.participants}
          onChange={(e) => onChange({ participants: e.target.value })}
          placeholder="Priya, Marcus, IT team"
          className="input"
        />
      </Field>
      <Field label="Category (optional)">
        <input
          value={draft.category}
          onChange={(e) => onChange({ category: e.target.value })}
          placeholder="Standup, Client call, Planning…"
          className="input"
        />
      </Field>
      <Field label="Description (optional)">
        <textarea
          value={draft.description}
          onChange={(e) => onChange({ description: e.target.value })}
          rows={3}
          className="input resize-y"
          placeholder="Anything to note before recording…"
        />
      </Field>

      <button
        disabled={!canContinue}
        onClick={onContinue}
        className="btn-primary w-full"
      >
        Continue <ArrowRight size={18} />
      </button>
      <style jsx global>{`
        .input {
          width: 100%;
          border: 1px solid #e2e8f0;
          border-radius: 0.9rem;
          padding: 0.8rem 0.9rem;
          outline: none;
          background: #fff;
        }
        .input:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12);
        }
        .btn-primary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.5rem;
          background: #2563eb;
          color: #fff;
          font-weight: 600;
          padding: 0.95rem 1.1rem;
          border-radius: 0.9rem;
        }
        .btn-primary:disabled {
          opacity: 0.45;
        }
        .btn-primary:active {
          transform: scale(0.99);
        }
      `}</style>
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      {children}
    </label>
  );
}

/* ---- Step 2: recording ------------------------------------------------- */
function RecordingStep({
  draft,
  onBack,
  onTranscribed,
  onAudio,
}: {
  draft: Draft;
  onBack: () => void;
  onTranscribed: (t: string) => void;
  onAudio: (b: Blob) => void;
}) {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);

  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [levels, setLevels] = useState<number[]>(Array(28).fill(6));
  // Playable copy of the last recording, so the user can hear what was captured.
  const [lastAudioUrl, setLastAudioUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (lastAudioUrl) URL.revokeObjectURL(lastAudioUrl);
    };
  }, [lastAudioUrl]);

  useEffect(() => {
    if (!recording || paused) return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording, paused]);

  const cleanup = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }, []);

  useEffect(() => cleanup, [cleanup]);

  function startMeter(stream: MediaStream) {
    try {
      const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let last = 0;
      const tick = (ts: number) => {
        rafRef.current = requestAnimationFrame(tick);
        if (ts - last < 55) return;
        last = ts;
        analyser.getByteFrequencyData(data);
        const bars: number[] = [];
        const step = Math.floor(data.length / 28) || 1;
        for (let i = 0; i < 28; i++) {
          const v = data[i * step] ?? 0;
          bars.push(6 + (v / 255) * 42);
        }
        setLevels(bars);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* metering is optional */
    }
  }

  // Keep ONE microphone stream for every recording on this screen. Re-opening
  // the mic for each take is what makes iPhone record silence from the second
  // recording on. The stream is released when the user leaves this screen.
  async function getMicStream(): Promise<MediaStream> {
    const current = streamRef.current;
    const usable = current?.getAudioTracks().some((t) => t.readyState === "live" && !t.muted);
    if (current && usable) return current;
    current?.getTracks().forEach((t) => t.stop()); // ended/interrupted (call, Siri…)
    const fresh = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    streamRef.current = fresh;
    return fresh;
  }

  async function start() {
    setError("");
    chunksRef.current = [];
    setSeconds(0);
    try {
      const stream = await getMicStream();

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        // NOTE: the mic stream is intentionally kept open for the next take.
        audioCtxRef.current?.close().catch(() => {});
        audioCtxRef.current = null;
        setRecording(false);
        setPaused(false);
        const type = recorder.mimeType || mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size === 0) {
          setError("No audio was captured. Please try recording again.");
          return;
        }
        setLastAudioUrl(URL.createObjectURL(blob));
        onAudio(blob); // persist immediately — never silently discard
        await upload(blob, type);
      };

      recorder.start(1000); // collect data each second so a crash loses less
      setRecording(true);
      setPaused(false);
      if (!isIOS()) startMeter(stream);
    } catch (e) {
      const err = e as DOMException;
      if (err?.name === "NotAllowedError") {
        setError("Microphone access was denied. Please allow microphone permission in your browser settings and try again.");
      } else if (err?.name === "NotFoundError") {
        setError("No microphone was found on this device.");
      } else {
        setError("Could not start recording. Please check your microphone and try again.");
      }
    }
  }

  function pause() {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.pause();
      setPaused(true);
    }
  }
  function resume() {
    if (recorderRef.current?.state === "paused") {
      recorderRef.current.resume();
      setPaused(false);
    }
  }
  function stop() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  }

  async function upload(blob: Blob, type: string) {
    setProcessing(true);
    setError("");
    try {
      const ext = type.includes("mp4") ? "m4a" : "webm";
      const file = new File([blob], `recording.${ext}`, { type });
      const transcript = await transcribe(file);
      if (!transcript.trim()) {
        // Work out WHY it was empty, so the message is actually useful.
        const level = await measureLevel(blob);
        if (level && level.peak < SILENCE_PEAK) {
          setError(
            isIOS()
              ? "Your iPhone's microphone recorded silence. Close NoteFlow completely (swipe it away), reopen it, and try again. If it keeps happening, check Settings → Safari → Microphone is allowed."
              : "Your microphone recorded silence. Check it isn't muted or blocked for this site, then try again."
          );
        } else if (level) {
          setError(
            "We heard audio but couldn't make out any words. Hold the phone closer, speak clearly, and try again. Use the player below to check what was recorded."
          );
        } else {
          setError(
            "No speech was detected in that recording. Check your microphone isn't muted or blocked, speak a little closer, and try again. Your audio is saved."
          );
        }
        setProcessing(false);
        return;
      }
      onTranscribed(transcript);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Transcription failed. Your audio is saved — you can retry.");
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div>
      <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <p className="text-sm font-medium text-slate-500">{draft.subject || "Untitled meeting"}</p>

        {/* The big centre mic IS the record button: tap to start, tap to stop. */}
        <div className="relative mx-auto mt-6 flex h-32 w-32 items-center justify-center">
          <button
            type="button"
            onClick={recording ? stop : start}
            disabled={processing}
            aria-label={recording ? "Stop and transcribe" : "Start recording"}
            className={`flex h-28 w-28 items-center justify-center rounded-full text-white shadow-lg transition active:scale-95 disabled:opacity-70 ${
              recording
                ? paused
                  ? "bg-amber-500 shadow-amber-500/30"
                  : "bg-red-600 shadow-red-600/30 recording-pulse"
                : "bg-blue-600 shadow-blue-600/30"
            }`}
          >
            {processing ? (
              <Loader2 className="animate-spin" size={40} />
            ) : recording ? (
              <Square size={34} fill="currentColor" />
            ) : (
              <Mic size={44} />
            )}
          </button>
        </div>

        <p className="mt-6 text-4xl font-bold tabular-nums">{formatClock(seconds)}</p>
        <p className="mt-1 text-sm text-slate-500">
          {processing
            ? "Transcribing your recording…"
            : recording
            ? paused
              ? "Paused — tap the button to stop"
              : "Recording… tap the button to stop"
            : "Tap the mic to start recording"}
        </p>

        {/* Waveform */}
        <div className="mt-5 flex h-14 items-center justify-center gap-[3px]">
          {levels.map((h, i) => (
            <span
              key={i}
              className={`w-[4px] rounded-full ${recording && !paused ? "bg-blue-500" : "bg-slate-200"}`}
              style={{ height: `${recording && !paused ? h : 6}px`, transition: "height 80ms linear" }}
            />
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {recording && !paused && (
            <button onClick={pause} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-3.5 font-semibold active:scale-95">
              <Pause size={18} /> Pause
            </button>
          )}
          {recording && paused && (
            <button onClick={resume} className="inline-flex items-center gap-2 rounded-xl border border-slate-300 px-5 py-3.5 font-semibold active:scale-95">
              <Play size={18} /> Resume
            </button>
          )}
          {recording && (
            <button onClick={stop} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-3.5 font-semibold text-white active:scale-95">
              <Square size={16} /> Stop & transcribe
            </button>
          )}
          {processing && (
            <span className="inline-flex items-center gap-2 text-blue-700">
              <Loader2 className="animate-spin" size={18} /> Please wait…
            </span>
          )}
        </div>

        {error && (
          <div className="mt-5 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-left text-sm text-red-700">
            <AlertCircle size={18} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {lastAudioUrl && !recording && !processing && (
          <div className="mt-4 text-left">
            <p className="mb-1.5 text-xs font-medium text-slate-500">Listen to your last recording</p>
            <audio controls src={lastAudioUrl} className="w-full" />
          </div>
        )}
      </div>

      <p className="mt-4 px-1 text-center text-xs leading-5 text-slate-400">
        Recording happens in your browser. Keep this screen open while recording — phones may
        stop capture if the screen locks or the browser is backgrounded. Your audio is saved
        locally the moment you stop.
      </p>

      {!recording && !processing && (
        <button onClick={onBack} className="mt-4 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-600 active:scale-95">
          Back to subject
        </button>
      )}
    </div>
  );
}

/* ---- Step 3: transcript ------------------------------------------------ */
function TranscriptStep({
  draft,
  onChange,
  onBack,
  onGenerated,
}: {
  draft: Draft;
  onChange: (t: string) => void;
  onBack: () => void;
  onGenerated: (points: string[]) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const text = draft.editedTranscript || draft.transcript;

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const res = await generatePoints(text, draft.subject);
      onGenerated(res.points);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not generate notes. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Review transcript</h2>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
            Editable
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-500">
          Fix any mistakes before generating your notes.
        </p>
        <textarea
          value={text}
          onChange={(e) => onChange(e.target.value)}
          className="mt-4 min-h-56 w-full rounded-xl border border-slate-200 p-4 leading-7 outline-none focus:border-blue-500"
        />
      </div>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" /> <span>{error}</span>
        </div>
      )}

      <button
        onClick={generate}
        disabled={loading || !text.trim()}
        className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3.5 font-semibold text-white disabled:opacity-50 active:scale-99"
      >
        {loading ? <Loader2 className="animate-spin" size={18} /> : <Sparkles size={18} />}
        {loading ? "Generating…" : "Generate meeting notes"}
      </button>
      <button onClick={onBack} className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-600 active:scale-95">
        Back to recording
      </button>
    </div>
  );
}

/* ---- Step 4: review points -------------------------------------------- */
function ReviewStep({
  draft,
  onChangePoints,
  onBack,
  onSaved,
  onDiscard,
}: {
  draft: Draft;
  onChangePoints: (p: DraftPoint[]) => void;
  onBack: () => void;
  onSaved: () => void;
  onDiscard: () => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");

  const points = draft.points;
  const keptCount = points.filter((p) => p.status !== "deleted").length;

  function setStatus(id: string, status: DraftPoint["status"]) {
    onChangePoints(points.map((p) => (p.id === id ? { ...p, status } : p)));
  }
  function commitEdit(id: string) {
    onChangePoints(points.map((p) => (p.id === id ? { ...p, content: editText, status: "kept" } : p)));
    setEditingId(null);
  }

  // Auto-save the note after 5 minutes of inactivity so generated points are
  // never lost if the user walks away mid-review.
  useIdleAutosave(
    () => {
      if (!saving && points.some((p) => p.status !== "deleted")) {
        keepAllAndSave();
      }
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
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <p className="text-xs font-semibold tracking-wide text-slate-400">MEETING</p>
        <p className="font-bold">{draft.subject || "Untitled meeting"}</p>
      </div>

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

      <p className="mt-4 text-center text-xs text-slate-400">
        Your draft saves automatically, and this note auto-saves if you’re idle for 5 minutes.
      </p>

      <button onClick={onBack} className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-600 active:scale-95">
        Back to transcript
      </button>

      {error && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={18} className="mt-0.5 shrink-0" /> <span>{error}</span>
        </div>
      )}

      {/* Spacer so the last point isn't hidden behind the action bar + nav */}
      <div className="h-28" aria-hidden />

      {/* Action bar. On mobile it sits ABOVE the bottom nav (the nav is z-40 at
          bottom-0 and used to cover these buttons, so taps never reached them). */}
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
            className="flex-[1.4] inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50 active:scale-95"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
            Keep all & save ({keptCount})
          </button>
        </div>
      </div>

      {confirmDelete && (
        <ConfirmModal
          title="Delete all points?"
          body="This discards every generated point for this meeting and removes the draft. Your other saved notes are not affected. This cannot be undone."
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
