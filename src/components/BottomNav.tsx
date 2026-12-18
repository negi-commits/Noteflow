"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, FileText, Mic, CalendarClock, Settings } from "lucide-react";

const items = [
  { href: "/", label: "Home", icon: Home },
  { href: "/notes", label: "Notes", icon: FileText },
  { href: "/meetings", label: "Meetings", icon: CalendarClock },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export default function BottomNav() {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" || pathname.startsWith("/voice") : pathname.startsWith(href);

  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 backdrop-blur md:left-64">
      <div className="relative mx-auto grid max-w-2xl grid-cols-5 items-end px-2 pt-1.5">
        {items.slice(0, 2).map(({ href, label, icon: Icon }) => (
          <NavItem key={href} href={href} label={label} Icon={Icon} active={isActive(href)} />
        ))}

        {/* Center record FAB. On the home screen it starts recording right away
            (inside the tap, so the subject question can be spoken); from any
            other page it opens home and starts there. */}
        <div className="flex justify-center">
          <Link
            href="/?start=1"
            onClick={(e) => {
              if (pathname === "/" || pathname.startsWith("/voice")) {
                e.preventDefault();
                window.dispatchEvent(new Event("noteflow:record"));
              }
            }}
            aria-label="Record"
            className="relative -top-5 flex h-16 w-16 flex-col items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-600/30 ring-4 ring-white transition active:scale-95"
          >
            <Mic size={26} />
            <span className="text-[10px] font-semibold">Record</span>
          </Link>
        </div>

        {items.slice(2).map(({ href, label, icon: Icon }) => (
          <NavItem key={href} href={href} label={label} Icon={Icon} active={isActive(href)} />
        ))}
      </div>
    </nav>
  );
}

function NavItem({
  href,
  label,
  Icon,
  active,
}: {
  href: string;
  label: string;
  Icon: typeof Home;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={`flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-xl py-1 text-[11px] font-medium transition ${
        active ? "text-blue-700" : "text-slate-400 hover:text-slate-600"
      }`}
    >
      <Icon size={22} strokeWidth={active ? 2.4 : 2} />
      {label}
    </Link>
  );
}
