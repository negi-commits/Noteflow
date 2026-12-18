// Measure how loud a finished recording is, entirely on the device.
//
// Used to tell "the microphone captured silence" (a device/mic problem) apart
// from "there was sound but no recognisable words". Decoding uses an
// OfflineAudioContext, which never touches the live audio session — important
// on iPhone, where attaching audio processing to the mic can silence it.

export type AudioLevel = { peak: number; rms: number; seconds: number };

/** Peak below this (on a 0..1 scale, ≈ -34 dBFS) is treated as silence. */
export const SILENCE_PEAK = 0.02;

export async function measureLevel(blob: Blob): Promise<AudioLevel | null> {
  try {
    const Offline =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!Offline) return null;
    const ctx = new Offline(1, 16000, 16000);
    const data = await blob.arrayBuffer();
    // Callback form works on older Safari as well as modern browsers.
    const buffer: AudioBuffer = await new Promise((resolve, reject) =>
      ctx.decodeAudioData(data, resolve, reject)
    );

    let peak = 0;
    let sumSquares = 0;
    let count = 0;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const samples = buffer.getChannelData(c);
      for (let i = 0; i < samples.length; i += 4) {
        const v = Math.abs(samples[i]);
        if (v > peak) peak = v;
        sumSquares += v * v;
        count++;
      }
    }
    return { peak, rms: Math.sqrt(sumSquares / Math.max(1, count)), seconds: buffer.duration };
  } catch {
    return null; // format not decodable here; the caller falls back to a generic message
  }
}

/**
 * Loudness of only the LAST `windowSec` seconds of a recording in progress.
 * Used to notice when the person has finished speaking (voice activity), by
 * decoding the chunks recorded so far — again without touching the live mic.
 */
export async function recentLevel(blob: Blob, windowSec = 0.6): Promise<number | null> {
  try {
    const Offline =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;
    if (!Offline) return null;
    const ctx = new Offline(1, 16000, 16000);
    const data = await blob.arrayBuffer();
    const buffer: AudioBuffer = await new Promise((resolve, reject) =>
      ctx.decodeAudioData(data, resolve, reject)
    );
    const samples = buffer.getChannelData(0);
    const from = Math.max(0, samples.length - Math.floor(windowSec * buffer.sampleRate));
    let peak = 0;
    for (let i = from; i < samples.length; i += 2) peak = Math.max(peak, Math.abs(samples[i]));
    return peak;
  } catch {
    return null;
  }
}
