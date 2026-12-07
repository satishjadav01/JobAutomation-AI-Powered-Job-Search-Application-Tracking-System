"use client";

const SOUND_ENABLED_KEY = "jobpilot_notification_sound";
const TONE_PRESET_KEY = "jobpilot_notification_tone";

export type NotificationTonePreset = "chime" | "ring" | "bell" | "pop";

export const NOTIFICATION_TONES: Array<{
  id: NotificationTonePreset;
  label: string;
}> = [
  { id: "chime", label: "Crystal Chime" },
  { id: "pop", label: "Soft Pop" },
  { id: "ring", label: "Double Ring" },
  { id: "bell", label: "Warm Bell" },
];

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

export function getNotificationTonePreset(): NotificationTonePreset {
  if (typeof window === "undefined") return "chime";
  try {
    const val = window.localStorage.getItem(TONE_PRESET_KEY);
    if (val === "chime" || val === "ring" || val === "bell" || val === "pop") {
      return val;
    }
    return "chime";
  } catch {
    return "chime";
  }
}

export function setNotificationTonePreset(preset: NotificationTonePreset): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TONE_PRESET_KEY, preset);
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

interface HarmonicNote {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  overtoneGain?: number;
}

function getNotesForPreset(preset: NotificationTonePreset): HarmonicNote[] {
  switch (preset) {
    case "chime":
      // Modern studio crystal chime (E5 -> B5 -> E6)
      return [
        { freq: 659.25, start: 0, duration: 0.35, gain: 0.3, overtoneGain: 0.1 },
        { freq: 987.77, start: 0.09, duration: 0.38, gain: 0.32, overtoneGain: 0.1 },
        { freq: 1318.51, start: 0.18, duration: 0.55, gain: 0.34, overtoneGain: 0.08 },
      ];
    case "pop":
      // Crisp 2-note Slack/iOS style pop (G5 -> C6)
      return [
        { freq: 783.99, start: 0, duration: 0.18, gain: 0.34, overtoneGain: 0.08 },
        { freq: 1046.5, start: 0.09, duration: 0.28, gain: 0.38, overtoneGain: 0.1 },
      ];
    case "ring":
      // Clear double-ring chime
      return [
        { freq: 1046.5, start: 0, duration: 0.16, gain: 0.32, overtoneGain: 0.1 },
        { freq: 1318.51, start: 0.1, duration: 0.2, gain: 0.34, overtoneGain: 0.1 },
        { freq: 1046.5, start: 0.34, duration: 0.16, gain: 0.32, overtoneGain: 0.1 },
        { freq: 1567.98, start: 0.44, duration: 0.36, gain: 0.36, overtoneGain: 0.1 },
      ];
    case "bell":
      // Warm resonant desk bell (A5 + harmonic)
      return [
        { freq: 880, start: 0, duration: 0.65, gain: 0.36, overtoneGain: 0.14 },
      ];
  }
}

/**
 * Plays the selected harmonic notification tone using Web Audio API.
 */
export async function playNotificationTone(
  force = false,
  presetOverride?: NotificationTonePreset
): Promise<void> {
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

  const preset = presetOverride ?? getNotificationTonePreset();
  const notes = getNotesForPreset(preset);
  const now = ctx.currentTime;

  for (const n of notes) {
    // Fundamental sine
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

    // Soft octave overtone for warmth
    if (n.overtoneGain) {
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
}
