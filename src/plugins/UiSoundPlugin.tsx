import { storageRepo } from '../services/storageRepository';
// ============================================================================
// Apxio HRMS — Headless UI Sound Plug-in v5.1 (Catchy V5 + Zero-Overlap Sidebar)
// Keeps all v5 button/chime/destructive/toggle sounds intact, and solves fast
// sidebar hover+click mixing via:
//   1) 42ms hover-intent delay (fast hover->click never triggers hover at all)
//   2) Active voice choke (pointerdown fades any ringing hover node in 4ms)
//   3) Clean matched sidebar soft-air hover + crisp instant pointerdown click
// ============================================================================

import React, { useEffect, useState } from 'react';

export type SoundLevel = 'off' | 'med' | 'loud';

const SOUND_LEVEL_KEY = 'apxio_ui_sound_level_v2';
const SOUND_EVENT = 'apxio:sound-level';

const LEVEL_MULTIPLIER: Record<SoundLevel, number> = {
  off: 0,
  med: 0.62,
  loud: 1.0,
};

export const getUiSoundLevel = (): SoundLevel => {
  try {
    const raw = storageRepo.getItem(SOUND_LEVEL_KEY) as SoundLevel | null;
    if (raw === 'off' || raw === 'med' || raw === 'loud') return raw;
  } catch {
    // ignore
  }
  return 'med';
};

export const setUiSoundLevel = (level: SoundLevel): void => {
  try {
    storageRepo.setItem(SOUND_LEVEL_KEY, level);
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent<SoundLevel>(SOUND_EVENT, { detail: level }));
};

let sharedCtx: AudioContext | null = null;
let sharedNoiseBuf: AudioBuffer | null = null;
let activeHoverVoice: { osc: OscillatorNode; gain: GainNode } | null = null;

const getAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedCtx) sharedCtx = new Ctx();
  if (sharedCtx.state === 'suspended') sharedCtx.resume().catch(() => {});
  return sharedCtx;
};

const getClickNoiseBuffer = (ctx: AudioContext): AudioBuffer => {
  if (sharedNoiseBuf && sharedNoiseBuf.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuf;
  }
  const len = Math.max(1, Math.floor(ctx.sampleRate * 0.014));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
  }
  sharedNoiseBuf = buf;
  return buf;
};

/** Immediately silences any currently ringing sidebar hover voice in 4ms */
const chokeSidebarHover = (): void => {
  if (!activeHoverVoice || !sharedCtx) return;
  try {
    const now = sharedCtx.currentTime;
    activeHoverVoice.gain.gain.cancelScheduledValues(now);
    activeHoverVoice.gain.gain.setValueAtTime(
      Math.max(0.0001, activeHoverVoice.gain.gain.value),
      now
    );
    activeHoverVoice.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.004);
    activeHoverVoice.osc.stop(now + 0.006);
  } catch {
    // ignore already stopped oscillator
  }
  activeHoverVoice = null;
};

const playFilteredTone = (opts: {
  type: OscillatorType;
  startFreq: number;
  endFreq: number;
  gainPeak: number;
  durationSec: number;
  delaySec?: number;
  cutoffHz?: number;
}): void => {
  const ctx = getAudioContext();
  if (!ctx || opts.gainPeak <= 0) return;

  const now = ctx.currentTime + (opts.delaySec ?? 0);
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.startFreq, now);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(40, opts.endFreq),
    now + opts.durationSec * 0.85
  );

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(opts.cutoffHz ?? 3400, now);
  filter.Q.setValueAtTime(0.8, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(opts.gainPeak, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + opts.durationSec + 0.015);
};

const playMicroTransient = (gainPeak: number, cutoffHz = 2800): void => {
  const ctx = getAudioContext();
  if (!ctx || gainPeak <= 0) return;

  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = getClickNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(cutoffHz, now);
  filter.Q.setValueAtTime(1.4, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(gainPeak, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  src.start(now);
};

/** 1. Sidebar Hover: Feather-light, short chokeable soft tick (never muddies clicks) */
const playSidebarHover = (mult: number): void => {
  chokeSidebarHover();
  const ctx = getAudioContext();
  if (!ctx || mult <= 0) return;

  const now = ctx.currentTime;
  const durationSec = 0.026;
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(620, now);
  osc.frequency.exponentialRampToValueAtTime(740, now + durationSec * 0.85);

  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(2100, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.022 * mult, now + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);

  activeHoverVoice = { osc, gain };
  osc.onended = () => {
    if (activeHoverVoice?.osc === osc) activeHoverVoice = null;
  };
  osc.start(now);
  osc.stop(now + durationSec + 0.008);
};

/** 2. Sidebar Click: Crisp, clean warm pop on pointerdown (chokes hover first) */
const playSidebarClick = (mult: number): void => {
  chokeSidebarHover();
  playMicroTransient(0.024 * mult, 2500);
  playFilteredTone({
    type: 'sine',
    startFreq: 480,
    endFreq: 640,
    gainPeak: 0.062 * mult,
    durationSec: 0.052,
    cutoffHz: 2400,
  });
  playFilteredTone({
    type: 'sine',
    startFreq: 960,
    endFreq: 960,
    gainPeak: 0.022 * mult,
    durationSec: 0.042,
    delaySec: 0.014,
    cutoffHz: 3200,
  });
};

/** 3. Rewarding v5 harmonic chime for Save / Approve / Export / Submit buttons */
const playSuccessChime = (mult: number): void => {
  playMicroTransient(0.022 * mult, 3000);
  playFilteredTone({
    type: 'sine',
    startFreq: 587.33, // D5
    endFreq: 587.33,
    gainPeak: 0.065 * mult,
    durationSec: 0.08,
    cutoffHz: 3400,
  });
  playFilteredTone({
    type: 'triangle',
    startFreq: 880, // A5
    endFreq: 880,
    gainPeak: 0.06 * mult,
    durationSec: 0.11,
    delaySec: 0.045,
    cutoffHz: 3800,
  });
  playFilteredTone({
    type: 'sine',
    startFreq: 1174.66, // D6 sparkle
    endFreq: 1174.66,
    gainPeak: 0.032 * mult,
    durationSec: 0.13,
    delaySec: 0.085,
    cutoffHz: 4600,
  });
};

/** 4. v5 muted downward marimba tap for Delete / Reject / Revoke */
const playDestructiveTap = (mult: number): void => {
  playMicroTransient(0.02 * mult, 1600);
  playFilteredTone({
    type: 'triangle',
    startFreq: 392, // G4
    endFreq: 293.66, // D4
    gainPeak: 0.068 * mult,
    durationSec: 0.075,
    cutoffHz: 1800,
  });
};

/** 5. v5 crisp tactile switch click for standard buttons & tabs */
const playTactileClick = (mult: number): void => {
  playMicroTransient(0.03 * mult, 2700);
  playFilteredTone({
    type: 'triangle',
    startFreq: 620,
    endFreq: 440,
    gainPeak: 0.052 * mult,
    durationSec: 0.038,
    cutoffHz: 2400,
  });
};

/** 6. v5 rising/falling snap for checkboxes & switches */
const playToggleSnap = (mult: number, checked: boolean): void => {
  playMicroTransient(0.02 * mult, checked ? 3200 : 1900);
  playFilteredTone({
    type: 'sine',
    startFreq: checked ? 523.25 : 659.25,
    endFreq: checked ? 783.99 : 440,
    gainPeak: 0.05 * mult,
    durationSec: 0.048,
    cutoffHz: 3200,
  });
};

const classifyButtonSound = (
  btn: HTMLButtonElement
): 'success' | 'destructive' | 'click' => {
  const explicit = btn.getAttribute('data-sound');
  if (explicit === 'success') return 'success';
  if (explicit === 'destructive') return 'destructive';

  // Uniform crisp tactile click across all buttons (green, indigo, cyan, slate, etc.)
  return 'click';
};

export const UiSoundPlugin: React.FC = () => {
  const [level, setLevel] = useState<SoundLevel>(getUiSoundLevel);

  useEffect(() => {
    const onSync = (e: Event): void => {
      const custom = e as CustomEvent<SoundLevel>;
      if (custom.detail) setLevel(custom.detail);
    };
    window.addEventListener(SOUND_EVENT, onSync);
    return () => window.removeEventListener(SOUND_EVENT, onSync);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.altKey && (e.code === 'KeyM' || e.key.toLowerCase() === 'm')) {
        e.preventDefault();
        const next: SoundLevel = getUiSoundLevel() === 'off' ? 'med' : 'off';
        setUiSoundLevel(next);
        if (next !== 'off') {
          playSuccessChime(LEVEL_MULTIPLIER[next]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const mult = LEVEL_MULTIPLIER[level];
    if (mult <= 0) return;

    let lastHoverTarget: Element | null = null;
    let lastHoverMs = 0;
    let hoverTimer: number | null = null;
    let lastSideClickMs = 0;

    const clearHoverTimer = (): void => {
      if (hoverTimer !== null) {
        window.clearTimeout(hoverTimer);
        hoverTimer = null;
      }
    };

    const onPointerOver = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return;
      const target = (e.target as Element | null)?.closest(
        'aside nav button:not([aria-expanded]):not([data-sound="none"]), [data-sound="hover"]'
      );
      if (!target || target === lastHoverTarget) return;
      if (target instanceof HTMLButtonElement && target.disabled) return;
      lastHoverTarget = target;

      // Suppress hover immediately after a sidebar click so moving away doesn't double-sound
      if (performance.now() - lastSideClickMs < 140) return;

      clearHoverTimer();
      hoverTimer = window.setTimeout(() => {
        hoverTimer = null;
        const nowMs = performance.now();
        if (nowMs - lastHoverMs < 75 || nowMs - lastSideClickMs < 140) return;
        lastHoverMs = nowMs;
        playSidebarHover(mult);
      }, 42);
    };

    const onPointerOut = (e: PointerEvent): void => {
      const target = (e.target as Element | null)?.closest(
        'aside nav button:not([aria-expanded]):not([data-sound="none"]), [data-sound="hover"]'
      );
      if (target && target === lastHoverTarget) {
        const rel = e.relatedTarget as Element | null;
        if (!rel || !target.contains(rel)) {
          clearHoverTimer();
          lastHoverTarget = null;
        }
      }
    };

    const onPointerDown = (e: PointerEvent): void => {
      const el = e.target as Element | null;
      if (!el) return;
      const sideBtn = el.closest('aside nav button:not([aria-expanded]):not([data-sound="none"])') as HTMLButtonElement | null;
      if (sideBtn && !sideBtn.disabled) {
        clearHoverTimer();
        lastSideClickMs = performance.now();
        playSidebarClick(mult);
      }
    };

    const onClick = (e: MouseEvent): void => {
      const el = e.target as Element | null;
      if (!el) return;

      // Sidebar click already fired cleanly on pointerdown (zero overlap, zero latency)
      const sideBtn = el.closest('aside nav button:not([aria-expanded]):not([data-sound="none"])') as HTMLButtonElement | null;
      if (sideBtn) {
        // Fallback only for keyboard Enter/Space activation (e.detail === 0)
        if (!sideBtn.disabled && e.detail === 0) {
          clearHoverTimer();
          lastSideClickMs = performance.now();
          playSidebarClick(mult);
        }
        return;
      }

      const btn = el.closest('button') as HTMLButtonElement | null;
      if (btn && !btn.disabled) {
        const kind = classifyButtonSound(btn);
        if (kind === 'success') playSuccessChime(mult);
        else if (kind === 'destructive') playDestructiveTap(mult);
        else playTactileClick(mult);
      }
    };

    const onChange = (e: Event): void => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.type === 'checkbox') {
        playToggleSnap(mult, target.checked);
      }
    };

    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('click', onClick, { passive: true });
    document.addEventListener('change', onChange, { passive: true });
    return () => {
      clearHoverTimer();
      chokeSidebarHover();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('click', onClick);
      document.removeEventListener('change', onChange);
    };
  }, [level]);

  return null;
};