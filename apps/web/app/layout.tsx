import type { Metadata, Viewport } from 'next';
import { Parkinsans, Red_Hat_Text, Prompt } from 'next/font/google';
import './global.css';
import { ServiceWorker } from '../components/ServiceWorker';

// Brand type system: Parkinsans = titles, Red Hat Text = reading, Prompt = logo, money & buttons.
const parkinsans = Parkinsans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const redHatText = Red_Hat_Text({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-body',
  display: 'swap',
});

const prompt = Prompt({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-brand',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Richingness — Give every rupee a purpose',
  description: 'Local-first envelope budgeting for India. Plan every rupee, spend from categories, recover when a category runs short, and sync across devices only if you want to.',
  applicationName: 'Richingness',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Richingness', statusBarStyle: 'black-translucent' },
  icons: { apple: '/icons/apple-touch-icon.png' },
  formatDetection: { telephone: false }
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  interactiveWidget: 'resizes-content',
  themeColor: '#11150F',
};

export default function RootLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className={`${parkinsans.variable} ${redHatText.variable} ${prompt.variable} antialiased select-none`}>
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
