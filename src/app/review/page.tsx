import Link from "next/link";

export default function ReviewPage() {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <Link href="/" className="text-sm text-blue-700">← Dashboard</Link>
      <h1 className="mt-6 text-3xl font-bold">Pending Review</h1>
      <p className="mt-2 text-slate-600">AI-generated transcripts and OCR results will appear here for approval.</p>
      <div className="mt-8 rounded-2xl border bg-white p-8 text-center text-slate-500">Nothing waiting for review.</div>
    </main>
  );
}
