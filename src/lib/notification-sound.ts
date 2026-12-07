"use client";

const SOUND_ENABLED_KEY = "jobpilot_notification_sound";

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
    const val = window.localStorage.getItem(SOUND_ENABLED_KEY);
    return val === null ? true : val === "true";
  } catch {
    return true;
  }
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_ENABLED_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

/**
 * Unlocks Web Audio API on the first user gesture so background notification
 * polling can play the Crystal Chime cleanly.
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

const CRYSTAL_CHIME_NOTES = [
  { freq: 659.25, start: 0, duration: 0.35, gain: 0.3, overtoneGain: 0.1 },
  { freq: 987.77, start: 0.09, duration: 0.38, gain: 0.32, overtoneGain: 0.1 },
  { freq: 1318.51, start: 0.18, duration: 0.55, gain: 0.34, overtoneGain: 0.08 },
];

/**
 * Plays the Crystal Chime notification tone using the Web Audio API.
 */
export async function playNotificationTone(force = false): Promise<void> {
  if (!force && !isNotificationSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }

  const now = ctx.currentTime;

  for (const n of CRYSTAL_CHIME_NOTES) {
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(n.freq, now + n.start);

    gainNode.gain.setValueAtTime(0.0001, now + n.start);
    gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.012);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration);

    osc.connect(gainNode);
    gainNode.connect(ctx.destination);
    osc.start(now + n.start);
    osc.stop(now + n.start + n.duration + 0.02);

    const over = ctx.createOscillator();
    const overGain = ctx.createGain();
    over.type = "sine";
    over.frequency.setValueAtTime(n.freq * 2, now + n.start);

    overGain.gain.setValueAtTime(0.0001, now + n.start);
    overGain.gain.exponentialRampToValueAtTime(n.overtoneGain, now + n.start + 0.01);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.duration * 0.7);

    over.connect(overGain);
    overGain.connect(ctx.destination);
    over.start(now + n.start);
    over.stop(now + n.start + n.duration + 0.02);
  }
}
