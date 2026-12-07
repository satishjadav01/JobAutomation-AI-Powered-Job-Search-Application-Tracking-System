"use client";

const SOUND_ENABLED_KEY = "jobpilot_notification_sound";
const TONE_PRESET_KEY = "jobpilot_notification_tone";

export type NotificationTonePreset = "ring" | "chime" | "bell" | "alert";

export const NOTIFICATION_TONES: Array<{
  id: NotificationTonePreset;
  label: string;
}> = [
  { id: "ring", label: "Classic Ring" },
  { id: "chime", label: "Modern Chime" },
  { id: "bell", label: "Soft Bell" },
  { id: "alert", label: "Urgent Alert" },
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
  if (typeof window === "undefined") return "ring";
  try {
    const val = window.localStorage.getItem(TONE_PRESET_KEY);
    if (val === "ring" || val === "chime" || val === "bell" || val === "alert") {
      return val;
    }
    return "ring";
  } catch {
    return "ring";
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

interface ToneNote {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
}

function getNotesForPreset(preset: NotificationTonePreset): ToneNote[] {
  switch (preset) {
    case "ring":
      // Clear double-ring notification tone
      return [
        { freq: 1046.5, start: 0, duration: 0.16, gain: 0.32, type: "triangle" },
        { freq: 1318.51, start: 0.1, duration: 0.18, gain: 0.34, type: "triangle" },
        { freq: 1046.5, start: 0.34, duration: 0.16, gain: 0.32, type: "triangle" },
        { freq: 1567.98, start: 0.44, duration: 0.32, gain: 0.35, type: "triangle" },
      ];
    case "chime":
      return [
        { freq: 880, start: 0, duration: 0.22, gain: 0.28, type: "sine" },
        { freq: 1174.66, start: 0.12, duration: 0.26, gain: 0.32, type: "sine" },
        { freq: 1318.51, start: 0.24, duration: 0.42, gain: 0.3, type: "sine" },
      ];
    case "bell":
      return [
        { freq: 987.77, start: 0, duration: 0.45, gain: 0.32, type: "sine" },
        { freq: 1975.53, start: 0.02, duration: 0.35, gain: 0.14, type: "sine" },
      ];
    case "alert":
      return [
        { freq: 920, start: 0, duration: 0.12, gain: 0.34, type: "square" },
        { freq: 1180, start: 0.14, duration: 0.12, gain: 0.34, type: "square" },
        { freq: 1480, start: 0.28, duration: 0.22, gain: 0.32, type: "triangle" },
      ];
  }
}

/**
 * Plays the selected notification ringing tone using the Web Audio API.
 * Awaits AudioContext resume so it plays reliably even on the first click.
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
    const osc = ctx.createOscillator();
    const gainNode = ctx.createGain();
    osc.type = n.type ?? "triangle";
    osc.frequency.setValueAtTime(n.freq, now + n.start);

    gainNode.gain.setValueAtTime(0.0001, now + n.start);
    gainNode.gain.exponentialRampToValueAtTime(n.gain, now + n.start + 0.015);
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
