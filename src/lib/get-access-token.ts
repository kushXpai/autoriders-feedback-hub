import { supabase } from '@/supabase/client';

/** Returns the current session's access token, or null if not signed in. */
export async function getAccessToken(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}
