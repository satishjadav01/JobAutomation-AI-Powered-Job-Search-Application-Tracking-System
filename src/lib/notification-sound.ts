"use client";

const STORAGE_KEY = "jobpilot_notification_sound";

let sharedAudioCtx: AudioContext | null = null;
let listenersAttached = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val === null ? true : val === "true";
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Unlocks Web Audio API on the first user gesture so background notification
 * polling can play the ringing tone cleanly.
 */
export function primeNotificationAudio(): void {
  if (typeof window === "undefined" || listenersAttached) return;
  listenersAttached = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => undefined);
    }
  };

  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock, { passive: true });
}

/**
 * Plays a pleasant 3-note SaaS bell chime using the Web Audio API.
 */
export function playNotificationTone(force = false): void {
  if (!force && !isNotificationSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => undefined);
  }

  const now = ctx.currentTime;
  const notes = [
    { freq: 880, start: 0, duration: 0.24, gain: 0.14 },      // A5
    { freq: 1174.66, start: 0.12, duration: 0.28, gain: 0.16 }, // D6
    { freq: 1318.51, start: 0.25, duration: 0.42, gain: 0.14 }, // E6
  ];

  for (const n of notes) {
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(n.freq, now + n.start);

    gainNode.gain.setValueAtTime(0.0001, now + n.start);
    gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(
      0.0001,
      now + n.start + n.duration
    );

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);

    osc.start(now + n.start);
    osc.stop(now + n.start + n.duration + 0.02);
  }
}
