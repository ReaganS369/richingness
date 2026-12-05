import React from 'react';
import Link from 'next/link';

export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-canvas text-fg select-text">
      <div className="max-w-2xl mx-auto px-5 py-10 md:py-16">
        <Link href="/" className="text-sm text-brand hover:underline">← Back to Richingness</Link>
        <h1 className="text-3xl font-bold mt-6">{title}</h1>
        <p className="text-sm text-sage mt-1">Last updated {updated}</p>
        <div className="mt-8 space-y-6 text-[15px] leading-relaxed text-fg/90 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-fg [&_h2]:mt-8 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_a]:text-brand [&_a]:underline">
          {children}
        </div>
      </div>
    </main>
  );
}
