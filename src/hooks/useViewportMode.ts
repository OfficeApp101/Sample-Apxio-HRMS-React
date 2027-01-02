import { useEffect, useState } from 'react';

export type DeviceTier = 'mobile' | 'tablet' | 'laptop' | 'desktop' | 'ultrawide';
export type ViewportPreference = 'auto' | 'desktop' | 'compact';

const VIEWPORT_PREF_KEY = 'apxio_viewport_pref_v1';

export const resolveDeviceTier = (widthPx: number): DeviceTier => {
  if (widthPx < 768) return 'mobile';
  if (widthPx < 1024) return 'tablet';
  if (widthPx < 1440) return 'laptop';
  if (widthPx < 1920) return 'desktop';
  return 'ultrawide';
};

export const readViewportPreference = (): ViewportPreference => {
  try {
    const raw = window.localStorage.getItem(VIEWPORT_PREF_KEY);
    if (raw === 'desktop' || raw === 'compact' || raw === 'auto') return raw;
  } catch {
    // ignore storage errors
  }
  return 'auto';
};

export const saveViewportPreference = (pref: ViewportPreference): void => {
  try {
    window.localStorage.setItem(VIEWPORT_PREF_KEY, pref);
  } catch {
    // ignore storage errors
  }
};

export interface ViewportProfile {
  width: number;
  deviceTier: DeviceTier;
  preference: ViewportPreference;
  effectiveLayout: 'desktop' | 'compact';
  setPreference: (next: ViewportPreference) => void;
  cyclePreference: () => void;
}

/**
 * Tracks live screen resolution and resolves optimal fluid container & density
 * rules across Mobile (<768px), Tablet (768–1023px), Laptop (1024–1439px),
 * Desktop (1440–1919px), and Ultrawide (>=1920px) monitors.
 */
export const useViewportMode = (): ViewportProfile => {
  const [width, setWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const [preference, setPreferenceState] = useState<ViewportPreference>(() =>
    typeof window !== 'undefined' ? readViewportPreference() : 'auto'
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let rafId = 0;
    const onResize = (): void => {
      window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        setWidth(window.innerWidth);
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  const deviceTier = resolveDeviceTier(width);
  const effectiveLayout: 'desktop' | 'compact' =
    preference === 'desktop'
      ? 'desktop'
      : preference === 'compact'
      ? 'compact'
      : deviceTier === 'mobile' || deviceTier === 'tablet'
      ? 'compact'
      : 'desktop';

  const setPreference = (next: ViewportPreference): void => {
    setPreferenceState(next);
    saveViewportPreference(next);
  };

  const cyclePreference = (): void => {
    const order: ViewportPreference[] = ['auto', 'desktop', 'compact'];
    const next = order[(order.indexOf(preference) + 1) % order.length];
    setPreference(next);
  };

  return {
    width,
    deviceTier,
    preference,
    effectiveLayout,
    setPreference,
    cyclePreference,
  };
};
