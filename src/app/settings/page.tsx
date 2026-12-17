"use client";

import { useEffect, useState } from "react";
import {
  Bell, BellOff, Server, Cpu, Smartphone, CheckCircle2, XCircle, Loader2, Send,
} from "lucide-react";
import { health, sendTestPush } from "@/lib/api";
import { pushSupported, enablePush, disablePush, currentSubscription } from "@/lib/push";
import { getDeviceId } from "@/lib/device";

export default function SettingsPage() {
  const [serverOk, setServerOk] = useState<boolean | null>(null);
  const [pushOnServer, setPushOnServer] = useState(false);
  const [aiModel, setAiModel] = useState("");
  const [subscribed, setSubscribed] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission | "unsupported">("default");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [deviceId, setDeviceId] = useState("");

  useEffect(() => {
    setDeviceId(getDeviceId());
    setPerm(pushSupported() ? Notification.permission : "unsupported");
    health().then((h) => {
      setServerOk(!!h);
      if (h) {
        setPushOnServer(h.push);
        setAiModel((h as { ai_model?: string }).ai_model || "");
      }
    });
    currentSubscription().then((s) => setSubscribed(!!s));
  }, []);

  async function toggleNotifications() {
    setBusy(true);
    setMsg("");
    try {
      if (subscribed) {
        await disablePush();
        setSubscribed(false);
        setMsg("Notifications turned off on this device.");
      } else {
        const res = await enablePush();
        if (res.ok) {
          setSubscribed(true);
          setPerm("granted");
          setMsg("Notifications enabled. You’ll get meeting reminders.");
        } else {
          setMsg(res.reason);
        }
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Something went wrong enabling notifications.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setMsg("");
    try {
      const res = await sendTestPush();
      setMsg(res.sent > 0 ? "Test notification sent — check your device." : "No active subscription found.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Could not send a test notification.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold">Settings</h1>
      <p className="mt-1 text-sm text-slate-500">Notifications, server status and this device.</p>

      {/* Notifications */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <div className={`flex h-11 w-11 items-center justify-center rounded-xl ${subscribed ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500"}`}>
            {subscribed ? <Bell size={20} /> : <BellOff size={20} />}
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Meeting reminders</p>
            <p className="text-sm text-slate-500">
              {perm === "unsupported"
                ? "Not supported by this browser."
                : subscribed
                ? "On — reminders arrive as push notifications."
                : "Off — turn on to get reminders even when the app is closed."}
            </p>
          </div>
        </div>

        {perm !== "unsupported" && (
          <div className="mt-4 flex gap-2">
            <button
              onClick={toggleNotifications}
              disabled={busy || !pushOnServer}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold active:scale-95 disabled:opacity-50 ${
                subscribed ? "border border-slate-300 text-slate-700" : "bg-blue-600 text-white"
              }`}
            >
              {busy ? <Loader2 className="animate-spin" size={16} /> : subscribed ? <BellOff size={16} /> : <Bell size={16} />}
              {subscribed ? "Turn off" : "Enable notifications"}
            </button>
            {subscribed && (
              <button
                onClick={test}
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-3 text-sm font-semibold text-slate-700 active:scale-95"
              >
                <Send size={16} /> Test
              </button>
            )}
          </div>
        )}

        {!pushOnServer && serverOk && (
          <p className="mt-3 text-xs text-amber-600">
            The server reports push is unavailable (VAPID keys not initialised).
          </p>
        )}
        {msg && <p className="mt-3 text-sm text-slate-600">{msg}</p>}
      </section>

      {/* iOS note */}
      <p className="mt-3 px-1 text-xs leading-5 text-slate-400">
        On iPhone/iPad, push notifications only work after you add NoteFlow to the Home Screen
        (Share → Add to Home Screen) and open it from there. Android Chrome works once installed
        or in the browser. HTTPS is required except on localhost.
      </p>

      {/* Status */}
      <section className="mt-6 space-y-3">
        <h2 className="text-sm font-bold text-slate-500">STATUS</h2>
        <StatusRow icon={Server} label="Backend API" ok={serverOk} value={serverOk ? "Connected" : "Unreachable"} />
        <StatusRow icon={Cpu} label="AI model" ok={serverOk ? true : null} value={aiModel || "—"} />
        <StatusRow icon={Bell} label="Push service" ok={pushOnServer} value={pushOnServer ? "Ready" : "Off"} />
      </section>

      {/* Device */}
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-3">
          <Smartphone className="text-slate-400" size={20} />
          <div className="min-w-0">
            <p className="font-semibold">This device</p>
            <p className="truncate text-xs text-slate-400">ID: {deviceId}</p>
          </div>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-400">
          There is no login yet. Your notes, meetings and reminders are tied to this device’s id
          (stored locally). Another device gets its own separate space. This is the data boundary
          for the prototype — not secure cross-device sync.
        </p>
      </section>
    </div>
  );
}

function StatusRow({
  icon: Icon,
  label,
  ok,
  value,
}: {
  icon: typeof Server;
  label: string;
  ok: boolean | null;
  value: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
      <Icon size={18} className="text-slate-400" />
      <span className="font-medium">{label}</span>
      <span className="ml-auto flex items-center gap-1.5 text-sm text-slate-500">
        {value}
        {ok === true && <CheckCircle2 size={16} className="text-emerald-500" />}
        {ok === false && <XCircle size={16} className="text-red-400" />}
      </span>
    </div>
  );
}
