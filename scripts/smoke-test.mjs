#!/usr/bin/env node
// NoteFlow end-to-end smoke test.
//
// Checks every server feature against a running NoteFlow (the live Vercel site
// by default): health, AI notes + meeting detection, Deepgram transcription and
// voice, long-recording upload via Supabase Storage, notes, meetings with the
// 15-minute reminder, drafts, push, and the security checks.
//
// It uses its own throw-away device id and deletes everything it creates.
//
//   npm run test:live                          # tests https://noteflow01.vercel.app
//   npm run test:live -- http://localhost:3000 # tests a local dev server
//   CRON_SECRET=... npm run test:live          # also runs the reminder sweep
//
// Needs Node 18+ (built-in fetch). Exit code 1 if anything fails.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const BASE = (process.argv[2] || process.env.NOTEFLOW_URL || "https://noteflow01.vercel.app").replace(/\/$/, "");
const DEVICE = `smoke-test-${Date.now()}`;
const IST = "Asia/Kolkata";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

let passed = 0;
let failed = 0;
let skipped = 0;
const created = { notes: [], meetings: [], drafts: [] };

/* ---------- tiny test harness ---------- */
const color = (c, s) => (process.stdout.isTTY ? `\x1b[${c}m${s}\x1b[0m` : s);
function section(title) {
  console.log(`\n${color("1", title)}`);
}
async function test(name, fn) {
  const t0 = Date.now();
  try {
    const note = await fn();
    passed++;
    console.log(`  ${color("32", "PASS")} ${name}${note ? color("2", ` — ${note}`) : ""} ${color("2", `(${Date.now() - t0} ms)`)}`);
  } catch (err) {
    if (err?.skip) {
      skipped++;
      console.log(`  ${color("33", "SKIP")} ${name} — ${err.message}`);
      return;
    }
    failed++;
    console.log(`  ${color("31", "FAIL")} ${name} — ${err?.message ?? err}`);
  }
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
function skip(msg) {
  const e = new Error(msg);
  e.skip = true;
  throw e;
}

/** Call the NoteFlow API. Returns { status, body } (body = JSON, text, or bytes). */
async function api(method, path, { body, form, device = DEVICE, headers = {} } = {}) {
  const h = { ...headers };
  if (device) h["X-Device-Id"] = device;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, { method, headers: h, body: payload });
  const type = res.headers.get("content-type") || "";
  let out;
  if (res.status === 204) out = null;
  else if (type.includes("json")) out = await res.json();
  else if (type.startsWith("audio/")) out = new Uint8Array(await res.arrayBuffer());
  else out = await res.text();
  return { status: res.status, body: out, headers: res.headers };
}

/** YYYY-MM-DD and hour of an instant, in India time. */
function istParts(date) {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: IST }).format(date);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", hourCycle: "h23" }).format(date));
  return { ymd, hour };
}

/** 3 seconds of digital silence as a 16-bit mono WAV. */
function silentWav(seconds = 3, rate = 16000) {
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  return b;
}

function audioForm(buf, name, type = "audio/wav") {
  const form = new FormData();
  form.append("file", new Blob([buf], { type }), name);
  return form;
}

/* ---------- the tests ---------- */
async function main() {
  console.log(color("1", `NoteFlow smoke test → ${BASE}`));
  console.log(color("2", `test device: ${DEVICE}`));
  const speech = await readFile(here("./fixtures/sample-speech.wav"));
  let health = {};

  section("1. Server health");
  await test("GET /health reports healthy with every service configured", async () => {
    const r = await api("GET", "/health", { device: null });
    expect(r.status === 200, `HTTP ${r.status}`);
    health = r.body;
    const missing = ["database", "push", "groq_configured", "deepgram_configured"].filter((k) => !health[k]);
    expect(health.status === "healthy" && !missing.length, `not configured: ${missing.join(", ") || health.status}`);
    return `AI model ${health.ai_model}`;
  });
  await test("GET /api/push/public-key returns the VAPID key", async () => {
    const r = await api("GET", "/api/push/public-key", { device: null });
    expect(r.status === 200 && /^[A-Za-z0-9_-]{80,}$/.test(r.body.publicKey || ""), `HTTP ${r.status}`);
    return `${r.body.publicKey.slice(0, 12)}…`;
  });

  section("2. Deepgram (voice + transcription)");
  await test("GET /api/speak returns spoken audio (Deepgram voice)", async () => {
    const r = await api("GET", `/api/speak?text=${encodeURIComponent("What is the subject, Sir?")}`);
    if (r.status === 404) skip("this deployment doesn't have /api/speak yet");
    expect(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 120)}`);
    expect(r.headers.get("content-type")?.startsWith("audio/") && r.body.length > 2000, "not an audio file");
    return `${r.body.length} bytes MP3`;
  });
  await test("POST /api/transcribe turns real speech into text", async () => {
    const r = await api("POST", "/api/transcribe", { form: audioForm(speech, "speech.wav") });
    expect(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 160)}`);
    expect(/budget/i.test(r.body.transcript), `unexpected transcript: "${r.body.transcript}"`);
    return `"${r.body.transcript}"`;
  });
  await test("POST /api/transcribe returns an empty transcript for silence", async () => {
    const r = await api("POST", "/api/transcribe", { form: audioForm(silentWav(), "silence.wav") });
    expect(r.status === 200 && r.body.transcript === "", `got "${r.body.transcript}"`);
  });

  section("3. Long recordings (Supabase Storage → Deepgram)");
  await test("upload-url → direct upload → from-storage transcribes it", async () => {
    if (!health.long_recordings) skip("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set on the server");
    const u = await api("POST", "/api/transcribe/upload-url", { body: { contentType: "audio/wav" } });
    expect(u.status === 200 && u.body.uploadUrl && u.body.path, `upload-url HTTP ${u.status}: ${JSON.stringify(u.body)}`);
    const put = await fetch(u.body.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "audio/wav", "x-upsert": "false" },
      body: speech,
    });
    expect(put.ok, `upload to Supabase failed: HTTP ${put.status} ${await put.text()}`);
    const t = await api("POST", "/api/transcribe/from-storage", { body: { path: u.body.path } });
    expect(t.status === 200 && /budget/i.test(t.body.transcript), `HTTP ${t.status}: ${JSON.stringify(t.body).slice(0, 160)}`);
    return `"${t.body.transcript.slice(0, 50)}…"`;
  });

  section("4. AI notes + meeting detection (Groq)");
  await test("POST /api/notes/generate writes points and finds 'tomorrow at 11 am'", async () => {
    const r = await api("POST", "/api/notes/generate", {
      body: {
        transcript:
          "The CRM migration is finished. Priya will send the report. Tomorrow at 11 am we will review the budget with the finance team.",
        now: new Date().toISOString(),
        timezone: IST,
      },
    });
    expect(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 160)}`);
    expect(r.body.points?.length > 0, "no points");
    const tomorrow = istParts(new Date(Date.now() + 86_400_000)).ymd;
    const hit = (r.body.meetings || []).find((m) => {
      const p = istParts(new Date(m.start_time));
      return p.ymd === tomorrow && p.hour === 11;
    });
    expect(hit, `expected a meeting on ${tomorrow} 11:00 IST, got ${JSON.stringify(r.body.meetings)}`);
    return `${r.body.points.length} points, meeting "${hit.title}" ${tomorrow} 11:00 IST`;
  });

  section("5. Notes");
  let note;
  await test("create a note with points", async () => {
    const r = await api("POST", "/api/notes", {
      body: {
        title: "Smoke test note",
        source: "voice",
        original_transcript: "raw",
        points: [
          { content: "Decision: ship it", status: "kept", sort_order: 0 },
          { content: "Action: test it", status: "kept", sort_order: 1 },
        ],
      },
    });
    expect(r.status === 201 && r.body.id, `HTTP ${r.status}`);
    note = r.body;
    created.notes.push(note.id);
    expect(/Z$/.test(note.created_at), "timestamp is not UTC");
  });
  await test("rename it, edit a point, and list it", async () => {
    if (!note) skip("no note");
    const u = await api("PUT", `/api/notes/${note.id}`, { body: { title: "Smoke test note (renamed)" } });
    expect(u.status === 200 && u.body.title.endsWith("(renamed)"), `rename HTTP ${u.status}`);
    const p = await api("PATCH", `/api/notes/${note.id}/points/${note.points[1].id}`, { body: { status: "deleted" } });
    expect(p.status === 200 && p.body.points[1].status === "deleted", `point HTTP ${p.status}`);
    const l = await api("GET", "/api/notes");
    expect(l.status === 200 && l.body.some((n) => n.id === note.id), "not in list");
  });
  await test("another device cannot see it", async () => {
    if (!note) skip("no note");
    const r = await api("GET", `/api/notes/${note.id}`, { device: `${DEVICE}-other` });
    expect(r.status === 404, `HTTP ${r.status}`);
  });

  section("6. Meetings + 15-minute reminder");
  let meeting;
  await test("schedule a meeting the way Approve does (reminder 15 min before)", async () => {
    const start = new Date(Date.now() + 2 * 86_400_000);
    start.setUTCSeconds(0, 0);
    const r = await api("POST", "/api/meetings", {
      body: {
        title: "Smoke test meeting",
        start_time: start.toISOString(),
        timezone: IST,
        description: "From your note: Smoke test",
        reminders: [{ minutes_before: 15 }],
      },
    });
    expect(r.status === 201, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 160)}`);
    meeting = r.body;
    created.meetings.push(meeting.id);
    const rem = meeting.reminders[0];
    const diff = (new Date(meeting.start_time) - new Date(rem.reminder_time)) / 60000;
    expect(diff === 15 && rem.status === "pending", `reminder ${diff} min before, status ${rem.status}`);
    return `reminder "${rem.offset_label}"`;
  });
  await test("it appears in upcoming reminders", async () => {
    if (!meeting) skip("no meeting");
    const r = await api("GET", "/api/reminders");
    expect(r.status === 200 && r.body.some((x) => x.meetingId === meeting.id), "not listed");
  });
  await test("cancel it (deletes the reminder too)", async () => {
    if (!meeting) skip("no meeting");
    const d = await api("DELETE", `/api/meetings/${meeting.id}`);
    expect(d.status === 204, `HTTP ${d.status}`);
    created.meetings = created.meetings.filter((id) => id !== meeting.id);
    const r = await api("GET", "/api/reminders");
    expect(!r.body.some((x) => x.meetingId === meeting.id), "reminder still listed");
  });

  section("7. Drafts");
  await test("save, update, list and delete a draft", async () => {
    const a = await api("POST", "/api/drafts", { body: { subject: "Smoke draft", workflow_stage: "review" } });
    expect(a.status === 200 && a.body.id, `HTTP ${a.status}`);
    created.drafts.push(a.body.id);
    const b = await api("POST", "/api/drafts", { body: { id: a.body.id, subject: "Smoke draft 2" } });
    expect(b.body.subject === "Smoke draft 2", "update failed");
    const l = await api("GET", "/api/drafts");
    expect(l.body.some((d) => d.id === a.body.id), "not listed");
    const d = await api("DELETE", `/api/drafts/${a.body.id}`);
    expect(d.status === 204, `delete HTTP ${d.status}`);
    created.drafts = created.drafts.filter((id) => id !== a.body.id);
  });

  section("8. Push subscriptions");
  await test("subscribe, test-send, unsubscribe (dummy browser)", async () => {
    const sub = {
      endpoint: `https://example.invalid/push/${DEVICE}`,
      keys: {
        p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
        auth: "tBHItJI5svbpez7KI4CCXg",
      },
    };
    expect((await api("POST", "/api/push/subscribe", { body: sub })).status === 201, "subscribe failed");
    const t = await api("POST", "/api/push/test");
    expect(t.status === 200 && t.body.sent === 0, `test-send HTTP ${t.status} sent=${t.body?.sent}`);
    expect((await api("POST", "/api/push/unsubscribe", { body: { endpoint: sub.endpoint } })).status === 200, "unsubscribe failed");
    const none = await api("POST", "/api/push/test");
    expect(none.status === 404, `after unsubscribe HTTP ${none.status}`);
  });

  section("9. Security");
  await test("requests without a device id are refused", async () => {
    const r = await api("GET", "/api/notes", { device: null });
    expect(r.status === 400, `HTTP ${r.status}`);
  });
  await test("invalid input is rejected with 422", async () => {
    const r = await api("POST", "/api/notes", { body: { points: "not a list" } });
    expect(r.status === 422, `HTTP ${r.status}`);
  });
  await test("reminder cron refuses calls without the secret", async () => {
    const r = await api("POST", "/api/cron/reminders", { device: null });
    expect(r.status === 401, `HTTP ${r.status} (500 means CRON_SECRET isn't set on the server)`);
  });
  await test("reminder cron runs with the secret", async () => {
    if (!process.env.CRON_SECRET) skip("set CRON_SECRET to include this");
    const r = await api("POST", "/api/cron/reminders", {
      device: null,
      headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
    });
    expect(r.status === 200 && typeof r.body.due === "number", `HTTP ${r.status}`);
    return JSON.stringify(r.body);
  });

  section("10. Greeting (Indian time)");
  await test("greets by IST whatever the device time zone", async () => {
    let mod;
    try {
      // Import by file URL (a plain Windows path like C:\... can't be imported).
      mod = await import(new URL("../src/lib/greeting.ts", import.meta.url).href);
    } catch (e) {
      skip(`couldn't load src/lib/greeting.ts (${e?.code || e?.message}); needs Node 22.6+`);
    }
    const at = (t) => mod.indianGreeting(new Date(`2026-01-15T${t}:00+05:30`));
    const cases = { "04:59": "Good evening", "05:00": "Good morning", "11:59": "Good morning", "12:00": "Good afternoon", "16:59": "Good afternoon", "17:00": "Good evening" };
    for (const [t, want] of Object.entries(cases)) expect(at(t) === want, `${t} IST gave "${at(t)}", expected "${want}"`);
  });
}

async function cleanup() {
  for (const id of created.notes) await api("DELETE", `/api/notes/${id}`).catch(() => {});
  for (const id of created.meetings) await api("DELETE", `/api/meetings/${id}`).catch(() => {});
  for (const id of created.drafts) await api("DELETE", `/api/drafts/${id}`).catch(() => {});
}

try {
  await main();
} finally {
  await cleanup();
  console.log(
    `\n${color("1", "Result:")} ${color("32", `${passed} passed`)}, ${failed ? color("31", `${failed} failed`) : "0 failed"}, ${skipped} skipped` +
      color("2", "  (test data cleaned up)")
  );
  process.exitCode = failed ? 1 : 0;
}
