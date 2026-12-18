"use client";

import { Suspense } from "react";
import VoiceFlow from "@/components/VoiceFlow";

// Same capture flow as Home; kept so "Continue draft" links (?resume=) work.
export default function VoicePage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-slate-400">Loading…</div>}>
      <VoiceFlow />
    </Suspense>
  );
}
