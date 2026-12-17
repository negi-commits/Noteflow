import Link from "next/link";

export default function DocumentsPage() {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <Link href="/" className="text-sm text-blue-700">← Dashboard</Link>
      <h1 className="mt-6 text-3xl font-bold">Documents</h1>
      <p className="mt-2 text-slate-600">PDF, DOCX and TXT parsing will be connected in a later phase.</p>
      <div className="mt-8 rounded-2xl border bg-white p-8 text-center">
        <div className="text-4xl">📁</div>
        <p className="mt-3 font-semibold">Document reader coming next</p>
        <p className="mt-2 text-sm text-slate-500">No files are uploaded or processed in this starter.</p>
      </div>
    </main>
  );
}
