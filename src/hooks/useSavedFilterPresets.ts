import { useState } from 'react';

export interface SavedFilterPreset<T extends Record<string, string>> {
  id: string;
  name: string;
  filters: T;
  createdAtIso: string;
}

const storageKeyFor = (moduleKey: string): string => `apxio_filter_presets_${moduleKey}_v1`;

export const readSavedFilterPresets = <T extends Record<string, string>>(
  moduleKey: string
): SavedFilterPreset<T>[] => {
  try {
    const raw = window.localStorage.getItem(storageKeyFor(moduleKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedFilterPreset<T>[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeSavedFilterPresets = <T extends Record<string, string>>(
  moduleKey: string,
  presets: SavedFilterPreset<T>[]
): void => {
  try {
    window.localStorage.setItem(storageKeyFor(moduleKey), JSON.stringify(presets.slice(0, 12)));
  } catch {
    // ignore storage quota errors
  }
};

export const useSavedFilterPresets = <T extends Record<string, string>>(moduleKey: string) => {
  const [presets, setPresets] = useState<SavedFilterPreset<T>[]>(() =>
    typeof window !== 'undefined' ? readSavedFilterPresets<T>(moduleKey) : []
  );

  const savePreset = (name: string, filters: T): SavedFilterPreset<T> | null => {
    const clean = name.trim();
    if (!clean) return null;
    const item: SavedFilterPreset<T> = {
      id: `fp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: clean,
      filters: { ...filters },
      createdAtIso: new Date().toISOString(),
    };
    const deduped = presets.filter((p) => p.name.toLowerCase() !== clean.toLowerCase());
    const next = [item, ...deduped].slice(0, 12);
    setPresets(next);
    writeSavedFilterPresets(moduleKey, next);
    return item;
  };

  const deletePreset = (id: string): void => {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    writeSavedFilterPresets(moduleKey, next);
  };

  return { presets, savePreset, deletePreset };
};
