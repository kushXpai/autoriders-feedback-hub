// src/lib/quarter.ts
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Quarter } from '@/types/database.types';

/**
 * Calendar quarter for a given date.
 * Q1: Jan-Mar, Q2: Apr-Jun, Q3: Jul-Sep, Q4: Oct-Dec
 */
export function getCalendarQuarter(date: Date = new Date()) {
  const quarter_number = Math.floor(date.getMonth() / 3) + 1;
  return { year: date.getFullYear(), quarter_number };
}

/**
 * Returns the quarters row matching today's calendar quarter.
 *
 * Falls back to the is_active flag only if no row exists yet for the
 * current year/quarter_number (e.g. you haven't created next quarter's
 * row in the DB yet) — so nothing breaks mid-transition.
 */
export async function getCurrentQuarter(supabase: SupabaseClient): Promise<Quarter | null> {
  const { year, quarter_number } = getCalendarQuarter();

  const { data: byDate } = await supabase
    .from('quarters')
    .select('*')
    .eq('year', year)
    .eq('quarter_number', quarter_number)
    .maybeSingle();

  if (byDate) return byDate as Quarter;

  const { data: byFlag } = await supabase
    .from('quarters')
    .select('*')
    .eq('is_active', true)
    .maybeSingle();

  return (byFlag as Quarter | null) ?? null;
}