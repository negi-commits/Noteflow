import { useCallback, useEffect, useRef } from "react";

// Calls `onIdle` once after `delayMs` of no user input (mouse/key/touch).
// Any interaction resets the timer. Fires at most once per idle period; call
// the returned `reset` to re-arm it after a save.
export function useIdleAutosave(
  onIdle: () => void,
  delayMs: number = 5 * 60 * 1000,
  enabled: boolean = true
) {
  const cb = useRef(onIdle);
  cb.current = onIdle;
  const timer = useRef<number | null>(null);
  const fired = useRef(false);

  const reset = useCallback(() => {
    fired.current = false;
    if (timer.current) window.clearTimeout(timer.current);
    if (!enabled) return;
    timer.current = window.setTimeout(() => {
      if (!fired.current) {
        fired.current = true;
        cb.current();
      }
    }, delayMs);
  }, [delayMs, enabled]);

  useEffect(() => {
    if (!enabled) return;
    reset();
    const events = ["mousedown", "keydown", "touchstart", "pointerdown", "input"];
    const handler = () => reset();
    events.forEach((e) => window.addEventListener(e, handler, { passive: true }));
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
      events.forEach((e) => window.removeEventListener(e, handler));
    };
  }, [reset, enabled]);

  return reset;
}
