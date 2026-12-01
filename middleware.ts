import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import type { CookieOptions } from '@supabase/ssr';
import { isInAppFetch } from '@/lib/in-app-fetch';

const PROTECTED   = ['/dashboard', '/discover', '/pipeline', '/settings', '/grant', '/financials', '/calendar', '/reports', '/org', '/foundations', '/welcome', '/prospecting', '/cultivation', '/connections', '/applications'];
const ADMIN_ONLY  = ['/admin'];
const AUTH_ROUTES = ['/login', '/signup'];
const PUBLIC_AUTH = ['/access-denied', '/auth/callback']; // authenticated-OK but not membership-gated

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // ── View-as read-only guard ──────────────────────────────────────────────
  // While an admin is viewing the app as someone else, block any mutating API
  // call so they can't accidentally change the target's data. The impersonate
  // cookie is only ever set for a real admin, so its presence means view-as is
  // active. /api/impersonate itself (start/stop) is always allowed so they can
  // switch targets or exit. Non-API and read requests fall through untouched.
  if (pathname.startsWith('/api/')) {
    const impersonating = !!request.cookies.get('impersonate_user')?.value;
    const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    const isImpersonateRoute = pathname === '/api/impersonate';
    if (impersonating && isMutation && !isImpersonateRoute) {
      return NextResponse.json(
        { error: 'read_only_impersonation', message: 'You are viewing as another user. Exit view-as to make changes.' },
        { status: 403 },
      );
    }
    return NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet: Array<{ name: string; value: string; options?: CookieOptions }>) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data: { session } } = await supabase.auth.getSession();

  const isProtected   = PROTECTED.some(p => pathname.startsWith(p));
  const isAdminRoute  = ADMIN_ONLY.some(p => pathname.startsWith(p));
  const isAuthRoute   = AUTH_ROUTES.some(p => pathname.startsWith(p));
  const isPublicAuth  = PUBLIC_AUTH.some(p => pathname.startsWith(p));

  // /access-denied + /auth/callback: require an authenticated session
  // (no anon access) but do not check tenant membership — that's the
  // whole point of the deny screen.
  if (isPublicAuth) {
    if (pathname.startsWith('/access-denied') && !session) {
      return NextResponse.redirect(new URL('/login', request.url));
    }
    return response;
  }

  // Admin routes — middleware only checks session; the admin layout
  // server-side checks the email against ADMIN_EMAIL.
  if (isAdminRoute) {
    if (!session) {
      return NextResponse.redirect(new URL('/login?next=/admin', request.url));
    }
    return response;
  }

  // Authenticated, but does the user have a tenant membership? If not, route
  // to /access-denied (not /login — that would loop).
  const hasMembership = async (userId: string) => {
    const { data } = await supabase
      .from('user_organizations')
      .select('org_id')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle();
    return !!data;
  };
  const deny = (email: string | undefined) => {
    const denyUrl = new URL('/access-denied', request.url);
    if (email) denyUrl.searchParams.set('email', email);
    return NextResponse.redirect(denyUrl);
  };

  if (isProtected) {
    if (!session) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    // The membership lookup is a database round trip, so it runs when a page
    // is opened or reloaded, not on every click inside the app (or every link
    // prefetch). This check only chooses where to send someone without an
    // organization; access itself is enforced by every page, whose
    // getAuthContext() finds no organization and sends them to /login, where
    // the check below routes them to /access-denied.
    if (!isInAppFetch(request.headers) && !(await hasMembership(session.user.id))) {
      return deny(session.user.email);
    }
  }

  if (isAuthRoute && session) {
    if (!(await hasMembership(session.user.id))) return deny(session.user.email);
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  return response;
}

export const config = {
  matcher: [
    '/dashboard/:path*',
    '/discover/:path*',
    '/pipeline/:path*',
    '/settings/:path*',
    '/grant/:path*',
    '/financials/:path*',
    '/calendar/:path*',
    '/reports/:path*',
    '/org/:path*',
    '/foundations/:path*',
    '/prospecting/:path*',
    '/cultivation/:path*',
    '/connections/:path*',
    '/applications/:path*',
    '/admin/:path*',
    '/admin',
    '/api/:path*',
    '/access-denied',
    '/login',
    '/signup',
    '/welcome',
  ],
};
