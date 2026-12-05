'use client';

import React from 'react';
import { Wallet, Split, ShoppingBag, HandCoins, ShieldCheck, CloudOff, Download } from 'lucide-react';

/**
 * The landing-page half of the Welcome screen: how it works, local-first privacy, and a second
 * call to action. Shown below the hero so the first screen still matches the wireframe.
 */
export function WelcomeDetails({ onStart, onSignIn }: { onStart: () => void; onSignIn: () => void }) {
  const steps = [
    { Icon: Wallet, title: 'Add where your money sits', body: 'A bank account, cash or a wallet. Balances are in rupees, down to the paisa.' },
    { Icon: Split, title: 'Give every rupee a purpose', body: 'Pick a split like 50/30/20. When income lands, it fills your categories automatically.' },
    { Icon: ShoppingBag, title: 'Spend from a category', body: 'Each spend comes out of a category, so you always know what is left for groceries, rent or fun.' },
    { Icon: HandCoins, title: 'Recover when you run short', body: 'Overspent? Borrow from another category and pay it back on payday, or move it for good.' }
  ];
  const privacy = [
    { Icon: CloudOff, title: 'Works fully offline', body: 'No account needed. Everything is stored on this device first.' },
    { Icon: ShieldCheck, title: 'Your data, your call', body: 'Turn on sync only if you want backups and other devices. No ads, no selling data, no bank passwords.' },
    { Icon: Download, title: 'Export or delete any time', body: 'Download everything as a file, or delete your account and cloud data yourself.' }
  ];
  return (
    <div className="w-full max-w-md sm:max-w-lg md:max-w-4xl lg:max-w-5xl mx-auto mt-14 md:mt-20 space-y-14 pb-6 select-none">
      <section aria-labelledby="how-it-works">
        <h2 id="how-it-works" className="text-2xl md:text-3xl font-bold text-fg mb-6">How it works</h2>
        <ol className="grid sm:grid-cols-2 gap-3">
          {steps.map((s, i) => (
            <li key={s.title} className="card p-4 flex gap-3">
              <span className="w-10 h-10 rounded-xl bg-primary/15 text-brand flex items-center justify-center shrink-0"><s.Icon className="w-5 h-5" /></span>
              <div>
                <p className="text-xs text-sage">Step {i + 1}</p>
                <p className="font-display font-semibold text-fg">{s.title}</p>
                <p className="text-sm text-sage mt-1">{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="privacy-first">
        <h2 id="privacy-first" className="text-2xl md:text-3xl font-bold text-fg mb-2">Private by design</h2>
        <p className="text-sage mb-6 max-w-2xl">Richingness is local-first: your budget lives on your device, and the cloud is an optional encrypted-in-transit backup you control.</p>
        <ul className="grid md:grid-cols-3 gap-3">
          {privacy.map(p => (
            <li key={p.title} className="card p-4">
              <p.Icon className="w-5 h-5 text-brand mb-2" />
              <p className="font-display font-semibold text-fg">{p.title}</p>
              <p className="text-sm text-sage mt-1">{p.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="card p-6 text-center space-y-4">
        <p className="font-display text-xl font-bold text-fg">Start budgeting in two minutes</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button type="button" onClick={onStart} className="btn btn-primary sm:min-w-[200px]">Get started — it&apos;s free</button>
          <button type="button" onClick={onSignIn} className="btn btn-outline sm:min-w-[200px]">I already have an account</button>
        </div>
      </section>

      <footer className="flex flex-wrap gap-x-5 gap-y-2 justify-center text-xs text-sage">
        <a href="/privacy" className="hover:text-fg underline-offset-2 hover:underline">Privacy policy</a>
        <a href="/terms" className="hover:text-fg underline-offset-2 hover:underline">Terms of use</a>
        <span>© {new Date().getFullYear()} Richingness</span>
      </footer>
    </div>
  );
}
