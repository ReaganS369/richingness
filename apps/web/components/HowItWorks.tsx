'use client';

import { useState } from 'react';
import {
  Wallet,
  FolderTree,
  Banknote,
  Inbox,
  CreditCard,
  ArrowLeftRight,
  CalendarDays,
  ChevronDown,
  PlayCircle,
} from 'lucide-react';

const TOPICS = [
  {
    icon: Wallet,
    title: 'Accounts',
    body: 'Where your money sits: a bank, cash or a wallet. Add one in Accounts & Categories → + Add Account. Your first account is in rupees.',
  },
  {
    icon: FolderTree,
    title: 'Categories',
    body: 'What you spend on, like Rent or Food. Add one with + Add category above. Money you add is split evenly across your categories until you set your own shares in All Categories → ✎.',
  },
  {
    icon: Banknote,
    title: 'Adding money',
    body: 'Open your account and tap + Add Funds. Pick One-Time for money you have right now, or Regular / Salary for income that repeats every month.',
  },
  {
    icon: Inbox,
    title: 'Default Category',
    body: 'When adding money, choose Default Category to keep it aside without splitting it. It shows at the top of Home only while it holds money.',
  },
  {
    icon: CreditCard,
    title: 'Spending',
    body: 'Bought something? On Home, tap the category you paid from and enter the amount. "Paid to" is optional — the shop or person.',
  },
  {
    icon: ArrowLeftRight,
    title: 'Running short (Due & Repay)',
    body: 'Spend more than a category has and it shows Due. You can cover it from another category; the one that borrowed shows Repay until it pays the money back.',
  },
  {
    icon: CalendarDays,
    title: 'Months',
    body: 'Pick a month next to Categories on Home. Income and Expense show that month only. Available includes money carried over from earlier months.',
  },
];

/** Settings section that explains each part of the app and can replay the setup tour. */
export function HowItWorks({ onReplayTour }: { onReplayTour: () => void }) {
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-heading font-semibold text-fg">How it works</h3>
        <button
          type="button"
          onClick={onReplayTour}
          className="btn btn-outline btn-sm shrink-0"
        >
          <PlayCircle aria-hidden="true" className="w-4 h-4 text-brand" />
          <span>Replay setup tour</span>
        </button>
      </div>

      <div className="card divide-y divide-line overflow-hidden">
        {TOPICS.map(({ icon: Icon, title, body }) => {
          const isOpen = open === title;
          return (
            <div key={title}>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : title)}
                className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-raised transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-3">
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-surface-raised flex items-center justify-center">
                    <Icon aria-hidden="true" className="w-4 h-4 text-brand" />
                  </span>
                  <span className="text-sm font-medium text-fg">{title}</span>
                </span>
                <ChevronDown aria-hidden="true" className={`w-4 h-4 text-sage transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && <p className="px-4 pb-4 pl-[60px] text-label leading-relaxed text-sage">{body}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
