// NoteFlow's spoken voice, from Deepgram text-to-speech (via /api/speak).
//
// - prepareSpeech(text) fetches the audio ahead of time, so the question can
//   play instantly when the user taps (generating it takes 1–2 s).
// - speak(text) plays it through ONE shared <audio> element. iPhone only lets
//   audio start from a tap; once this element has played inside a tap, later
//   plays on it are allowed too.
// - If Deepgram can't be reached, it falls back to the phone's built-in voice.

import { getDeviceId } from "./device";

const pending = new Map<string, Promise<string | null>>();
const ready = new Map<string, string>(); // text -> object URL of the MP3
let player: HTMLAudioElement | null = null;

function audioEl(): HTMLAudioElement {
  if (!player) {
    player = new Audio();
    player.preload = "auto";
  }
  return player;
}

/** Fetch (and cache) the spoken audio for a phrase. Resolves to a URL or null. */
export function prepareSpeech(text: string): Promise<string | null> {
  let p = pending.get(text);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetch(`/api/speak?text=${encodeURIComponent(text)}`, {
          headers: { "X-Device-Id": getDeviceId() },
        });
        if (!res.ok) return null;
        const url = URL.createObjectURL(await res.blob());
        ready.set(text, url);
        return url;
      } catch {
        return null;
      }
    })();
    pending.set(text, p);
  }
  return p;
}

/** The phone's own voice, used only when Deepgram audio isn't available. */
function browserSpeak(text: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const synth = window.speechSynthesis;
      if (!synth) return resolve();
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      const u = new SpeechSynthesisUtterance(text);
      u.onend = finish;
      u.onerror = finish;
      synth.cancel();
      synth.speak(u);
      window.setTimeout(finish, 4000);
    } catch {
      resolve();
    }
  });
}

function play(url: string, text: string): Promise<void> {
  return new Promise((resolve) => {
    const a = audioEl();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      a.onended = null;
      a.onerror = null;
      resolve();
    };
    a.onended = finish;
    a.onerror = () => browserSpeak(text).then(finish);
    a.src = url;
    // Must run synchronously inside the tap on iPhone — no awaits before this.
    const started = a.play();
    if (started) started.catch(() => browserSpeak(text).then(finish));
    window.setTimeout(finish, 8000); // never hang the flow
  });
}

/**
 * Say `text` in Deepgram's voice. Resolves when it has finished (or failed).
 * Call it directly from a tap handler when possible.
 */
export function speak(text: string): Promise<void> {
  const url = ready.get(text);
  if (url) return play(url, text); // already fetched: plays instantly
  return prepareSpeech(text).then((u) => (u ? play(u, text) : browserSpeak(text)));
}
