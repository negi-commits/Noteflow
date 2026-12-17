import Link from "next/link";

export default function ScannerPage() {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <Link href="/" className="text-sm text-blue-700">← Dashboard</Link>
      <h1 className="mt-6 text-3xl font-bold">Handwriting Scanner</h1>
      <p className="mt-2 text-slate-600">Image upload and OCR will be implemented in a later phase.</p>
      <div className="mt-8 rounded-2xl border bg-white p-8 text-center">
        <div className="text-4xl">📄</div>
        <p className="mt-3 font-semibold">OCR scanner coming next</p>
        <p className="mt-2 text-sm text-slate-500">Gemini Vision integration is not connected yet.</p>
      </div>
    </main>
  );
}
