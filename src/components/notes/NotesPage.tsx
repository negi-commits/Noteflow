"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Trash2, Save } from "lucide-react";

type Note = { id: string; title: string; content: string; updatedAt: string };

export default function NotesPage() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem("ai-notes-items");
    if (stored) setNotes(JSON.parse(stored) as Note[]);
  }, []);

  function persist(next: Note[]) {
    setNotes(next);
    localStorage.setItem("ai-notes-items", JSON.stringify(next));
  }

  function saveNote() {
    if (!title.trim() && !content.trim()) return;
    const note: Note = {
      id: activeId ?? crypto.randomUUID(),
      title: title.trim() || "Untitled note",
      content,
      updatedAt: new Date().toISOString(),
    };
    const next = activeId ? notes.map((item) => item.id === activeId ? note : item) : [note, ...notes];
    persist(next);
    setActiveId(note.id);
    setTitle(note.title);
  }

  function newNote() {
    setActiveId(null);
    setTitle("");
    setContent("");
  }

  function openNote(note: Note) {
    setActiveId(note.id);
    setTitle(note.title);
    setContent(note.content);
  }

  function deleteNote(id: string) {
    const next = notes.filter((note) => note.id !== id);
    persist(next);
    if (activeId === id) newNote();
  }

  return (
    <main className="mx-auto max-w-6xl p-5 md:p-10">
      <Link href="/" className="text-sm text-blue-700">← Dashboard</Link>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-3xl font-bold">My Notes</h1><p className="mt-1 text-sm text-slate-500">Write and organize your thoughts.</p></div>
        <button onClick={newNote} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"><Plus size={17}/> New note</button>
      </div>
      <div className="mt-8 grid gap-5 md:grid-cols-[280px_1fr]">
        <aside className="rounded-2xl border bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-500">SAVED NOTES ({notes.length})</h2>
          {notes.length === 0 ? <p className="py-8 text-center text-sm text-slate-400">No saved notes yet.</p> : notes.map((note) => (
            <div key={note.id} className={`mb-2 flex items-center gap-2 rounded-xl p-3 ${activeId === note.id ? "bg-blue-50" : "hover:bg-slate-50"}`}>
              <button onClick={() => openNote(note)} className="min-w-0 flex-1 text-left"><p className="truncate text-sm font-semibold">{note.title}</p><p className="mt-1 truncate text-xs text-slate-500">{note.content || "No content"}</p></button>
              <button aria-label="Delete note" onClick={() => deleteNote(note.id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={15}/></button>
            </div>
          ))}
        </aside>
        <section className="rounded-2xl border bg-white p-5 md:p-7">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Note title" className="w-full border-0 text-2xl font-bold outline-none placeholder:text-slate-300" />
          <textarea value={content} onChange={(e) => setContent(e.target.value)} placeholder="Start writing your notes..." className="mt-6 min-h-[350px] w-full resize-y border-0 text-base leading-7 outline-none placeholder:text-slate-300" />
          <div className="flex justify-end border-t pt-4"><button onClick={saveNote} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800"><Save size={16}/> Save note</button></div>
        </section>
      </div>
    </main>
  );
}
