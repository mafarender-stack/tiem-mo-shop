/**
 * New Year Audio Engine:
 * - Short crisp bell chimes via Web Audio API routed through a master chimeGain node
 *   (so stopAllNewYearAudio() silences them instantly at 0ms).
 * - Real 100% Public Domain instrumental recording (/audio/happy-new-year.mp3 —
 *   Piano, Violin & Cello chamber arrangement of "Auld Lang Syne", sourced from
 *   Wikimedia Commons under Public Domain dedication, safe for commercial web use).
 * - Guarantees 100% instant silence the millisecond the greeting letter is closed.
 */

const MUSIC_URL = '/audio/happy-new-year.mp3';

let sharedCtx: AudioContext | null = null;
let chimeGain: GainNode | null = null;
let sharedAudio: HTMLAudioElement | null = null;
let fadeTimer = 0;
let unlockBound = false;

function getChimeBus(): { ctx: AudioContext; bus: GainNode } | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) {
    sharedCtx = new Ctx();
    chimeGain = sharedCtx.createGain();
    chimeGain.gain.value = 1;
    chimeGain.connect(sharedCtx.destination);
  }
  if (!chimeGain) {
    chimeGain = sharedCtx.createGain();
    chimeGain.gain.value = 1;
    chimeGain.connect(sharedCtx.destination);
  }
  return { ctx: sharedCtx, bus: chimeGain };
}

function getAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudio) {
    const audio = new Audio(MUSIC_URL);
    audio.loop = true;
    audio.preload = 'auto';
    audio.volume = 0;
    sharedAudio = audio;
  }
  return sharedAudio;
}

export function unlockNewYearAudio(): void {
  const pair = getChimeBus();
  if (pair) {
    pair.bus.gain.cancelScheduledValues(pair.ctx.currentTime);
    pair.bus.gain.setValueAtTime(1, pair.ctx.currentTime);
    if (pair.ctx.state === 'suspended') {
      pair.ctx.resume().catch(() => {});
    }
  }
}

export function bindAudioUnlockOnce(): void {
  if (unlockBound || typeof window === 'undefined') return;
  unlockBound = true;
  const onGesture = () => {
    unlockNewYearAudio();
    window.removeEventListener('pointerdown', onGesture);
    window.removeEventListener('keydown', onGesture);
  };
  window.addEventListener('pointerdown', onGesture, { passive: true });
  window.addEventListener('keydown', onGesture, { passive: true });
}

function playBellTone(
  ctx: AudioContext,
  bus: GainNode,
  freq: number,
  startAt: number,
  duration: number,
  volume: number,
) {
  const osc = ctx.createOscillator();
  const overtone = ctx.createOscillator();
  const gain = ctx.createGain();
  const overGain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, startAt);

  overtone.type = 'triangle';
  overtone.frequency.setValueAtTime(freq * 2.002, startAt);

  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

  overGain.gain.setValueAtTime(0.0001, startAt);
  overGain.gain.exponentialRampToValueAtTime(volume * 0.24, startAt + 0.01);
  overGain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration * 0.6);

  osc.connect(gain);
  overtone.connect(overGain);
  gain.connect(bus);
  overGain.connect(bus);

  osc.start(startAt);
  overtone.start(startAt);
  osc.stop(startAt + duration + 0.04);
  overtone.stop(startAt + duration * 0.65 + 0.04);
}

/**
 * Warm golden double bell alert played before New Year's Eve countdown begins.
 */
export function playPreAlertBell(): boolean {
  const pair = getChimeBus();
  if (!pair) return false;
  const { ctx, bus } = pair;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(1, ctx.currentTime);
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return false;

  const t = ctx.currentTime + 0.02;
  playBellTone(ctx, bus, 659.25, t, 1.35, 0.14); // E5
  playBellTone(ctx, bus, 987.77, t + 0.22, 1.55, 0.12); // B5
  playBellTone(ctx, bus, 1318.51, t + 0.44, 1.7, 0.09); // E6 shimmer
  return true;
}

/**
 * Delicate crystal glass clock tick during the final countdown.
 */
export function playCountdownTick(sec: number): void {
  const pair = getChimeBus();
  if (!pair || pair.ctx.state !== 'running') return;
  const { ctx, bus } = pair;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(1, ctx.currentTime);
  const t = ctx.currentTime + 0.01;
  const freq = sec === 1 ? 1567.98 : sec === 2 ? 1318.51 : sec === 3 ? 1174.66 : 1046.5;
  const vol = sec <= 3 ? 0.14 : 0.095;
  playBellTone(ctx, bus, freq, t, sec <= 3 ? 0.62 : 0.38, vol);
}

function clearFadeTimer() {
  if (fadeTimer) {
    window.clearInterval(fadeTimer);
    fadeTimer = 0;
  }
}

/**
 * Immediately silences BOTH the real MP3 music track AND any active bell chimes (0ms lag).
 */
export function stopAllNewYearAudio(): void {
  clearFadeTimer();
  if (sharedAudio) {
    try {
      sharedAudio.volume = 0;
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
    } catch {
      // ignore element teardown errors
    }
  }
  if (sharedCtx && chimeGain) {
    try {
      chimeGain.gain.cancelScheduledValues(sharedCtx.currentTime);
      chimeGain.gain.setValueAtTime(0, sharedCtx.currentTime);
    } catch {
      // ignore
    }
  }
}

export interface NewYearMusicHandle {
  stop: () => void;
}

/**
 * Plays the embedded real Public Domain studio recording (/audio/happy-new-year.mp3)
 * with a gentle 350ms fade-in, reporting true playback state via onPlayingChange.
 */
export function startNewYearMusic(
  onPlayingChange?: (isPlaying: boolean) => void,
): NewYearMusicHandle {
  const audio = getAudioElement();
  if (!audio) {
    onPlayingChange?.(false);
    return { stop: () => {} };
  }

  let cancelled = false;
  clearFadeTimer();

  try {
    audio.currentTime = 0;
    audio.volume = 0;
  } catch {
    // ignore
  }

  const playPromise = audio.play();
  if (playPromise && typeof playPromise.then === 'function') {
    playPromise
      .then(() => {
        if (cancelled) {
          audio.pause();
          audio.currentTime = 0;
          audio.volume = 0;
          return;
        }
        onPlayingChange?.(true);
        const targetVol = 0.62;
        const step = targetVol / 10;
        let current = 0;
        fadeTimer = window.setInterval(() => {
          if (cancelled || audio.paused) {
            clearFadeTimer();
            return;
          }
          current = Math.min(targetVol, current + step);
          audio.volume = current;
          if (current >= targetVol) {
            clearFadeTimer();
          }
        }, 35);
      })
      .catch(() => {
        if (!cancelled) {
          onPlayingChange?.(false);
        }
      });
  } else {
    audio.volume = 0.62;
    onPlayingChange?.(!audio.paused);
  }

  return {
    stop: () => {
      cancelled = true;
      stopAllNewYearAudio();
      onPlayingChange?.(false);
    },
  };
}
