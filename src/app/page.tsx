"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Mic, FileText, CalendarClock, Bell, Sparkles, ChevronRight, Plus, WifiOff,
} from "lucide-react";
import { listNotes, listMeetings, listUpcomingReminders, ApiError } from "@/lib/api";
import type { Note, Meeting, UpcomingReminder } from "@/lib/types";
import { formatDate, formatDateTime, relativeFromNow } from "@/lib/format";

export default function Dashboard() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [reminders, setReminders] = useState<UpcomingReminder[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [n, m, r] = await Promise.all([
          listNotes(),
          listMeetings(),
          listUpcomingReminders(),
        ]);
        if (!active) return;
        setNotes(n);
        setMeetings(m);
        setReminders(r);
        setOffline(false);
      } catch (e) {
        if (active) setOffline(e instanceof ApiError && e.status === 0);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const upcomingMeetings = meetings
    .filter((m) => m.status === "scheduled" && new Date(m.start_time).getTime() > Date.now())
    .slice(0, 3);
  const nextReminder = reminders[0];
  const recent = notes.slice(0, 4);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <div>
      <header className="flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold tracking-[.14em] text-slate-400">NOTEFLOW</p>
          <h1 className="mt-1 text-2xl font-bold">{greeting}, Sir</h1>
        </div>
        <Link
          href="/settings"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-sm font-bold text-white"
        >
          N
        </Link>
      </header>

      {offline && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <WifiOff size={18} className="mt-0.5 shrink-0" />
          <span>Can’t reach the backend. Start it with <code>uvicorn app.main:app --port 8001</code> in the <code>backend</code> folder.</span>
        </div>
      )}

      {/* Hero / quick record */}
      <Link
        href="/voice"
        className="mt-5 block overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600 to-indigo-600 p-6 text-white active:scale-[.99]"
      >
        <div className="flex items-center gap-2 text-sm text-blue-100">
          <Sparkles size={16} /> Capture a meeting
        </div>
        <h2 className="mt-3 text-2xl font-bold leading-tight">Record & let AI write your notes</h2>
        <p className="mt-2 text-sm text-blue-100">Tap to start a new voice note.</p>
        <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-semibold">
          <Mic size={16} /> Start recording
        </span>
      </Link>

      {/* Stats */}
      <div className="mt-5 grid grid-cols-3 gap-3">
        <Stat icon={FileText} label="Notes" value={loading ? "—" : notes.length} href="/notes" />
        <Stat icon={CalendarClock} label="Meetings" value={loading ? "—" : meetings.length} href="/meetings" />
        <Stat icon={Bell} label="Reminders" value={loading ? "—" : reminders.length} href="/meetings" />
      </div>

      {/* Next reminder */}
      {nextReminder && (
        <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-700">
            <Bell size={14} /> NEXT REMINDER
          </div>
          <p className="mt-2 font-semibold text-blue-950">{nextReminder.meetingTitle}</p>
          <p className="mt-0.5 text-sm text-blue-800">
            {nextReminder.label} · fires {relativeFromNow(nextReminder.reminderTime)}
          </p>
        </div>
      )}

      {/* Upcoming meetings */}
      <Section title="Upcoming meetings" href="/meetings">
        {loading ? (
          <Skeletons />
        ) : upcomingMeetings.length === 0 ? (
          <Empty icon={CalendarClock} text="No upcoming meetings." cta="Schedule one" href="/meetings" />
        ) : (
          upcomingMeetings.map((m) => (
            <Link
              key={m.id}
              href="/meetings"
              className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 active:scale-[.99]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <CalendarClock size={20} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{m.title}</p>
                <p className="mt-0.5 text-sm text-slate-500">{formatDateTime(m.start_time)}</p>
              </div>
              <ChevronRight size={18} className="text-slate-300" />
            </Link>
          ))
        )}
      </Section>

      {/* Recent notes */}
      <Section title="Recent notes" href="/notes">
        {loading ? (
          <Skeletons />
        ) : recent.length === 0 ? (
          <Empty icon={FileText} text="No notes yet." cta="Record your first" href="/voice" />
        ) : (
          recent.map((n) => (
            <Link
              key={n.id}
              href={`/notes?open=${n.id}`}
              className="block rounded-2xl border border-slate-200 bg-white p-4 active:scale-[.99]"
            >
              <div className="flex items-center justify-between gap-3">
                <p className="truncate font-semibold">{n.title}</p>
                <span className="shrink-0 text-xs text-slate-400">{formatDate(n.updated_at)}</span>
              </div>
              {n.points[0] && (
                <p className="mt-1 line-clamp-2 text-sm text-slate-500">{n.points[0].content}</p>
              )}
            </Link>
          ))
        )}
      </Section>
    </div>
  );
}

function Stat({
  icon: Icon,
  label,
  value,
  href,
}: {
  icon: typeof FileText;
  label: string;
  value: number | string;
  href: string;
}) {
  return (
    <Link href={href} className="rounded-2xl border border-slate-200 bg-white p-3 text-center active:scale-95">
      <Icon size={18} className="mx-auto text-slate-400" />
      <p className="mt-1.5 text-2xl font-bold">{value}</p>
      <p className="text-[11px] font-medium text-slate-400">{label}</p>
    </Link>
  );
}

function Section({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-lg font-bold">{title}</h2>
        <Link href={href} className="text-sm font-semibold text-blue-600">
          View all
        </Link>
      </div>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

function Empty({ icon: Icon, text, cta, href }: { icon: typeof FileText; text: string; cta: string; href: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center">
      <Icon className="mx-auto text-slate-300" size={26} />
      <p className="mt-2 text-sm text-slate-500">{text}</p>
      <Link href={href} className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-600">
        <Plus size={15} /> {cta}
      </Link>
    </div>
  );
}

function Skeletons() {
  return (
    <>
      {[0, 1].map((i) => (
        <div key={i} className="h-[72px] animate-pulse rounded-2xl border border-slate-200 bg-slate-100" />
      ))}
    </>
  );
}
