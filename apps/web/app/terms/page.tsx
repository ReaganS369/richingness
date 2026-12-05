import type { Metadata } from 'next';
import { LegalPage } from '../../components/legal/LegalPage';

export const metadata: Metadata = { title: 'Terms of use — Richingness' };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="5 December 2026">
      <p>By using Richingness you agree to these terms. If you do not agree, please do not use the app.</p>

      <h2>1. What Richingness is</h2>
      <p>Richingness is a personal budgeting tool. It helps you plan and track your own money. It is not a bank, does not move money, does not connect to your bank accounts, and is not financial, tax or investment advice.</p>

      <h2>2. Your account</h2>
      <ul>
        <li>You can use the app without an account. Signing in is optional and only needed for sync.</li>
        <li>Keep access to your email secure; anyone with it can sign in with a one-time code.</li>
        <li>We may suspend accounts that abuse the service or break the law. Suspended accounts keep read access to their data and can export it.</li>
      </ul>

      <h2>3. Your data</h2>
      <p>You own your data. You give us permission to store and transmit it only to provide sync between your devices. See the <a href="/privacy">privacy policy</a> for details. You can export or delete it at any time.</p>

      <h2>4. Availability</h2>
      <p>We work to keep sync available but do not guarantee uninterrupted service. Because the app is local-first, it keeps working offline; changes sync when the service is reachable again.</p>

      <h2>5. Liability</h2>
      <p>The app is provided &ldquo;as is&rdquo;. Check important figures against your bank statements. To the extent the law allows, we are not liable for losses arising from decisions made using the app.</p>

      <h2>6. Changes</h2>
      <p>We may update these terms. Material changes will be announced in the app before they take effect.</p>
    </LegalPage>
  );
}
