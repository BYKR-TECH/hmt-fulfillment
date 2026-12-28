import { createBrowserAuthClient } from '@/lib/supabase/browser';

export async function signOut() {
  const supabase = createBrowserAuthClient();
  if (supabase) await supabase.auth.signOut();
  window.location.href = '/login';
}
