// ============================================================================
// Apxio HRMS — Per-Client / Per-Site Holiday Calendar Store (Local Storage)
// Format: { [clientId]: ClientHoliday[] }
// Key: `apxio_client_holidays_v1`
// ============================================================================

import { useEffect, useState } from 'react';
import { AUX_UPDATED_EVENT, notifyAuxStoreChanged } from './auxiliaryStore';
import { storageRepo } from './storageRepository';

export type HolidayType = 'Mandatory' | 'Optional';

export interface ClientHoliday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  site: string; // e.g. "All Sites" or workLocation.label
  type: HolidayType;
}

export const HOLIDAY_STORAGE_KEY = 'apxio_client_holidays_v1';

export const loadAllClientHolidays = (): Record<string, ClientHoliday[]> => {
  try {
    const raw = storageRepo.getItem(HOLIDAY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ClientHoliday[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

export const persistAllClientHolidays = (
  map: Record<string, ClientHoliday[]>
): void => {
  try {
    storageRepo.setItem(HOLIDAY_STORAGE_KEY, JSON.stringify(map));
    notifyAuxStoreChanged(HOLIDAY_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues
  }
};

export const parseHolidayCsv = (csvText: string): ClientHoliday[] => {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];
  const dataLines = lines[0].toLowerCase().startsWith('date')
    ? lines.slice(1)
    : lines;

  const seen = new Set<string>();
  const out: ClientHoliday[] = [];

  dataLines.forEach((line, idx) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const [date = '', name = '', site = 'All Sites', typeRaw = 'Mandatory'] = cols;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name) return;

    const cleanSite = site || 'All Sites';
    const dedupeKey = `${date}::${cleanSite.toLowerCase()}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    const type: HolidayType =
      typeRaw.toLowerCase() === 'optional' ? 'Optional' : 'Mandatory';

    out.push({
      id: `hol-${date}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      date,
      name,
      site: cleanSite,
      type,
    });
  });

  return out.sort((a, b) => a.date.localeCompare(b.date));
};

export const buildHolidayCsv = (holidays: ClientHoliday[]): string => {
  const header = 'Date,HolidayName,Site,Type';
  const rows = holidays
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(
      (h) =>
        `${h.date},"${h.name.replace(/"/g, '""')}","${h.site.replace(/"/g, '""')}",${h.type}`
    );
  return [header, ...rows].join('\n');
};

export const useClientHolidays = (clientId?: string) => {
  const [allHolidays, setAllHolidays] = useState<Record<string, ClientHoliday[]>>(
    loadAllClientHolidays
  );

  useEffect(() => {
    const sync = (): void => setAllHolidays(loadAllClientHolidays());
    window.addEventListener(AUX_UPDATED_EVENT, sync);
    return () => window.removeEventListener(AUX_UPDATED_EVENT, sync);
  }, []);

  const holidaysForClient = (cid: string): ClientHoliday[] =>
    (allHolidays[cid] ?? []).slice().sort((a, b) => a.date.localeCompare(b.date));

  const saveHolidaysForClient = (
    cid: string,
    incoming: ClientHoliday[],
    mode: 'replace' | 'merge' = 'merge'
  ): ClientHoliday[] => {
    const current = allHolidays[cid] ?? [];
    let merged: ClientHoliday[];

    if (mode === 'replace') {
      merged = incoming.slice().sort((a, b) => a.date.localeCompare(b.date));
    } else {
      const byKey = new Map<string, ClientHoliday>();
      current.forEach((h) => byKey.set(`${h.date}::${h.site.toLowerCase()}`, h));
      incoming.forEach((h) => byKey.set(`${h.date}::${h.site.toLowerCase()}`, h));
      merged = Array.from(byKey.values()).sort((a, b) => a.date.localeCompare(b.date));
    }

    const next = { ...allHolidays, [cid]: merged };
    setAllHolidays(next);
    persistAllClientHolidays(next);
    return merged;
  };

  const deleteHoliday = (cid: string, holidayId: string): void => {
    const nextList = (allHolidays[cid] ?? []).filter((h) => h.id !== holidayId);
    const next = { ...allHolidays, [cid]: nextList };
    setAllHolidays(next);
    persistAllClientHolidays(next);
  };

  return {
    allHolidays,
    holidays: clientId ? holidaysForClient(clientId) : [],
    holidaysForClient,
    saveHolidaysForClient,
    deleteHoliday,
  };
};
