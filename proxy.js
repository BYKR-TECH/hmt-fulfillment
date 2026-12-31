import { NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { isAuthRequired, isAutomationAuthBypassAllowed, isLocalAuthBypassAllowed, isPublicRoute, isSupabaseGatewayRoute, isTicketIntakeAuthBypassAllowed, isWooIngestAuthBypassAllowed } from './lib/auth-guard.js';
import { hasPermission, permissionForPath } from './lib/access-control.js';
import { createServiceClient, createServerAuthConfig } from './lib/supabase/server.js';
import { SUPABASE_AUTH_COOKIE_OPTIONS } from './lib/supabase/auth-config.js';

export async function proxy(request) {
  if ((request.headers.get('host') || request.nextUrl.hostname).split(':')[0] === 'dropship.holdmythrottle.com' && request.nextUrl.pathname === '/') {
    const destination = request.nextUrl.clone(); destination.pathname = '/dealer'; return NextResponse.redirect(destination);
  }
  if (request.nextUrl.pathname === '/api/health') return NextResponse.next();
  if (isSupabaseGatewayRoute(request)) return NextResponse.next();
  const authRequired = isAuthRequired();
  const { url, anonKey } = createServerAuthConfig();

  if (!authRequired || isPublicRoute(request) || isLocalAuthBypassAllowed(request) || isAutomationAuthBypassAllowed(request) || isWooIngestAuthBypassAllowed(request) || isTicketIntakeAuthBypassAllowed(request) || request.nextUrl.pathname.startsWith('/login') || request.nextUrl.pathname.startsWith('/forgot-password') || request.nextUrl.pathname.startsWith('/reset-password')) return NextResponse.next();

  if (!url || !anonKey) {
    if (request.nextUrl.pathname.startsWith('/login')) return NextResponse.next();
    return new NextResponse('Authentication is not configured.', { status: 503 });
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, anonKey, {
    cookieOptions: SUPABASE_AUTH_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      }
    }
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user && request.nextUrl.pathname.startsWith('/api/dealer/')) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  if (!user && !request.nextUrl.pathname.startsWith('/login')) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    redirectUrl.searchParams.set('next', request.nextUrl.pathname);
    return NextResponse.redirect(redirectUrl);
  }

  if (request.nextUrl.pathname === '/dealer' || request.nextUrl.pathname.startsWith('/dealer/') || request.nextUrl.pathname.startsWith('/api/dealer/')) {
    const db = createServiceClient();
    const { data: dealer, error } = await db.from('dropship_dealers').select('id').eq('auth_user_id', user.id).eq('active', true).maybeSingle();
    if (error || !dealer) return new NextResponse('Dealer access is unavailable.', { status: 403 });
    return response;
  }

  const { data: profile } = await supabase.from('users').select('id,email,role,active,custom_permissions').eq('auth_user_id', user.id).maybeSingle();
  const needed = permissionForPath(request.nextUrl.pathname, request.method);
  if (!profile || !(needed === 'admin' ? profile.active && profile.role === 'admin' : hasPermission(profile, needed))) {
    return new NextResponse('You do not have permission to access this area.', { status: 403 });
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/webhooks).*)']
};
