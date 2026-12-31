import { useState, useEffect } from 'react';
import { supabase } from '@/supabase/client';
import type { Quarter } from '@/types/database.types';

let cached: Quarter | null | undefined = undefined; // undefined = not yet fetched
const listeners = new Set<(q: Quarter | null) => void>();

// Module-level singleton so all components share one fetch regardless of mount order.
async function fetchActiveQuarter() {
  const { data } = await supabase
    .from('quarters')
    .select('*')
    .eq('is_active', true)
    .maybeSingle();

  cached = (data as Quarter | null) ?? null;
  listeners.forEach(fn => fn(cached!));
}

export function useActiveQuarter(): Quarter | null {
  const [quarter, setQuarter] = useState<Quarter | null>(
    cached !== undefined ? cached : null
  );

  useEffect(() => {
    listeners.add(setQuarter);

    if (cached === undefined) {
      fetchActiveQuarter();
    } else {
      setQuarter(cached);
    }

    return () => { listeners.delete(setQuarter); };
  }, []);

  return quarter;
}

/** Call this after an admin changes the active quarter to invalidate the cache. */
export function invalidateActiveQuarter() {
  cached = undefined;
  fetchActiveQuarter();
}
