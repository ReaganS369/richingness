import type { Metadata, Viewport } from 'next';
import { Parkinsans, Red_Hat_Text, Prompt } from 'next/font/google';
import './global.css';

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
  title: 'Richingness Financial OS',
  description: 'Give Every Rupee a Purpose'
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
      </body>
    </html>
  );
}
