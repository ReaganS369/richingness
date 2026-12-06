import { NextResponse, type NextRequest } from 'next/server';

/**
 * Server-side gate for /admin. The browser mirrors its Supabase access token into the
 * `rch-at` cookie (see syncAuthCookie in app/store.ts). Here we ask the database who that
 * token belongs to via the `staff_role()` RPC — Postgres validates the JWT, so a forged or
 * expired cookie simply gets no role. No client-side flag is trusted.
 *
 *  admin   → every /admin page
 *  support → /admin/support and /admin/users (read-only; writes are refused by the RPCs)
 *  anyone else → redirected to /
 */
export const config = { matcher: ['/admin', '/admin/:path*'] };

const SUPPORT_PATHS = ['/admin/support', '/admin/users'];

export async function middleware(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = req.cookies.get('rch-at')?.value;
  let staleToken = false;
  const deny = () => {
    const to = req.nextUrl.clone();
    to.pathname = '/';
    to.search = '?admin=denied';
    const res = NextResponse.redirect(to);
    // Expired / revoked / forged token (e.g. left behind after sign-out): clear the cookie.
    if (staleToken) res.cookies.set('rch-at', '', { path: '/', maxAge: 0, sameSite: 'lax' });
    return res;
  };
  // Local UI work only: lets `next dev` render the console shell without an admin session.
  // Ignored in production builds; the database still refuses every admin call.
  if (process.env.NODE_ENV === 'development' && process.env.RICHINGNESS_ADMIN_PREVIEW === '1') return NextResponse.next();

  if (!url || !anon || !token) return deny();

  let role: string | null = null;
  try {
    const res = await fetch(`${url}/rest/v1/rpc/staff_role`, {
      method: 'POST',
      headers: {
        apikey: anon,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Content-Profile': 'richingness',
        'Accept-Profile': 'richingness'
      },
      body: '{}',
      cache: 'no-store'
    });
    if (res.ok) role = (await res.json()) as string | null;
    else if (res.status === 401) staleToken = true;
  } catch {
    role = null;
  }

  const path = req.nextUrl.pathname;
  if (role === 'admin') return NextResponse.next();
  if (role === 'support' && SUPPORT_PATHS.some(p => path === p || path.startsWith(`${p}/`))) return NextResponse.next();
  if (role === 'support') {
    const to = req.nextUrl.clone();
    to.pathname = '/admin/support';
    return NextResponse.redirect(to);
  }
  return deny();
}
