import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createServerAuthConfig, createServiceClient } from '../supabase/server.js';
import { SUPABASE_AUTH_COOKIE_OPTIONS } from '../supabase/auth-config.js';
export async function dealerContext() {
 const jar = await cookies();
 const { url, anonKey } = createServerAuthConfig();
 if (!url || !anonKey) throw new Error('Authentication unavailable');
 const auth = createServerClient(url, anonKey, { cookieOptions: SUPABASE_AUTH_COOKIE_OPTIONS, cookies: { getAll: () => jar.getAll(), setAll: () => {} } });
 const { data: { user }, error } = await auth.auth.getUser();
 if (error || !user) throw new Error('UNAUTHORIZED');
 const db = createServiceClient();
 const { data: dealer, error: lookupError } = await db.from('dropship_dealers').select('*').eq('auth_user_id', user.id).eq('active', true).maybeSingle();
 if (lookupError) throw new Error('Dealer lookup unavailable');
 if (!dealer) throw new Error('FORBIDDEN');
 return { db, dealer, user };
}
