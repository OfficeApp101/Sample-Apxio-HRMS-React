import { useEffect, useState } from 'react';

/**
 * Delays propagating rapid input changes (e.g. search queries) by `delayMs`
 * so heavy table filters and future backend search APIs don't fire on every keystroke.
 */
export function useDebouncedValue<T>(value: T, delayMs = 180): T {
  const [debounced, setDebounced] = useState<T>(value);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(id);
  }, [value, delayMs]);

  return debounced;
}
