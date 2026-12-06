import type { Metadata } from 'next';
import { LegalPage } from '../../components/legal/LegalPage';

export const metadata: Metadata = { title: 'Privacy policy — Richingness' };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="6 December 2026">
      <p>Richingness is a local-first budgeting app. This policy explains what we store, where, and the choices you have. In short: your budget lives on your device, the cloud is optional, and we never sell your data.</p>

      <h2>1. Data on your device</h2>
      <p>Accounts, categories, transactions, bills, income rules, goals and settings are stored in your browser&apos;s IndexedDB. If you never sign in, nothing about your money leaves your device.</p>

      <h2>2. Data in the cloud (only if you sign in)</h2>
      <ul>
        <li>When you turn on sync we store a copy of the same records in our database (Supabase, Postgres) so they can reach your other devices. Each record is tied to your account and protected by row-level security: only you can read or change it.</li>
        <li>We store your email address and display name to sign you in, plus a list of your devices (browser and platform, app version, last seen) so you and our support team can see which devices sync.</li>
        <li>Each device sends a small sync health report (sync status, last error message, number of changes waiting). It contains no amounts, names or transaction details.</li>
      </ul>

      <h2>3. Product analytics</h2>
      <p>To understand how many people use the app and where the setup tour loses people, the app sends anonymous events such as &ldquo;app opened&rdquo; or &ldquo;tour step 2 viewed&rdquo; with a random device identifier. Events never include amounts, category or account names, emails or your user id. Self-hosters can turn them off with <code>NEXT_PUBLIC_ANALYTICS_ENABLED=0</code>.</p>

      <h2>4. Error reports</h2>
      <p>If error monitoring is enabled, crashes are reported with a technical stack trace only — no form contents and no financial data.</p>

      <h2>5. Who can see your data</h2>
      <ul>
        <li><b>You.</b> Always.</li>
        <li><b>Our admins and support staff</b> can see your email, devices, sync health and counts (for example &ldquo;3 accounts, 120 transactions&rdquo;).</li>
        <li><b>Only admins</b> (not support staff) can view your transactions, and only while you have <i>Let an admin see my transactions</i> turned on in Settings → Privacy. Each view is recorded in an audit log. An admin may also export your data to handle an export or deletion request; that is logged too.</li>
        <li><b>No one else.</b> We do not sell, rent or share your data, and there are no ads.</li>
      </ul>

      <h2>6. Your choices</h2>
      <ul>
        <li><b>Export:</b> Settings → Privacy → Download my data (or Data &amp; Backups → Export) saves everything as a JSON file.</li>
        <li><b>Delete your account:</b> Settings → Privacy → Delete my account removes your account and all cloud data immediately, then clears the device.</li>
        <li><b>Stop syncing:</b> sign out; your data stays on the device.</li>
      </ul>

      <h2>7. Security</h2>
      <p>Traffic is encrypted with TLS. Money amounts are stored as integers in paise. The transaction ledger is append-only: corrections are made with reversing entries, never by editing history.</p>

      <h2>8. Contact</h2>
      <p>Questions or data requests: use Settings → Help &amp; Support in the app.</p>
    </LegalPage>
  );
}
