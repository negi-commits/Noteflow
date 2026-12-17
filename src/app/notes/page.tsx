"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  FileText, Plus, Trash2, Pencil, Check, X, Mic, NotebookPen, ArrowLeft, Loader2,
} from "lucide-react";
import {
  listNotes, getNote, deleteNote, updateNote, updatePoint, saveNote, ApiError,
} from "@/lib/api";
import type { Note } from "@/lib/types";
import { formatDateTime } from "@/lib/format";
import ConfirmModal from "@/components/ConfirmModal";
import { useIdleAutosave } from "@/lib/useIdleAutosave";

export default function NotesPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-slate-400">Loading…</div>}>
      <Notes />
    </Suspense>
  );
}

function Notes() {
  const params = useSearchParams();
  const openId = params.get("open");

  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [active, setActive] = useState<Note | null>(null);
  const [showCompose, setShowCompose] = useState(false);

  async function refresh() {
    try {
      const n = await listNotes();
      setNotes(n);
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

  useEffect(() => {
    if (openId) getNote(openId).then(setActive).catch(() => {});
  }, [openId]);

  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">My Notes</h1>
        <button
          onClick={() => setShowCompose(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2.5 text-sm font-semibold text-white active:scale-95"
        >
          <Plus size={16} /> New
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-500">Your kept notes, saved and searchable.</p>

      {offline && (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          Can’t reach the backend. Start it in the <code>backend</code> folder.
        </div>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          [0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
          ))
        ) : notes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <FileText className="mx-auto text-slate-300" size={28} />
            <p className="mt-2 font-semibold">No notes yet</p>
            <p className="mt-1 text-sm text-slate-500">Record a meeting or write one manually.</p>
          </div>
        ) : (
          notes.map((n) => (
            <button
              key={n.id}
              onClick={() => setActive(n)}
              className="block w-full rounded-2xl border border-slate-200 bg-white p-4 text-left active:scale-[.99]"
            >
              <div className="flex items-center gap-2">
                <SourceBadge source={n.source} />
                <span className="ml-auto text-xs text-slate-400">{formatDateTime(n.updated_at)}</span>
              </div>
              <p className="mt-2 font-semibold">{n.title}</p>
              <p className="mt-1 text-xs text-slate-400">
                {n.points.filter((p) => p.status !== "deleted").length} point(s)
              </p>
              {n.points[0] && (
                <p className="mt-1 line-clamp-2 text-sm text-slate-500">{n.points[0].content}</p>
              )}
            </button>
          ))
        )}
      </div>

      {active && (
        <NoteDetail
          note={active}
          onClose={() => setActive(null)}
          onChanged={(updated) => {
            setActive(updated);
            setNotes((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
          }}
          onDeleted={(id) => {
            setActive(null);
            setNotes((prev) => prev.filter((x) => x.id !== id));
          }}
        />
      )}

      {showCompose && (
        <ComposeNote
          onClose={() => setShowCompose(false)}
          onCreated={(n) => {
            setShowCompose(false);
            setNotes((prev) => [n, ...prev]);
          }}
        />
      )}
    </div>
  );
}

function SourceBadge({ source }: { source: string }) {
  const map: Record<string, [string, string, typeof Mic]> = {
    voice: ["Voice", "bg-blue-50 text-blue-700", Mic],
    manual: ["Manual", "bg-violet-50 text-violet-700", NotebookPen],
    meeting: ["Meeting", "bg-emerald-50 text-emerald-700", FileText],
  };
  const [label, cls, Icon] = map[source] ?? map.manual;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${cls}`}>
      <Icon size={12} /> {label}
    </span>
  );
}

function NoteDetail({
  note,
  onClose,
  onChanged,
  onDeleted,
}: {
  note: Note;
  onClose: () => void;
  onChanged: (n: Note) => void;
  onDeleted: (id: string) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editingPoint, setEditingPoint] = useState<string | null>(null);
  const [pointText, setPointText] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [busy, setBusy] = useState(false);

  const visiblePoints = note.points.filter((p) => p.status !== "deleted");

  async function saveTitle() {
    setBusy(true);
    try {
      const updated = await updateNote(note.id, { title });
      onChanged(updated);
      setEditingTitle(false);
    } finally {
      setBusy(false);
    }
  }

  async function savePoint(pid: string) {
    const updated = await updatePoint(note.id, pid, { content: pointText });
    onChanged(updated);
    setEditingPoint(null);
  }

  async function removePoint(pid: string) {
    const updated = await updatePoint(note.id, pid, { status: "deleted" });
    onChanged(updated);
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="safe-bottom flex items-center gap-3 border-b border-slate-200 p-4">
        <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
          <ArrowLeft size={20} />
        </button>
        <SourceBadge source={note.source} />
        <button
          onClick={() => setConfirmDel(true)}
          className="ml-auto rounded-lg p-2 text-red-500 hover:bg-red-50"
          aria-label="Delete note"
        >
          <Trash2 size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {editingTitle ? (
          <div className="flex items-center gap-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 p-2.5 text-xl font-bold outline-none focus:border-blue-500"
            />
            <button onClick={saveTitle} disabled={busy} className="rounded-lg bg-blue-600 p-2.5 text-white">
              {busy ? <Loader2 className="animate-spin" size={18} /> : <Check size={18} />}
            </button>
          </div>
        ) : (
          <button onClick={() => setEditingTitle(true)} className="flex items-start gap-2 text-left">
            <h1 className="text-2xl font-bold">{note.title}</h1>
            <Pencil size={15} className="mt-1.5 shrink-0 text-slate-400" />
          </button>
        )}
        <p className="mt-1 text-sm text-slate-400">{formatDateTime(note.updated_at)}</p>

        <h2 className="mt-6 text-sm font-bold text-slate-500">POINTS</h2>
        <div className="mt-2 space-y-2.5">
          {visiblePoints.length === 0 && (
            <p className="text-sm text-slate-400">All points were removed from this note.</p>
          )}
          {visiblePoints.map((p, i) => (
            <div key={p.id} className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-400">POINT {i + 1}</span>
                <div className="flex gap-1">
                  {editingPoint === p.id ? (
                    <button onClick={() => savePoint(p.id)} className="rounded-md p-1.5 text-blue-600 hover:bg-blue-50">
                      <Check size={16} />
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setEditingPoint(p.id);
                        setPointText(p.content);
                      }}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100"
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                  <button onClick={() => removePoint(p.id)} className="rounded-md p-1.5 text-red-400 hover:bg-red-50">
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              {editingPoint === p.id ? (
                <textarea
                  autoFocus
                  value={pointText}
                  onChange={(e) => setPointText(e.target.value)}
                  rows={3}
                  className="mt-2 w-full rounded-xl border border-slate-300 p-2.5 text-[15px] leading-6 outline-none focus:border-blue-500"
                />
              ) : (
                <p className="mt-1.5 text-[15px] leading-6 text-slate-800">{p.content}</p>
              )}
            </div>
          ))}
        </div>

        {(note.edited_transcript || note.original_transcript) && (
          <div className="mt-6">
            <button
              onClick={() => setShowTranscript((s) => !s)}
              className="text-sm font-semibold text-blue-600"
            >
              {showTranscript ? "Hide" : "Show"} original transcript
            </button>
            {showTranscript && (
              <p className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
                {note.edited_transcript || note.original_transcript}
              </p>
            )}
          </div>
        )}
      </div>

      {confirmDel && (
        <ConfirmModal
          title="Delete this note?"
          body="This permanently removes the note and all its points. This cannot be undone."
          confirmLabel="Delete"
          onCancel={() => setConfirmDel(false)}
          onConfirm={async () => {
            await deleteNote(note.id);
            onDeleted(note.id);
          }}
        />
      )}
    </div>
  );
}

function ComposeNote({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (n: Note) => void;
}) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Auto-save after 5 minutes of inactivity so a half-written note isn't lost.
  useIdleAutosave(
    () => {
      if (!busy && (title.trim() || body.trim())) create();
    },
    5 * 60 * 1000,
    true
  );

  async function create() {
    if (!title.trim() && !body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const points = body
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((content, i) => ({ content, status: "kept" as const, sort_order: i }));
      const note = await saveNote({
        title: title.trim() || "Untitled note",
        source: "manual",
        points: points.length ? points : [{ content: body.trim() || "(empty)", status: "kept", sort_order: 0 }],
      });
      onCreated(note);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white">
      <div className="flex items-center gap-3 border-b border-slate-200 p-4">
        <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
          <X size={20} />
        </button>
        <h1 className="font-bold">New note</h1>
        <button
          onClick={create}
          disabled={busy}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 active:scale-95"
        >
          {busy ? <Loader2 className="animate-spin" size={16} /> : <Check size={16} />} Save
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Title"
          className="w-full text-2xl font-bold outline-none placeholder:text-slate-300"
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write one point per line…"
          className="mt-4 min-h-72 w-full resize-y text-base leading-7 outline-none placeholder:text-slate-300"
        />
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
