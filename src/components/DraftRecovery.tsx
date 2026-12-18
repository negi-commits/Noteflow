"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { FileClock, X } from "lucide-react";
import { getAllDrafts, deleteDraft } from "@/lib/idb";
import type { Draft } from "@/lib/types";

// Shows a one-time banner when an unfinished capture draft exists, so the user
// can resume exactly where they left off. Hidden on the voice page itself
// (that page handles its own resume).
export default function DraftRecovery() {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [capturing, setCapturing] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  // The capture screen announces when a recording is in progress; hide the
  // banner then so it doesn't sit on top of the recorder.
  useEffect(() => {
    const on = (e: Event) => setCapturing(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener("noteflow:capture", on);
    return () => window.removeEventListener("noteflow:capture", on);
  }, []);

  useEffect(() => {
    if (pathname.startsWith("/voice")) {
      setDraft(null);
      return;
    }
    let active = true;
    getAllDrafts().then((drafts) => {
      const unfinished = drafts.find((d) => d.workflowStage !== "done");
      if (active) setDraft(unfinished ?? null);
    });
    return () => {
      active = false;
    };
  }, [pathname]);

  if (!draft || capturing) return null;

  return (
    <div className="mx-auto mb-4 max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-3">
        <FileClock className="mt-0.5 shrink-0 text-amber-600" size={20} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-amber-900">You have an unfinished meeting note.</p>
          <p className="mt-0.5 truncate text-sm text-amber-800">
            {draft.subject || "Untitled meeting"}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => router.push(`/voice?resume=${draft.id}`)}
              className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white active:scale-95"
            >
              Continue draft
            </button>
            <button
              onClick={async () => {
                await deleteDraft(draft.id);
                setDraft(null);
              }}
              className="rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-amber-800 active:scale-95"
            >
              Discard
            </button>
          </div>
        </div>
        <button
          aria-label="Dismiss"
          onClick={() => setDraft(null)}
          className="rounded-lg p-1 text-amber-500 hover:bg-amber-100"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
}
