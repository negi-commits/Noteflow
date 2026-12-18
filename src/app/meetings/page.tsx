"use client";

// Upcoming meetings only. Meetings are created automatically: when a recording
// mentions one ("review call Monday at 4"), NoteFlow asks to schedule it during
// review, and approving adds it here with a reminder 15 minutes before.

import { useEffect, useState } from "react";
import { Bell, CalendarClock, Loader2, Trash2, WifiOff } from "lucide-react";
import { ApiError, deleteMeeting, listMeetings } from "@/lib/api";
import type { Meeting } from "@/lib/types";
import { relativeFromNow } from "@/lib/format";
import ConfirmModal from "@/components/ConfirmModal";

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

export default function MeetingsPage() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [cancelling, setCancelling] = useState<Meeting | null>(null);

  async function refresh() {
    try {
      const all = await listMeetings();
      const now = Date.now();
      setMeetings(
        all
          .filter((m) => m.status === "scheduled" && new Date(m.start_time).getTime() > now)
          .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime())
      );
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

  return (
    <div>
      <h1 className="text-2xl font-bold">Upcoming meetings</h1>
      <p className="mt-1 text-sm text-slate-500">
        Added when you approve a meeting NoteFlow heard in a recording. You get a notification 15 minutes before.
      </p>

      {offline && (
        <div className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          <WifiOff size={18} className="mt-0.5 shrink-0" />
          <span>Can’t reach the server right now.</span>
        </div>
      )}

      <div className="mt-5 space-y-3">
        {loading ? (
          <div className="flex justify-center py-12 text-slate-400">
            <Loader2 className="animate-spin" />
          </div>
        ) : meetings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
            <CalendarClock className="mx-auto text-slate-300" size={30} />
            <p className="mt-3 font-semibold">No upcoming meetings</p>
            <p className="mt-1 text-sm text-slate-500">
              Say something like “let’s meet Monday at 4” while recording, and NoteFlow will offer to schedule it.
            </p>
          </div>
        ) : (
          meetings.map((m) => {
            const reminder = m.reminders[0];
            return (
              <div key={m.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <CalendarClock size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{m.title}</p>
                    <p className="mt-0.5 text-sm text-slate-600">
                      {when(m.start_time)} · {relativeFromNow(m.start_time)}
                    </p>
                    {reminder && (
                      <p className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                        <Bell size={13} />
                        {reminder.status === "pending"
                          ? `Reminder ${reminder.offset_label.toLowerCase()}`
                          : reminder.status === "sent"
                          ? "Reminder sent"
                          : `Reminder ${reminder.status}`}
                      </p>
                    )}
                    {m.description && <p className="mt-1 text-xs text-slate-400">{m.description}</p>}
                  </div>
                  <button
                    onClick={() => setCancelling(m)}
                    aria-label={`Cancel ${m.title}`}
                    className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {cancelling && (
        <ConfirmModal
          title="Cancel this meeting?"
          body={`“${cancelling.title}” and its reminder will be removed. This cannot be undone.`}
          confirmLabel="Cancel meeting"
          onCancel={() => setCancelling(null)}
          onConfirm={async () => {
            await deleteMeeting(cancelling.id);
            setCancelling(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}
