'use client';

import React, { useEffect, useState } from 'react';
import { ShieldCheck, Trash2, Download } from 'lucide-react';
import { useAppStore, supabase } from '../app/store';
import { Toggle } from './ui/ScreenHeader';
import { Sheet } from './ui/Sheet';
import { track } from '../app/telemetry';

/**
 * Settings → Privacy. Signed-in users get support-access consent (off by default), a full
 * data download and self-service account deletion. Guests see that everything is local.
 */
export function AccountPrivacyCard() {
  const { session, exportAllData, wipeAllSiteData } = useAppStore();
  const isGuest = !session || session.isGuest;
  const [consent, setConsent] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [typed, setTyped] = useState('');

  useEffect(() => {
    const userId = session?.id;
    if (isGuest || !supabase || !userId) return;
    // Staff can read every profile (RLS), so always filter to the signed-in user's own row.
    supabase.schema('richingness').from('profiles').select('support_access_granted').eq('user_id', userId).maybeSingle()
      .then(
        ({ data, error: err }) => setConsent(err ? null : !!(data as { support_access_granted?: boolean } | null)?.support_access_granted),
        () => setConsent(null)
      );
  }, [isGuest, session?.id]);

  const toggleConsent = async (v: boolean) => {
    if (!supabase) return;
    setError(null);
    const prev = consent;
    setConsent(v);
    const { error: err } = await supabase.schema('richingness').rpc('set_support_access', { p_granted: v });
    if (err) {
      setConsent(prev);
      setError('Could not update — check your connection and try again.');
    }
  };

  const downloadBackup = async () => {
    const json = await exportAllData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `richingness_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const deleteAccount = async () => {
    if (!supabase) return;
    setBusy(true);
    setError(null);
    const { error: err } = await supabase.schema('richingness').rpc('delete_my_account');
    if (err) {
      setBusy(false);
      setError(/could not find|does not exist|schema/i.test(err.message)
        ? 'Account deletion is not available until the server is updated (see docs/HANDOFF.md).'
        : err.message);
      return;
    }
    track('account_deleted', {});
    await supabase.auth.signOut().catch(() => {});
    // The admin-gate cookie mirrors the access token; drop it now rather than waiting for expiry.
    document.cookie = `rch-at=; Max-Age=0; path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`;
    await wipeAllSiteData();
  };

  if (isGuest) {
    return (
      <section aria-labelledby="privacy-heading" className="space-y-2">
        <h3 id="privacy-heading" className="text-heading font-semibold text-fg">Privacy</h3>
        <div className="card p-4 text-sm text-sage space-y-1">
          <p className="text-fg font-semibold">Everything stays on this device.</p>
          <p>No account, no cloud copy. Clear it any time from Data &amp; Backups. <a className="text-brand underline" href="/privacy">Privacy policy</a></p>
        </div>
      </section>
    );
  }

  // Phone-only accounts have no email: confirm by typing DELETE instead.
  const confirmWord = session?.email || 'DELETE';
  const confirmMatches = typed.trim().toLowerCase() === confirmWord.toLowerCase();

  return (
    <section aria-labelledby="privacy-heading" className="space-y-2">
      <h3 id="privacy-heading" className="text-heading font-semibold text-fg">Privacy</h3>
      <div className="card divide-y divide-line">
        <div className="flex items-center justify-between gap-3 p-4">
          <div className="flex gap-3">
            <ShieldCheck className="w-5 h-5 text-brand shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-fg">Let an admin see my transactions</p>
              <p className="text-xs text-sage">Off by default. Turn it on only while we&apos;re helping you. While it&apos;s on, Richingness admins (not support agents) can view your transactions, and each view is recorded in an audit log.</p>
            </div>
          </div>
          <Toggle on={!!consent} onChange={toggleConsent} label="Let an admin see my transactions" />
        </div>
        <button type="button" onClick={downloadBackup} className="w-full flex items-center gap-3 p-4 text-left hover:bg-surface-raised">
          <Download className="w-5 h-5 text-brand shrink-0" />
          <span>
            <span className="block text-sm font-semibold text-fg">Download my data</span>
            <span className="block text-xs text-sage">Accounts, history, bills, borrows and settings as a JSON file.</span>
          </span>
        </button>
        <button type="button" onClick={() => setShowDelete(true)} className="w-full flex items-center gap-3 p-4 text-left hover:bg-danger/5">
          <Trash2 className="w-5 h-5 text-danger shrink-0" />
          <span>
            <span className="block text-sm font-semibold text-danger">Delete my account</span>
            <span className="block text-xs text-sage">Removes your account and all cloud data, then clears this device.</span>
          </span>
        </button>
      </div>
      {error && !showDelete && <p role="alert" className="text-xs text-danger">{error}</p>}
      {showDelete && (
        <Sheet
          title="Delete your account?"
          onClose={() => { if (!busy) { setShowDelete(false); setTyped(''); } }}
          footer={
            <button type="button" className="btn btn-danger w-full" disabled={busy || !confirmMatches} onClick={deleteAccount}>
              {busy ? 'Deleting…' : 'Delete everything permanently'}
            </button>
          }
        >
          <div className="space-y-3 text-sm">
            <p className="text-fg">This permanently deletes your Richingness account, every synced record and this device&apos;s copy. It cannot be undone.</p>
            <p className="text-sage">Want a copy first? <button type="button" className="text-brand underline" onClick={downloadBackup}>Download my data</button></p>
            <label className="block">
              <span className="field-label mb-1.5 block">Type {confirmWord} to confirm</span>
              <input className="field" value={typed} onChange={e => setTyped(e.target.value)} placeholder={confirmWord} autoComplete="off" />
            </label>
            {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          </div>
        </Sheet>
      )}
    </section>
  );
}
