"use client";

import { Suspense } from "react";
import VoiceFlow from "@/components/VoiceFlow";

// Home is just the record button: tap -> say the subject -> it records.
export default function Home() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-slate-400">Loading…</div>}>
      <VoiceFlow />
    </Suspense>
  );
}
