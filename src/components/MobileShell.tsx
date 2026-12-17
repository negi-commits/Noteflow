"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, FileText, Mic, CalendarClock, Settings, Sparkles } from "lucide-react";
import BottomNav from "./BottomNav";
import { registerServiceWorker } from "@/lib/push";

const sideItems = [
  { href: "/", label: "Dashboard", icon: Home },
  { href: "/notes", label: "My Notes", icon: FileText },
  { href: "/voice", label: "Record", icon: Mic },
  { href: "/meetings", label: "Meetings", icon: CalendarClock },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function MobileShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  useEffect(() => {
    registerServiceWorker();
  }, []);

  return (
    <div className="min-h-screen md:flex">
      {/* Desktop sidebar (secondary target) */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-slate-200 bg-white p-6 md:flex">
        <Link href="/" className="text-2xl font-bold tracking-tight">
          Note<span className="text-blue-600">Flow</span>
        </Link>
        <p className="mt-1 text-[10px] font-semibold tracking-[.18em] text-slate-400">
          AI MEETING NOTES
        </p>
        <nav className="mt-8 space-y-1">
          {sideItems.map(({ href, label, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={`flex items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium transition ${
                  active ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon size={18} /> {label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto rounded-2xl bg-blue-50 p-4">
          <Sparkles className="text-blue-700" size={18} />
          <p className="mt-2 text-sm font-semibold text-blue-950">Capture first.</p>
          <p className="mt-0.5 text-xs leading-5 text-blue-800">
            Let AI organize your meetings into clear points.
          </p>
        </div>
      </aside>

      {/* Main content */}
      <div className="min-w-0 flex-1 md:ml-64">
        <main className="mx-auto w-full max-w-2xl px-4 pb-28 pt-5 md:max-w-3xl md:px-8 md:pb-10 md:pt-8">
          {children}
        </main>
      </div>

      {/* Mobile bottom nav */}
      <div className="md:hidden">
        <BottomNav />
      </div>
    </div>
  );
}
