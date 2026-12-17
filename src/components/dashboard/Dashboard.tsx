import Link from "next/link";
import { FileText, Mic, ScanText, NotebookPen, Upload, Sparkles, Clock3 } from "lucide-react";

const actions = [
  { title: "Record voice", description: "Turn spoken thoughts into text.", href: "/voice", icon: Mic, tint: "bg-blue-50 text-blue-700" },
  { title: "Scan handwriting", description: "Extract text from notebook pages.", href: "/scanner", icon: ScanText, tint: "bg-emerald-50 text-emerald-700" },
  { title: "Write a note", description: "Capture an idea manually.", href: "/notes", icon: NotebookPen, tint: "bg-violet-50 text-violet-700" },
  { title: "Upload document", description: "Read PDF, DOCX and TXT files.", href: "/documents", icon: Upload, tint: "bg-amber-50 text-amber-700" },
];

export default function Dashboard() {
  return (
    <main className="min-h-screen md:flex">
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white p-6 md:block">
        <Link href="/" className="text-2xl font-bold tracking-tight">Note<span className="text-blue-600">Flow.</span></Link>
        <p className="mt-2 text-[10px] font-semibold tracking-[.18em] text-slate-400">YOUR PERSONAL WORKSPACE</p>
        <nav className="mt-10 space-y-2">
          {[
            ["Dashboard", "/"], ["My Notes", "/notes"], ["Voice Notes", "/voice"],
            ["Image Scanner", "/scanner"], ["Documents", "/documents"], ["Pending Review", "/review"], ["Settings", "/settings"],
          ].map(([label, href]) => (
            <Link key={href} href={href} className="block rounded-xl px-4 py-3 text-sm font-medium text-slate-600 hover:bg-blue-50 hover:text-blue-700">{label}</Link>
          ))}
        </nav>
        <div className="mt-12 rounded-2xl bg-blue-50 p-4">
          <Sparkles className="text-blue-700" size={20} />
          <p className="mt-3 font-semibold text-blue-950">Ideas, organized.</p>
          <p className="mt-1 text-xs leading-5 text-blue-800">Capture first. Let AI help organize later.</p>
        </div>
      </aside>

      <section className="min-w-0 flex-1 p-5 md:p-10">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-[.16em] text-slate-400">YOUR PERSONAL WORKSPACE</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Dashboard</h1>
          </div>
          <span className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-500">My workspace</span>
        </header>

        <section className="mt-9 overflow-hidden rounded-3xl bg-gradient-to-r from-blue-700 to-indigo-600 p-8 text-white md:p-10">
          <div className="flex items-center gap-2 text-sm text-blue-100"><Sparkles size={16} /> A calmer place for your thoughts</div>
          <h2 className="mt-4 max-w-xl text-3xl font-bold leading-tight md:text-4xl">Capture your ideas.<br />Never lose a thought.</h2>
          <p className="mt-4 max-w-xl text-sm leading-6 text-blue-100">Record your voice, scan handwritten notes or write something new. Keep everything together and summarize it when you need.</p>
        </section>

        <section className="mt-10">
          <h2 className="text-xl font-bold">Quick actions</h2>
          <p className="mt-1 text-sm text-slate-500">Choose how you want to capture your thoughts.</p>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {actions.map(({ title, description, href, icon: Icon, tint }) => (
              <Link key={href} href={href} className="group rounded-2xl border border-slate-200 bg-white p-5 transition hover:-translate-y-1 hover:border-blue-300 hover:shadow-lg">
                <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${tint}`}><Icon size={23} /></div>
                <h3 className="mt-5 font-semibold group-hover:text-blue-700">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-500">{description}</p>
              </Link>
            ))}
          </div>
        </section>

        <section className="mt-10 grid gap-4 sm:grid-cols-3">
          {[
            ["Saved notes", "0", "Notes you have kept", FileText],
            ["Pending review", "0", "AI drafts to review", Clock3],
            ["Recordings", "0", "Voice sessions", Mic],
          ].map(([title, value, desc, Icon]) => {
            const IconComponent = Icon as typeof FileText;
            return <div key={title as string} className="rounded-2xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between text-slate-500"><span className="text-sm">{title as string}</span><IconComponent size={18} /></div><p className="mt-3 text-3xl font-bold">{value as string}</p><p className="mt-1 text-xs text-slate-400">{desc as string}</p></div>;
          })}
        </section>

        <section className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between"><h2 className="text-xl font-bold">Recent notes</h2><Link href="/notes" className="text-sm font-semibold text-blue-700">View all</Link></div>
          <div className="py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-50 text-slate-400"><FileText /></div>
            <p className="mt-4 font-semibold">No notes yet</p>
            <p className="mt-1 text-sm text-slate-500">Your saved notes will appear here.</p>
          </div>
        </section>
      </section>
    </main>
  );
}
