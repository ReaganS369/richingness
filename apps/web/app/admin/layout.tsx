'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Users, LayoutTemplate, Megaphone, ScrollText, LifeBuoy, ArrowLeft } from 'lucide-react';
import { BrandLogo } from '../../components/BrandLogo';
import { adminApi } from './adminApi';
import { supabase } from '../store';

const NAV = [
  { href: '/admin', label: 'Overview', Icon: LayoutDashboard, adminOnly: true },
  { href: '/admin/users', label: 'Users', Icon: Users, adminOnly: false },
  { href: '/admin/templates', label: 'Templates & defaults', Icon: LayoutTemplate, adminOnly: true },
  { href: '/admin/announcements', label: 'Announcements & flags', Icon: Megaphone, adminOnly: true },
  { href: '/admin/audit', label: 'Audit log', Icon: ScrollText, adminOnly: true },
  { href: '/admin/support', label: 'Support', Icon: LifeBuoy, adminOnly: false }
];

/**
 * Admin shell. Access is decided server-side by middleware.ts before this renders; the role
 * shown here is only used to hide links a support agent can't open anyway.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<{ email: string | null; role: string | null }>({ email: null, role: null });

  useEffect(() => {
    adminApi.whoAmI().then(setMe).catch(() => {});
    // Keep the middleware cookie fresh while working in the console.
    const sub = supabase?.auth.onAuthStateChange((event, session) => {
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      if (session?.access_token) {
        const maxAge = Math.max(60, (session.expires_at ?? 0) - Math.floor(Date.now() / 1000));
        document.cookie = `rch-at=${session.access_token}; Max-Age=${maxAge}; path=/; SameSite=Lax${secure}`;
      } else if (event === 'SIGNED_OUT') {
        // Signed out (here or in another tab): drop the gate cookie and leave the console.
        document.cookie = `rch-at=; Max-Age=0; path=/; SameSite=Lax${secure}`;
        location.replace('/');
      }
    });
    document.documentElement.classList.add('dark');
    return () => sub?.data.subscription.unsubscribe();
  }, []);

  // Support agents only see their two pages; everything else is still enforced server-side.
  const links = NAV.filter(n => me.role !== 'support' || !n.adminOnly);

  return (
    <div className="min-h-screen bg-canvas text-fg flex flex-col md:flex-row">
      <aside className="md:w-64 md:min-h-screen border-b md:border-b-0 md:border-r border-line bg-canvas shrink-0">
        <div className="h-14 px-5 flex items-center gap-2 border-b border-line">
          <BrandLogo size={22} />
          <span className="text-2xs font-semibold uppercase tracking-wider text-alert border border-accent/40 rounded px-1.5 py-0.5">Admin</span>
        </div>
        <nav aria-label="Admin" className="p-3 flex md:flex-col gap-1 overflow-x-auto">
          {links.map(({ href, label, Icon }) => {
            const active = href === '/admin' ? pathname === '/admin' : pathname?.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${active ? 'bg-primary text-ink' : 'text-sage hover:text-fg hover:bg-surface-raised'}`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="hidden md:block px-5 py-4 mt-auto text-xs text-sage border-t border-line">
          <p className="truncate">{me.email ?? 'Signed in'}</p>
          <p className="text-2xs text-sage-dim capitalize">{me.role ?? '…'}</p>
          <Link href="/" className="inline-flex items-center gap-1 mt-3 text-brand hover:underline"><ArrowLeft className="w-3.5 h-3.5" /> Back to the app</Link>
        </div>
      </aside>
      <main className="flex-1 min-w-0 p-5 md:p-8 max-w-7xl">{children}</main>
    </div>
  );
}
