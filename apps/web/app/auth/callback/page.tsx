'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, AlertCircle } from 'lucide-react';
import { supabase } from '../../store';

export default function AuthCallback() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function completeAuth() {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const errDesc =
          searchParams.get('error_description') ||
          hashParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams.get('error');

        if (errDesc) {
          if (active) setError(errDesc);
          return;
        }

        if (supabase) {
          const code = searchParams.get('code');
          if (code) {
            const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
            if (exchangeError) throw exchangeError;
          } else {
            await supabase.auth.getSession();
          }
        }

        if (active) {
          router.replace('/');
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to complete sign-in');
        }
      }
    }

    completeAuth();
    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-mesh flex items-center justify-center p-4">
      <div className="glass-heavy rounded-2xl border border-line shadow-2xl p-8 max-w-sm w-full text-center space-y-4">
        {error ? (
          <>
            <div className="w-12 h-12 bg-danger/10 text-danger rounded-full flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h1 className="font-display font-bold text-lg text-fg">Sign-in couldn&apos;t be completed</h1>
            <p className="text-sage text-sm">{error}</p>
            <button
              type="button"
              onClick={() => router.replace('/')}
              className="btn btn-primary w-full"
            >
              Return to Richingness
            </button>
          </>
        ) : (
          <>
            <Loader2 className="w-8 h-8 animate-spin text-brand mx-auto" />
            <h1 className="font-display font-bold text-lg text-fg">Completing sign-in…</h1>
            <p className="text-sage text-sm">Restoring your encrypted workspace.</p>
          </>
        )}
      </div>
    </div>
  );
}
