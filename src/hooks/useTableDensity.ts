import { useState } from 'react';

export type TableDensity = 'compact' | 'comfortable';

const TABLE_DENSITY_KEY = 'apxio_table_density_v1';

export const readTableDensity = (): TableDensity => {
  try {
    const raw = window.localStorage.getItem(TABLE_DENSITY_KEY);
    if (raw === 'compact' || raw === 'comfortable') return raw;
  } catch {
    // ignore storage errors
  }
  return 'comfortable';
};

export const saveTableDensity = (density: TableDensity): void => {
  try {
    window.localStorage.setItem(TABLE_DENSITY_KEY, density);
  } catch {
    // ignore storage errors
  }
};

export const useTableDensity = (): {
  density: TableDensity;
  setDensity: (next: TableDensity) => void;
  toggleDensity: () => void;
} => {
  const [density, setDensityState] = useState<TableDensity>(() =>
    typeof window !== 'undefined' ? readTableDensity() : 'comfortable'
  );

  const setDensity = (next: TableDensity): void => {
    setDensityState(next);
    saveTableDensity(next);
  };

  const toggleDensity = (): void => {
    setDensity(density === 'compact' ? 'comfortable' : 'compact');
  };

  return { density, setDensity, toggleDensity };
};
