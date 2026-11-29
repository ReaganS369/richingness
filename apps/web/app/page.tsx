'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  useAppStore,
  TabId,
  SyncStatusType
} from './store';
import {
  formatPaiseToRupees,
  formatRupeesToPaise
} from '@repo/shared';
import {
  LayoutDashboard,
  Wallet,
  FolderTree,
  History,
  Target,
  RefreshCw,
  Cloud,
  CloudOff,
  AlertTriangle,
  Plus,
  LogOut,
  ArrowRightLeft,
  ChevronDown,
  ChevronRight,
  Wifi,
  Info,
  X,
  CheckCircle2,
  BarChart3,
  Activity,
  CreditCard,
  Search,
  Settings,
  Home as HomeIcon
} from 'lucide-react';
import {
  CategoryNode,
  RecoverySource,
  recommendRecovery
} from '@repo/module-budget';
import { Account, aggregateMonthlyCashFlow } from '@repo/module-finance';
import { ProfileSection } from '../components/ProfileSection';
import { ExpandableCategoriesTree } from '../components/ExpandableCategoriesTree';
import { OnboardingFlow } from '../components/OnboardingFlow';
import { BrandLogo } from '../components/BrandLogo';
import { CurrencySelect } from '../components/CurrencySelect';
import { categoryMoney, isDefaultRef, recoverySources } from '../components/categoryShares';
import { MonthSelect } from '../components/MonthSelect';
import { monthKey, monthOptions, monthRange, monthLabel as formatMonthLabel, opTime } from '../components/month';

// ── Helpers ───────────────────────────────────────────────────────────────
const NAV_LINKS = [
  { id: 'dashboard',    label: 'Overview',     icon: LayoutDashboard, group: 'core' },
  { id: 'accounts',     label: 'Accounts',     icon: Wallet,          group: 'core' },
  { id: 'budget',       label: 'Budget',       icon: FolderTree,      group: 'core' },
  { id: 'transactions', label: 'Transactions', icon: History,         group: 'core' },
  { id: 'goals',        label: 'Goals',        icon: Target,          group: 'plan' },
  { id: 'reports',      label: 'Analytics',    icon: BarChart3,       group: 'plan' },
  { id: 'settings',     label: 'Settings',     icon: Settings,        group: 'system' },
] as const;

// Account icon chips: green for money you hold, orange for money you owe.
const ACCOUNT_ICON_BG: Record<string, string> = {
  checking:   'bg-primary/15 text-brand',
  savings:    'bg-primary/15 text-brand',
  credit:     'bg-accent/15 text-alert',
  cash:       'bg-primary/15 text-brand',
  investment: 'bg-primary/15 text-brand',
  crypto:     'bg-primary/15 text-brand',
};

// Chart series, all from the brand palette.
const CATEGORY_COLORS = [
  '#A3C559', '#F58A1F', '#EEF3E3', '#9CA88A',
  '#8FAF4C', '#B4D077', '#848F75', '#C8DD98',
];

function getInitials(name: string): string {
  return name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

/** "1,000", "₹ 1000.50" → 1000.5. Anything that isn't a positive number → 0. */
function parseAmount(input: string): number {
  const n = Number(String(input).replace(/[,₹\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function fmtDate(d: Date | string | number): string {
  return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' });
}

function clamp(val: number, min: number, max: number) { return Math.min(max, Math.max(min, val)); }

// ── Sync Status UI ────────────────────────────────────────────────────────
function SyncBadge({ status, onClick }: { status: SyncStatusType; onClick: () => void }) {
  const map: Record<SyncStatusType, { icon: React.ReactNode; label: string; color: string; dot: string }> = {
    synced:     { icon: <Cloud className="w-3.5 h-3.5" />,      label: 'Synced',   color: 'text-brand',  dot: 'bg-primary' },
    syncing:    { icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" />, label: 'Syncing', color: 'text-brand', dot: 'bg-primary animate-pulse' },
    connecting: { icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" />, label: 'Connecting', color: 'text-brand', dot: 'bg-primary animate-pulse' },
    pulling:    { icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" />, label: 'Pulling', color: 'text-brand', dot: 'bg-primary animate-pulse' },
    pushing:    { icon: <RefreshCw className="w-3.5 h-3.5 animate-spin" />, label: 'Pushing', color: 'text-brand', dot: 'bg-primary animate-pulse' },
    offline:    { icon: <CloudOff className="w-3.5 h-3.5" />,   label: 'Offline',  color: 'text-sage-dim', dot: 'bg-sage-dim' },
    pending:    { icon: <Wifi className="w-3.5 h-3.5" />,       label: 'Pending',  color: 'text-alert',  dot: 'bg-accent animate-pulse' },
    failed:     { icon: <AlertTriangle className="w-3.5 h-3.5" />, label: 'Failed', color: 'text-danger', dot: 'bg-danger' },
    conflict:   { icon: <AlertTriangle className="w-3.5 h-3.5 animate-pulse" />, label: 'Conflict', color: 'text-danger', dot: 'bg-danger animate-pulse' },
  };
  const s = map[status];
  return (
    <button
      onClick={onClick}
      className="group w-full flex items-center justify-between min-h-10 px-3 rounded-lg bg-surface border border-line hover:border-line-strong transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-2">
        <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
        <span className={`text-2xs font-medium ${s.color}`}>{s.label}</span>
      </div>
      <span className={`${s.color} opacity-70 group-hover:opacity-100 transition-opacity`}>{s.icon}</span>
    </button>
  );
}


// ── Progress Bar ──────────────────────────────────────────────────────────
function ProgressBar({ pct, variant = 'primary', height = 6, animated = true }: {
  pct: number; variant?: 'primary' | 'success' | 'danger' | 'warning'; height?: number; animated?: boolean;
}) {
  const cls = {
    primary: 'progress-bar-primary',
    success: 'progress-bar-success',
    danger:  'progress-bar-danger',
    warning: 'progress-bar-warning',
  }[variant];
  return (
    <div className="w-full bg-surface-raised rounded-full overflow-hidden" style={{ height }}>
      <div
        className={`h-full rounded-full ${cls} ${animated ? 'transition-all duration-700 ease-out' : ''}`}
        style={{ width: `${clamp(pct, 0, 100)}%` }}
      />
    </div>
  );
}

// ── Modal Shell ───────────────────────────────────────────────────────────
function Modal({ title, onClose, children, icon }: {
  title: string; onClose: () => void; children: React.ReactNode; icon?: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const [isGuideActive, setIsGuideActive] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
    const checkGuide = () => {
      setIsGuideActive(typeof document !== 'undefined' && document.body.hasAttribute('data-guide-step'));
    };
    checkGuide();

    const updateVp = () => {
      if (typeof window !== 'undefined' && window.visualViewport) {
        setViewportHeight(window.visualViewport.height);
      }
    };
    updateVp();
    window.visualViewport?.addEventListener('resize', updateVp);
    window.visualViewport?.addEventListener('scroll', updateVp);
    window.addEventListener('resize', updateVp);

    const obs = new MutationObserver(checkGuide);
    obs.observe(document.body, { attributes: true, attributeFilter: ['data-guide-step'] });

    const prevOverflow = document.body.style.overflow;
    const prevTouchAction = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    document.body.classList.add('modal-open');

    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.body.hasAttribute('data-guide-step')) {
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', h);

    const preventTouch = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('.modal-scrollable')) return;
      e.preventDefault();
    };
    window.addEventListener('touchmove', preventTouch, { passive: false });

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.touchAction = prevTouchAction;
      document.body.classList.remove('modal-open');
      window.removeEventListener('keydown', h);
      window.removeEventListener('touchmove', preventTouch);
      window.visualViewport?.removeEventListener('resize', updateVp);
      window.visualViewport?.removeEventListener('scroll', updateVp);
      window.removeEventListener('resize', updateVp);
      obs.disconnect();
    };
  }, []);

  if (!mounted) return null;

  return createPortal(
    <div
      // Phones: a bottom sheet (Figma pop-ups). Larger screens: a centred dialog.
      className="fixed inset-0 z-[10010] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/70 backdrop-blur-sm animate-fade-in overscroll-contain select-none"
      style={{
        height: viewportHeight ? `${viewportHeight}px` : '100dvh',
        maxHeight: viewportHeight ? `${viewportHeight}px` : '100dvh'
      }}
      onClick={isGuideActive ? undefined : () => onCloseRef.current?.()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-modal-title"
        className="relative flex w-full flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-line border-b-0 sm:border-b bg-surface shadow-2xl animate-slide-up sm:animate-scale-in sm:max-w-md"
        style={{
          maxHeight: viewportHeight ? `${Math.min(viewportHeight - 24, 680)}px` : '88dvh'
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Grab handle (phones) */}
        <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5">
          <span className="h-1 w-10 rounded-full bg-line-strong" />
        </div>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 pl-5 pr-3 pt-3 sm:pt-4 pb-1 shrink-0">
          <div className="flex items-center gap-2.5">
            {icon && (
              <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center text-brand">
                {icon}
              </div>
            )}
            <h3 id="app-modal-title" className="font-display font-semibold text-heading text-fg">{title}</h3>
          </div>
          <button
            type="button"
            disabled={isGuideActive}
            aria-disabled={isGuideActive}
            onClick={isGuideActive ? undefined : () => onCloseRef.current?.()}
            aria-label={`Close ${title}`}
            className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-colors modal-header-close-btn ${
              isGuideActive
                ? 'opacity-20 cursor-not-allowed pointer-events-none text-sage-dim'
                : 'text-sage hover:bg-fg/[0.08] hover:text-fg cursor-pointer'
            }`}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain modal-scrollable px-5 pt-3 pb-6 flex-1">{children}</div>
      </div>
    </div>,
    document.body
  );
}

// ── Form Field ────────────────────────────────────────────────────────────
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="field-label mb-1.5">{label}</span>
      {children}
    </label>
  );
}

const inputCls = "field";
const selectCls = "field appearance-none cursor-pointer pr-10";
// A read-only value shown where a field would be.
const staticFieldCls = "field flex items-center justify-between gap-3 text-sm font-medium";

function PrimaryBtn({ children, className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`btn btn-primary flex-1 ${className}`}
      {...p}
    >
      {children}
    </button>
  );
}

function SecondaryBtn({ children, className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      className={`btn btn-outline flex-1 ${className}`}
      {...p}
    >
      {children}
    </button>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════
export default function Home() {
  const [isOnboardingChecked, setIsOnboardingChecked] = useState(false);

  useEffect(() => {
    setIsOnboardingChecked(true);
  }, []);

  const {
    session, activeTab, syncStatus, accounts, goals, ledger, categories,
    historyAccountFilter, setHistoryAccountFilter,
    initAuth, logout, setActiveTab, openSettingsAllocations, setSettingsSubView,
    addAccount, addCategory, addTransaction, updateAllocation, addGoal,
    borrowFromCategory,
    theme,
    triggerRecovery, getBalances, getNetWorth, getBudgetTree,
    getGoalsProgress, getSpendingSummary, getBudgetHealth, triggerSyncPass
  } = useAppStore();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (theme === 'light') {
        document.documentElement.classList.add('theme-light');
        document.documentElement.classList.remove('dark');
      } else {
        document.documentElement.classList.remove('theme-light');
        document.documentElement.classList.add('dark');
      }
    }
  }, [theme]);

  useEffect(() => {
    initAuth();
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.has('reset') || params.has('welcome')) {
        try {
          localStorage.removeItem('richingness_onboarding_completed');
          localStorage.removeItem('richingness_tour_step');
        } catch (err) {
          console.debug(err);
        }
      }
      const tabParam = params.get('tab');
      if (tabParam && ['dashboard', 'accounts', 'budget', 'transactions', 'goals', 'reports', 'settings'].includes(tabParam)) {
        setActiveTab(tabParam as TabId);
      }
    }
  }, []);

  // ── Local state ──────────────────────────────────────────────────────────
  const [showAddTxModal,    setShowAddTxModal]    = useState(false);
  const [showAddAcctModal,  setShowAddAcctModal]  = useState(false);
  const [showAddGoalModal,  setShowAddGoalModal]  = useState(false);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);

  useEffect(() => {
    const handleCloseGuideModal = () => {
      setShowAddAcctModal(false);
      setShowAddCategoryModal(false);
      setShowAddTxModal(false);
    };
    window.addEventListener('guide:close-modal', handleCloseGuideModal);
    return () => window.removeEventListener('guide:close-modal', handleCloseGuideModal);
  }, []);
  const [categoryNameInput, setCategoryNameInput] = useState('');
  const [showRecoveryModal, setShowRecoveryModal] = useState<{ categoryId: string; name: string; deficit: bigint } | null>(null);

  const [txType,        setTxType]        = useState<'INCOME' | 'EXPENSE' | 'TRANSFER_OUT'>('EXPENSE');
  const [txAmount,      setTxAmount]      = useState('');
  const [txAccountId,   setTxAccountId]   = useState('');
  const [txToAccountId, setTxToAccountId] = useState('');
  const [txReferenceId, setTxReferenceId] = useState('');
  const [txMerchant,    setTxMerchant]    = useState('');
  const [selectedCategoryName, setSelectedCategoryName] = useState<string | null>(null);
  const [borrowSourceCatId, setBorrowSourceCatId] = useState<string>('');

  const [acctName,     setAcctName]     = useState('');
  const [acctType]                      = useState<Account['type']>('checking');
  const [acctCurrency, setAcctCurrency] = useState('INR');

  const [goalName,    setGoalName]    = useState('');
  const [goalTarget,  setGoalTarget]  = useState('');
  const [goalMonthly, setGoalMonthly] = useState('');
  const [goalDate,    setGoalDate]    = useState('');

  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    'cat-needs': true, 'cat-wants': true,
  });

  const toggleCategory = (id: string) =>
    setExpandedCategories(prev => ({ ...prev, [id]: !prev[id] }));

  // ── Dashboard State ──
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'DUE' | 'REPAY'>('ALL');
  const [filterDropdownOpen, setFilterDropdownOpen] = useState(false);

  // ── Engine selectors (all calculations in engines, not here) ─────────────
  const balances       = getBalances();
  const netWorth       = getNetWorth();
  const budgetTree     = getBudgetTree();
  const goalsProgress  = getGoalsProgress();
  const spendingSummary= getSpendingSummary();
  const budgetHealth   = getBudgetHealth();

  const totalBalanceRupees = Number(netWorth) / 100;

  // Month shown on Home. Income / Expense in the header and on category cards follow it; Total Balance is always today's.
  const [viewMonth, setViewMonth] = useState(() => monthKey(new Date()));
  const viewMonthOptions = monthOptions(ledger.map(op => op.date));
  const monthLabel = formatMonthLabel(viewMonth);
  const isCurrentMonth = viewMonth === monthKey(new Date());
  const { start: viewMonthStart, end: viewMonthEnd } = monthRange(viewMonth);
  const liveAccountIds = new Set(accounts.map(a => a.id));
  const inViewMonth = (op: { date?: Date | string | number | null; accountId?: string }) => {
    const t = opTime(op.date);
    // Only this month, and never money from deleted accounts.
    return t >= viewMonthStart && t < viewMonthEnd && (!op.accountId || liveAccountIds.has(op.accountId));
  };
  const monthIncomeRupees = Number(ledger.filter(op => op.type === 'INCOME' && inViewMonth(op)).reduce((sum, op) => sum + op.amount, 0n)) / 100;
  const monthExpenseRupees = Number(ledger.filter(op => op.type === 'EXPENSE' && inViewMonth(op)).reduce((sum, op) => sum + op.amount, 0n)) / 100;

  // Live calculation of each envelope's assigned, spent, adjustments and available balance

  // ── Shell ────────────────────────────────────────────────────────────────
  if (!isOnboardingChecked) {
    return <div className="fixed inset-0 bg-canvas z-[10000]" />;
  }

  return (
    <div className="app-root-shell text-fg flex flex-col md:flex-row">

      {/* ── SIDEBAR (Desktop) ─────────────────────────────────────────── */}
      <aside className="hidden md:flex w-60 bg-canvas border-r border-line flex-col shrink-0 overflow-hidden">
        {/* Branding */}
        <div className="flex items-center h-14 px-5 border-b border-line">
          <BrandLogo size={24} />
        </div>

        {/* Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          {/* Core group */}
          <p className="eyebrow px-3 pb-2 pt-1">Finance</p>
          {NAV_LINKS.filter(l => l.group === 'core').map(link => {
            const Icon = link.icon;
            const isActive = activeTab === link.id;
            return (
              <button
                key={link.id}
                onClick={() => setActiveTab(link.id as TabId)}
                className={`nav-item ${isActive ? 'nav-item-active' : 'nav-item-inactive'}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-brand' : ''}`} />
                <span className="text-sm">{link.label}</span>
              </button>
            );
          })}

          {/* Planning group */}
          <p className="eyebrow px-3 pb-2 pt-4">Planning</p>
          {NAV_LINKS.filter(l => l.group === 'plan').map(link => {
            const Icon = link.icon;
            const isActive = activeTab === link.id;
            return (
              <button
                key={link.id}
                onClick={() => setActiveTab(link.id as TabId)}
                className={`nav-item ${isActive ? 'nav-item-active' : 'nav-item-inactive'}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-brand' : ''}`} />
                <span className="text-sm">{link.label}</span>
              </button>
            );
          })}

          {/* System group */}
          <p className="eyebrow px-3 pb-2 pt-4">System</p>
          {NAV_LINKS.filter(l => l.group === 'system').map(link => {
            const Icon = link.icon;
            const isActive = activeTab === link.id;
            return (
              <button
                key={link.id}
                onClick={() => setActiveTab(link.id as TabId)}
                className={`nav-item ${isActive ? 'nav-item-active' : 'nav-item-inactive'}`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-brand' : ''}`} />
                <span className="text-sm">{link.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer */}
        <div className="px-3 pb-4 space-y-2 border-t border-line pt-3">
          {/* Sync status */}
          <SyncBadge status={syncStatus} onClick={triggerSyncPass} />

          {/* User Profile in Sidebar */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setActiveTab('settings')}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActiveTab('settings'); } }}
            className={`flex items-center gap-3 px-3 py-2 rounded-lg cursor-pointer transition-colors group ${
              activeTab === 'settings' ? 'bg-primary/15 border border-primary/30 text-fg' : 'hover:bg-surface-raised border border-transparent'
            }`}
            title="Open Settings"
          >
            <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
              activeTab === 'settings' ? 'bg-primary border-primary text-ink' : 'bg-primary/15 border-primary/30 text-brand'
            }`}>
              <span className="text-2xs font-bold">{session?.name ? getInitials(session.name) : 'G'}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-fg truncate leading-none group-hover:text-fg">
                {session?.name || (session?.isGuest ? 'Guest Mode' : 'Account')}
              </p>
              <p className="text-2xs text-sage-dim truncate mt-0.5">
                {session?.email || 'Tap to sign in'}
              </p>
            </div>
            {session && !session.isGuest && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  logout();
                }}
                title="Sign out"
                className="text-sage-dim hover:text-danger transition-colors opacity-0 group-hover:opacity-100 shrink-0 p-1"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </aside>

      {/* ── WORKSPACE ─────────────────────────────────────────────────── */}
      <div className="app-workspace-shell min-w-0">

        {/* Mobile header: just the brand. The page name lives in the bottom nav, the month in the picker. */}
        <header className="shrink-0 border-b border-line bg-canvas md:hidden">
          <div className="flex h-14 items-center px-5">
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center rounded-lg"
              aria-label="Richingness — go to Home"
            >
              <BrandLogo size={22} />
            </button>
          </div>
        </header>

        {/* Desktop workspace header */}
        <header className="hidden md:flex h-14 border-b border-line bg-canvas px-6 items-center justify-between shrink-0 z-10">
          <div className="flex items-center gap-3">
            <div>
              <h1 className="font-display font-semibold text-base text-fg leading-none capitalize">
                {activeTab === 'dashboard' ? 'Overview' : activeTab === 'settings' ? 'Settings' : activeTab}
              </h1>
              <p className="text-2xs text-sage-dim mt-0.5">{monthLabel}</p>
            </div>
          </div>

          {/* Quick Sub-navigation Pills for Planning and Finance tabs */}
          <div className="hidden sm:flex items-center gap-1 bg-surface p-1 rounded-lg border border-line">
            {[
              { id: 'dashboard', label: 'Overview' },
              { id: 'accounts',  label: 'Accounts' },
              { id: 'budget',    label: 'Budget' },
              { id: 'goals',     label: 'Goals' },
              { id: 'reports',   label: 'Analytics' },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as TabId)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-primary text-ink'
                    : 'text-sage hover:text-fg hover:bg-surface-raised'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            {activeTab !== 'settings' && (
              <>
                <button
                  data-guide-target="spend"
                  onClick={() => {
                    setTxType('EXPENSE');
                    setTxAmount('');
                    setTxMerchant('');
                    if (accounts.length > 0) setTxAccountId(accounts[0].id);
                    if (categories.length > 0) setTxReferenceId(categories[0].id);
                    setShowAddTxModal(true);
                  }}
                  className="btn btn-primary btn-sm"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Add Transaction</span>
                </button>
                <button
                  onClick={() => setActiveTab('settings')}
                  className="flex items-center gap-2 p-1 rounded-lg hover:bg-surface-raised border border-transparent hover:border-line transition-all cursor-pointer"
                  title="Open Settings"
                >
                  <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-ink text-2xs font-semibold">
                    {session?.name ? getInitials(session.name) : 'G'}
                  </div>
                </button>
              </>
            )}
          </div>
        </header>

        {/* Main content - scrollable shell */}
        <main className="app-main-scroll bg-canvas">
          <div
            className={`w-full animate-fade-up ${
              activeTab === 'dashboard'
                ? 'md:max-w-2xl lg:max-w-5xl md:mx-auto px-5 md:px-6 pt-4 md:pt-6 pb-10 md:pb-12'
                : activeTab === 'settings'
                ? 'md:max-w-2xl lg:max-w-4xl md:mx-auto px-5 md:px-6 pt-4 md:pt-6 pb-10 md:pb-12'
                : 'max-w-5xl mx-auto px-5 md:px-6 pt-4 md:pt-6 pb-10 md:pb-12'
            }`}
          >

            {/* ═══ TAB: DASHBOARD (Exact Figma Node 554-1901 Home 2.0) ═══════════════ */}
            {activeTab === 'dashboard' && (
              <div className="space-y-4 flex-1 flex flex-col">

                {/* ── Total Balance 2.0 Card (Figma Width 357px, Height 134px, Radius 12px, Color #A3C559) ── */}
                {/* Brand-green card, brand-black text (white on this green is hard to read). */}
                <div className="w-full bg-primary rounded-2xl p-4 text-ink flex flex-col gap-3 shrink-0">
                  <div>
                    <p className="text-ink/75 text-label font-medium">Total balance</p>
                    <h1 className="font-brand text-[34px] font-semibold text-ink mt-0.5 tracking-tight leading-10">
                      ₹{totalBalanceRupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                    </h1>
                  </div>

                  {/* Sub-boxes with Row gap 15px, Column gap 15px (Figma Radius 6px, Height 49px, Color #637948) */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-ink/10 rounded-lg px-3 py-2 flex flex-col gap-0.5">
                      <p className="text-ink/75 text-xs font-medium">Income · {isCurrentMonth ? 'this month' : monthLabel}</p>
                      <p className="font-brand text-base font-semibold text-ink leading-tight">
                        ₹{monthIncomeRupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </p>
                    </div>
                    <div className="bg-ink/10 rounded-lg px-3 py-2 flex flex-col gap-0.5">
                      <p className="text-ink/75 text-xs font-medium">Expense · {isCurrentMonth ? 'this month' : monthLabel}</p>
                      <p className="font-brand text-base font-semibold text-ink leading-tight">
                        ₹{monthExpenseRupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </p>
                    </div>
                  </div>
                </div>

                {/* ── Section Title: Categories + month picker (categories are added from Settings) ── */}
                <div className="w-full flex items-center justify-between gap-3 pt-2 shrink-0">
                  <h2 className="text-heading font-semibold text-fg">Categories</h2>
                  <MonthSelect value={viewMonth} options={viewMonthOptions} onChange={setViewMonth} />
                </div>

                {/* ── Search & Filter Bar (Figma Search Height 40px, Radius 12px, Filter 38x38 Radius 12px, Color #171C14) ── */}
                <div className="w-full flex items-center gap-2 shrink-0">
                  <div className="flex-1 min-w-0 bg-surface rounded-lg h-11 px-3.5 flex items-center gap-2.5 border border-line focus-within:border-primary transition-colors">
                    <Search className="w-4 h-4 text-sage shrink-0" />
                    <input
                      type="text"
                      placeholder="Search"
                      value={categorySearch}
                      onChange={(e) => setCategorySearch(e.target.value)}
                      aria-label="Search categories"
                      className="bg-transparent text-sm text-fg placeholder-sage-dim outline-none w-full min-w-0"
                    />
                    {categorySearch && (
                      <button
                        onClick={() => setCategorySearch('')}
                        aria-label="Clear search"
                        className="-mr-2 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-sage hover:text-fg transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Filter Button (Figma Width 38px, Height 38px, Radius 12px, Color #171C14) */}
                  <div className="relative">
                    <button
                      disabled={typeof document !== 'undefined' && document.body.hasAttribute('data-guide-step')}
                      onClick={() => setFilterDropdownOpen(!filterDropdownOpen)}
                      className={`w-11 h-11 rounded-lg bg-surface border flex items-center justify-center shrink-0 hover:bg-surface-raised active:scale-95 transition-all cursor-pointer ${
                        filterDropdownOpen || categoryFilter !== 'ALL' ? 'border-primary text-brand' : 'border-line text-fg'
                      }`}
                      aria-label="Filter categories"
                      title="Filter categories"
                    >
                      <svg aria-hidden="true" className="w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <line x1="4" y1="7" x2="20" y2="7"/>
                        <line x1="7" y1="12" x2="17" y2="12"/>
                        <line x1="10" y1="17" x2="14" y2="17"/>
                      </svg>
                    </button>

                    {filterDropdownOpen && (
                      <>
                        <div
                          className="fixed inset-0 z-[10019]"
                          onClick={() => setFilterDropdownOpen(false)}
                        />
                        <div className="absolute right-0 top-12 w-48 bg-surface border border-line-strong rounded-lg shadow-xl overflow-hidden z-[10020] animate-scale-in">
                        <button
                          onClick={() => { setCategoryFilter('ALL'); setFilterDropdownOpen(false); }}
                          className={`w-full min-h-11 px-4 text-left text-sm font-medium flex items-center justify-between cursor-pointer ${
                            categoryFilter === 'ALL' ? 'text-ink bg-primary' : 'text-fg hover:bg-surface-raised'
                          }`}
                        >
                          <span>All categories</span>
                          {categoryFilter === 'ALL' && <CheckCircle2 className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => { setCategoryFilter('DUE'); setFilterDropdownOpen(false); }}
                          className={`w-full min-h-11 px-4 text-left text-sm font-medium flex items-center justify-between cursor-pointer ${
                            categoryFilter === 'DUE' ? 'text-ink bg-primary' : 'text-fg hover:bg-surface-raised'
                          }`}
                        >
                          <span>Due only</span>
                          {categoryFilter === 'DUE' && <CheckCircle2 className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => { setCategoryFilter('REPAY'); setFilterDropdownOpen(false); }}
                          className={`w-full min-h-11 px-4 text-left text-sm font-medium flex items-center justify-between cursor-pointer ${
                            categoryFilter === 'REPAY' ? 'text-ink bg-primary' : 'text-fg hover:bg-surface-raised'
                          }`}
                        >
                          <span>Repay only</span>
                          {categoryFilter === 'REPAY' && <CheckCircle2 className="w-4 h-4" />}
                        </button>
                      </div>
                    </>
                  )}
                  </div>
                </div>

                {/* ── Expandable Categories Hierarchical Tree (Exact Image 5 Design) ── */}
                <div className="w-full">
                  <ExpandableCategoriesTree
                    searchQuery={categorySearch}
                    filter={categoryFilter}
                    realAccountBalance={totalBalanceRupees}
                    month={viewMonth}
                    onNavigateToAllocations={(targetTab) => {
                      openSettingsAllocations(targetTab);
                    }}
                    onPayDue={(amount, catName) => {
                      setTxType('EXPENSE');
                      setTxAmount(amount.toString());
                      setTxMerchant(catName);
                      setSelectedCategoryName(catName);
                      if (accounts.length > 0) setTxAccountId(accounts[0].id);
                      setShowAddTxModal(true);
                    }}
                    onSpendCategory={(catId, catName) => {
                      setTxType('EXPENSE');
                      setTxAmount('');
                      setTxMerchant('');
                      setTxReferenceId(catId);
                      setSelectedCategoryName(catName);
                      if (accounts.length > 0) setTxAccountId(accounts[0].id);
                      setShowAddTxModal(true);
                    }}
                  />
                </div>

              </div>
            )}

            {/* ═══ TAB: ACCOUNTS ════════════════════════════════════════ */}
            {activeTab === 'accounts' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-heading font-semibold text-fg">Money Sources</h2>
                    <p className="text-sage text-sm mt-0.5">{accounts.length} account{accounts.length !== 1 ? 's' : ''} connected</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        setTxType('TRANSFER_OUT');
                        setTxAmount('');
                        if (accounts.length > 0) { setTxAccountId(accounts[0].id); setTxToAccountId(accounts[1]?.id || accounts[0].id); }
                        setShowAddTxModal(true);
                      }}
                      className="btn btn-outline btn-sm"
                    >
                      <ArrowRightLeft className="w-4 h-4" />
                      Transfer
                    </button>
                    <button
                      data-guide-target="add-account"
                      onClick={() => { setAcctName(''); setShowAddAcctModal(true); }}
                      className="btn btn-primary btn-sm"
                    >
                      <Plus className="w-4 h-4" />
                      Add Account
                    </button>
                  </div>
                </div>

                {/* Total across accounts */}
                <div className="card px-5 py-4 flex items-center justify-between">
                  <p className="text-sm text-sage">Total Balance (All Accounts)</p>
                  <p className="font-brand font-semibold text-2xl text-fg num-display">
                    ₹{formatPaiseToRupees(netWorth)}
                  </p>
                </div>

                {/* Account cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {accounts.map((acct) => {
                    const bal = balances.get(acct.id);
                    const display = bal ? formatPaiseToRupees(bal.clearedBalance) : '0.00';
                    const iconClass = ACCOUNT_ICON_BG[acct.type] || 'bg-primary/10 text-brand';
                    const AcctIcon = acct.type === 'credit' ? CreditCard : acct.type === 'investment' ? Activity : Wallet;
                    return (
                      <div
                        key={acct.id}
                        className="relative card card-lift p-5 overflow-hidden"
                      >
                        <div className="flex items-start justify-between mb-6">
                          <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${iconClass}`}>
                            <AcctIcon className="w-4 h-4" />
                          </div>
                          <span className="eyebrow bg-surface-raised px-2 py-0.5 rounded-md">
                            {acct.currency}
                          </span>
                        </div>

                        <div>
                          <p className="eyebrow mb-1">{acct.type}</p>
                          <p className="font-semibold text-sage text-sm mb-2">{acct.name}</p>
                          <p className="font-brand font-semibold text-2xl text-fg num-display">₹{display}</p>
                        </div>
                      </div>
                    );
                  })}

                  {/* Add account placeholder */}
                  <button
                    data-guide-target="add-account"
                    onClick={() => { setAcctName(''); setShowAddAcctModal(true); }}
                    className="rounded-xl border border-dashed border-line-strong hover:border-primary bg-transparent hover:bg-primary/10 text-sage hover:text-brand flex flex-col items-center justify-center gap-2 p-8 transition-colors min-h-[160px] cursor-pointer"
                  >
                    <Plus className="w-6 h-6" />
                    <span className="text-sm font-medium">Add Account</span>
                  </button>
                </div>
              </div>
            )}

            {/* ═══ TAB: BUDGET ══════════════════════════════════════════ */}
            {activeTab === 'budget' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-heading font-semibold text-fg">Budget Categories</h2>
                    <p className="text-sage text-sm mt-0.5">Nested allocation tree · {monthLabel}</p>
                  </div>
                </div>

                <div className="card overflow-hidden">
                  {/* Table header */}
                  <div className="eyebrow grid grid-cols-12 gap-2 px-5 py-3 border-b border-line">
                    <div className="col-span-5">Category</div>
                    <div className="col-span-2 text-right">Assigned</div>
                    <div className="col-span-2 text-right">Spent</div>
                    <div className="col-span-2 text-right">Available</div>
                    <div className="col-span-1 text-center">—</div>
                  </div>

                  <div className="divide-y divide-line/30">
                    {budgetTree.map(node => (
                      <CategoryRow
                        key={node.id}
                        node={node}
                        depth={0}
                        expandedCategories={expandedCategories}
                        toggleCategory={toggleCategory}
                        onEditAllocation={(id, amount) => updateAllocation(id, amount)}
                        onTriggerRecovery={(id, deficit) => setShowRecoveryModal({ categoryId: id, name: node.name, deficit })}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ═══ TAB: HISTORY (Figma "History 2.0", in the new brand) ═══════════════ */}
            {activeTab === 'transactions' && (() => {
              // Same month as Home; optional account filter.
              const monthOps = ledger
                .filter(op => inViewMonth(op))
                .filter(op => !historyAccountFilter || op.accountId === historyAccountFilter || op.toAccountId === historyAccountFilter)
                .filter(op => op.type !== 'ADJUSTMENT')
                .sort((a, b) => opTime(b.date) - opTime(a.date));

              const sumOf = (type: string) => Number(monthOps.filter(op => op.type === type).reduce((s, op) => s + op.amount, 0n)) / 100;
              const incomeIn = sumOf('INCOME');
              const spentIn = sumOf('EXPENSE');

              // Group by day: "Today", "Yesterday", or the date.
              const dayKey = (d: Date | string | number) => new Date(d).toDateString();
              const today = new Date().toDateString();
              const yesterday = new Date(Date.now() - 86400000).toDateString();
              const groups: Array<{ label: string; ops: typeof monthOps }> = [];
              for (const op of monthOps) {
                const k = dayKey(op.date);
                const label = k === today ? 'Today' : k === yesterday ? 'Yesterday' : new Date(op.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
                const last = groups[groups.length - 1];
                if (last && last.label === label) last.ops.push(op);
                else groups.push({ label, ops: [op] });
              }

              const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

              return (
              <div className="space-y-4">
                <h1 className="text-title font-bold text-fg">History</h1>

                {/* Month picker (shared with Home) + account filter */}
                <div className="flex items-center gap-2">
                  <MonthSelect value={viewMonth} options={viewMonthOptions} onChange={setViewMonth} />
                  {accounts.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none min-w-0">
                      {[{ id: null as string | null, name: 'All' }, ...accounts.map(a => ({ id: a.id as string | null, name: a.name }))].map(a => (
                        <button
                          key={a.id ?? 'all'}
                          type="button"
                          onClick={() => setHistoryAccountFilter(a.id)}
                          className={`h-10 px-3.5 rounded-lg text-label font-medium shrink-0 cursor-pointer transition-colors border ${
                            historyAccountFilter === a.id
                              ? 'bg-primary border-primary text-ink'
                              : 'bg-surface border-line text-sage hover:text-fg'
                          }`}
                        >
                          {a.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Balance card for the month */}
                <div className="rounded-2xl bg-primary text-ink p-4">
                  <p className="text-label font-medium text-ink/75">Balance · {monthLabel}</p>
                  <div className="mt-2 grid grid-cols-3 divide-x divide-ink/20">
                    {[
                      { label: 'Total', value: rupees(totalBalanceRupees) },
                      { label: 'Income', value: rupees(incomeIn) },
                      { label: 'Expense', value: rupees(spentIn) },
                    ].map((s, i) => (
                      <div key={s.label} className={i === 0 ? 'pr-3' : 'px-3'}>
                        <p className="text-xs font-medium text-ink/75">{s.label}</p>
                        <p className="font-brand text-base font-semibold leading-tight truncate">{s.value}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {groups.length === 0 ? (
                  <div className="card py-14 px-6 flex flex-col items-center text-center gap-2">
                    <History aria-hidden="true" className="w-7 h-7 text-sage-dim" />
                    <p className="text-body font-medium text-fg">Nothing in {monthLabel}</p>
                    <p className="text-label text-sage">Money you add and spends you log show up here.</p>
                  </div>
                ) : (
                  groups.map(group => (
                    <section key={group.label} className="space-y-2">
                      <h2 className="eyebrow px-0.5">{group.label}</h2>
                      {group.ops.map(op => {
                        const acct = accounts.find(a => a.id === op.accountId);
                        const cat = categories.find(c => c.id === op.referenceId);
                        const isIncome = op.type === 'INCOME';
                        const isTransfer = op.type === 'TRANSFER_OUT' || op.type === 'TRANSFER_IN';
                        const isDefault = !!op.referenceId && op.referenceId.toLowerCase().includes('default');
                        const note = (op as { note?: string | null }).note?.trim();
                        const title = isTransfer
                          ? (op.type === 'TRANSFER_OUT' ? 'Moved out' : 'Moved in')
                          : isIncome
                            ? 'Money added'
                            : note || cat?.name || (isDefault ? 'Default Category' : 'Spend');
                        // Spends paid to someone show the category underneath; money in shows its note.
                        const sub = [
                          isTransfer
                            ? [note && note !== 'Transfer' ? note : null, acct?.name].filter(Boolean).join(' · ')
                            : isIncome
                            ? (note || (isDefault ? 'Default Category' : 'Split across categories'))
                            : note ? (cat?.name || (isDefault ? 'Default Category' : acct?.name)) : acct?.name,
                          new Date(op.date).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
                        ].filter(Boolean).join(' · ');
                        return (
                          <div key={op.id} className="card min-h-[60px] px-4 py-3 flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-body font-medium text-fg truncate">{title}</p>
                              <p className="text-xs text-sage truncate">{sub}</p>
                            </div>
                            <p className={`font-brand text-base font-semibold shrink-0 ${isIncome ? 'text-brand' : 'text-fg'}`}>
                              {isIncome ? '+' : ''}{rupees(Number(op.amount) / 100)}
                            </p>
                          </div>
                        );
                      })}
                    </section>
                  ))
                )}
              </div>
              );
            })()}

            {/* ═══ TAB: GOALS ═══════════════════════════════════════════ */}
            {activeTab === 'goals' && (
              <div className="space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-heading font-semibold text-fg">Savings Goals</h2>
                    <p className="text-sage text-sm mt-0.5">{goalsProgress.length} active goals</p>
                  </div>
                  <button
                    onClick={() => { setGoalName(''); setGoalTarget(''); setGoalMonthly(''); setGoalDate(''); setShowAddGoalModal(true); }}
                    className="btn btn-primary btn-sm"
                  >
                    <Plus className="w-4 h-4" />
                    New Goal
                  </button>
                </div>

                {goalsProgress.length === 0 ? (
                  <div className="card flex flex-col items-center justify-center py-20 gap-4">
                    <div className="w-14 h-14 rounded-xl bg-primary/15 flex items-center justify-center">
                      <Target className="w-7 h-7 text-brand" />
                    </div>
                    <div className="text-center">
                      <p className="font-semibold text-fg">No goals yet</p>
                      <p className="text-sage-dim text-sm mt-1">Create your first savings goal to get started</p>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {goalsProgress.map((g, idx) => {
                      const pct = g.progress.progressPercent;
                      const color = CATEGORY_COLORS[idx % CATEGORY_COLORS.length];
                      const isOnTrack = pct >= 50;
                      return (
                        <div key={g.id} className="card card-lift overflow-hidden">
                          {/* Goal top bar */}
                          <div className="h-1 w-full" style={{ background: color }} />

                          <div className="p-5 space-y-5">
                            {/* Header */}
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex-1">
                                <h3 className="font-display font-semibold text-base text-fg">{g.name}</h3>
                                <p className="text-2xs text-sage-dim mt-1">
                                  {g.targetDate ? `Deadline: ${fmtDate(g.targetDate)}` : 'No deadline set'}
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <span
                                  className="text-sm font-semibold num-display px-3 py-1 rounded-lg"
                                  style={{ color, background: color + '18' }}
                                >
                                  {pct.toFixed(1)}%
                                </span>
                              </div>
                            </div>

                            {/* Arc progress (CSS) */}
                            <div className="flex items-center gap-5">
                              <SvgArc pct={pct} color={color} size={72} />
                              <div className="flex-1 space-y-2">
                                <div className="flex justify-between text-xs">
                                  <span className="text-sage-dim">Saved</span>
                                  <span className="text-fg font-semibold num-display">₹{formatPaiseToRupees(g.currentAmount)}</span>
                                </div>
                                <div className="flex justify-between text-xs">
                                  <span className="text-sage-dim">Target</span>
                                  <span className="text-fg font-semibold num-display">₹{formatPaiseToRupees(g.targetAmount)}</span>
                                </div>
                                <div className="flex justify-between text-xs">
                                  <span className="text-sage-dim">ETA</span>
                                  <span className="text-fg font-semibold">{g.progress.monthsToTarget} months</span>
                                </div>
                              </div>
                            </div>

                            {/* Progress bar */}
                            <ProgressBar pct={pct} variant={isOnTrack ? 'success' : 'primary'} height={5} />

                            {/* Recommendation */}
                            <div className="flex items-start gap-2 bg-canvas rounded-lg px-3.5 py-2.5">
                              <Info className="w-3.5 h-3.5 text-brand mt-0.5 shrink-0" />
                              <p className="text-2xs text-sage leading-relaxed">
                                <span className="text-fg font-semibold">₹{formatPaiseToRupees(g.monthlyContribution)}/mo</span> committed ·
                                Recommended: <span className="text-brand font-semibold">₹{g.progress.recommendedMonthlyContribution ? formatPaiseToRupees(g.progress.recommendedMonthlyContribution) : '0'}/mo</span>
                              </p>
                            </div>

                            {/* Contribute */}
                            <button
                              onClick={() => {
                                setTxType('EXPENSE');
                                setTxAmount('');
                                setTxMerchant('Saving Contribution');
                                if (accounts.length > 0) setTxAccountId(accounts[0].id);
                                setTxReferenceId(g.id);
                                setShowAddTxModal(true);
                              }}
                              className="btn btn-outline w-full"
                            >
                              Contribute Funds
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* ═══ TAB: REPORTS ══════════════════════════════════════════ */}
            {activeTab === 'reports' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-heading font-semibold text-fg">Analytics</h2>
                  <p className="text-sage text-sm mt-0.5">Spending insights for {monthLabel}</p>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Category breakdown */}
                  <div className="card overflow-hidden">
                    <div className="px-5 py-4 border-b border-line">
                      <p className="font-display font-semibold text-fg text-base">Category breakdown</p>
                      <p className="text-2xs text-sage-dim mt-0.5">Where money is going this month</p>
                    </div>
                    <div className="p-5 space-y-4">
                      {spendingSummary.byCategory.length === 0 ? (
                        <div className="flex items-center justify-center py-10 text-sage-dim text-sm">No spending recorded</div>
                      ) : (
                        spendingSummary.byCategory.map((item, i) => (
                          <div key={item.categoryId} className="space-y-1.5">
                            <div className="flex justify-between items-baseline text-xs">
                              <span className="font-semibold text-fg">{item.categoryName}</span>
                              <div className="flex items-center gap-2">
                                <span className="text-sage-dim">{item.percentage.toFixed(1)}%</span>
                                <span className="text-sage font-medium num-display">₹{formatPaiseToRupees(item.amount)}</span>
                              </div>
                            </div>
                            <div className="w-full bg-surface-raised rounded-full overflow-hidden h-2">
                              <div
                                className="h-full rounded-full transition-all duration-700"
                                style={{
                                  width: `${item.percentage}%`,
                                  background: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
                                }}
                              />
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Cash flow */}
                  <div className="card overflow-hidden">
                    <div className="px-5 py-4 border-b border-line">
                      <p className="font-display font-semibold text-fg text-base">Cash flow history</p>
                      <p className="text-2xs text-sage-dim mt-0.5">Monthly income vs. expenses</p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="eyebrow border-b border-line">
                            <th className="text-left px-5 py-3">Month</th>
                            <th className="text-right px-4 py-3">Income</th>
                            <th className="text-right px-5 py-3">Expenses</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line/25">
                          {aggregateMonthlyCashFlow(ledger, 'INR').map(flow => {
                            const net = flow.income - flow.expenses;
                            return (
                              <tr key={flow.monthYear} className="hover:bg-surface-raised/40 transition-all">
                                <td className="px-5 py-3.5 text-fg font-medium">{flow.monthYear}</td>
                                <td className="px-4 py-3.5 text-right text-brand font-bold num-display">
                                  +₹{formatPaiseToRupees(flow.income)}
                                </td>
                                <td className="px-5 py-3.5 text-right">
                                  <div className="flex flex-col items-end">
                                    <span className="text-fg font-bold num-display">₹{formatPaiseToRupees(flow.expenses)}</span>
                                    {net !== 0n && (
                                      <span className={`text-2xs font-medium num-display ${net > 0n ? 'text-brand' : 'text-danger'}`}>
                                        {net > 0n ? '+' : ''}₹{formatPaiseToRupees(net)}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                          {aggregateMonthlyCashFlow(ledger, 'INR').length === 0 && (
                            <tr>
                              <td colSpan={3} className="px-5 py-10 text-center text-sage-dim text-sm">No data yet</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Budget health summary */}
                <div className="card p-5">
                  <p className="font-display font-semibold text-fg text-base mb-4">Budget health</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                      { label: 'Total Spent', value: `₹${formatPaiseToRupees(budgetHealth.totalSpent)}`, color: 'text-fg' },
                      { label: 'Variance', value: `₹${formatPaiseToRupees(budgetHealth.variance)}`, color: budgetHealth.variance >= 0n ? 'text-brand' : 'text-danger' },
                      { label: 'Burn Rate', value: `${budgetHealth.burnRatePercent.toFixed(1)}%`, color: budgetHealth.status === 'healthy' ? 'text-brand' : budgetHealth.status === 'warning' ? 'text-alert' : 'text-danger' },
                      { label: 'Status', value: budgetHealth.status.charAt(0).toUpperCase() + budgetHealth.status.slice(1), color: budgetHealth.status === 'healthy' ? 'text-brand' : budgetHealth.status === 'warning' ? 'text-alert' : 'text-danger' },
                    ].map(item => (
                      <div key={item.label} className="bg-canvas rounded-lg p-4">
                        <p className="eyebrow mb-2">{item.label}</p>
                        <p className={`font-brand font-semibold text-xl num-display ${item.color}`}>{item.value}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ═══ TAB: PROFILE & SETTINGS (FIGMA DESIGN) ══════════════ */}
            {activeTab === 'settings' && (
              <ProfileSection
                onAddCategory={() => {
                  setCategoryNameInput('');
                  setShowAddCategoryModal(true);
                }}
              />
            )}

          </div>
        </main>

        {/* ── Bottom navigation (Figma "Navigation bar"): active tab = green pill with icon + label, others icon only ── */}
        {(() => {
          const items = [
            { id: 'transactions', label: 'History', Icon: History, go: () => setActiveTab('transactions') },
            { id: 'dashboard', label: 'Home', Icon: HomeIcon, go: () => setActiveTab('dashboard') },
            { id: 'settings', label: 'Settings', Icon: Settings, go: () => { setSettingsSubView('overview'); setActiveTab('settings'); } },
          ] as const;
          const current = activeTab === 'transactions' || activeTab === 'settings' ? activeTab : 'dashboard';

          return (
            <nav
              aria-label="Main"
              className="md:hidden app-bottom-nav px-5 pt-2"
            >
              <div className="grid grid-cols-3 items-center gap-2">
                {items.map(({ id, label, Icon, go }) => {
                  const active = current === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={go}
                      aria-label={label}
                      aria-current={active ? 'page' : undefined}
                      style={{ WebkitTapHighlightColor: 'transparent' }}
                      className="flex items-center justify-center rounded-xl cursor-pointer select-none"
                    >
                      <span
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl transition-all duration-200 ${
                          active
                            ? 'w-full max-w-[104px] h-14 bg-primary text-ink'
                            : 'w-14 h-14 text-sage hover:text-fg'
                        }`}
                      >
                        <Icon aria-hidden="true" className="w-[22px] h-[22px] shrink-0" strokeWidth={active ? 2.25 : 2} />
                        {active && <span className="font-brand text-xs font-semibold leading-none">{label}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            </nav>
          );
        })()}
      </div>

      {/* ═══ MODALS ═══════════════════════════════════════════════════════ */}

      {/* Add Transaction */}
      {showAddTxModal && (() => {
        const selectedAcc = accounts.find(a => a.id === txAccountId) || accounts[0];

        // Same numbers as the Home category cards (shared helper), so the popup and Home always agree.
        const money = categoryMoney(categories, ledger, new Set(accounts.map(a => a.id)));
        const wantsDefault = isDefaultRef(txReferenceId) || selectedCategoryName === 'Default Category';
        const accountCategoryFunds = [
          ...(wantsDefault || money.defaultAvailable > 0
            ? [{ id: 'cat-default-buffer', name: 'Default Category', available: Math.max(0, money.defaultAvailable) }]
            : []),
          ...categories
            .filter(c => !isDefaultRef(c.id) && !c.name.toLowerCase().includes('default'))
            .map(c => ({ id: c.id, name: c.name, available: Math.max(0, money.byId.get(c.id)?.available ?? 0) })),
        ];

        const targetCat = (wantsDefault ? accountCategoryFunds.find(c => c.id === 'cat-default-buffer') : null)
          || accountCategoryFunds.find(c => c.id === txReferenceId)
          || (selectedCategoryName ? accountCategoryFunds.find(c => c.name.toLowerCase() === selectedCategoryName.toLowerCase()) : null)
          || accountCategoryFunds[0];
        const targetAvail = targetCat ? targetCat.available : 0;
        // Accept "1,000" or "₹1000"; ignore anything that isn't a positive number.
        const enteredAmt = parseAmount(txAmount);
        const deficit = txType === 'EXPENSE' && enteredAmt > 0 ? Math.max(0, Math.round((enteredAmt - targetAvail) * 100) / 100) : 0;
        const surplusCategories = accountCategoryFunds.filter(c => c.id !== targetCat?.id && c.available > 0);
        const activeBorrowSourceId = borrowSourceCatId || (surplusCategories[0]?.id || '');
        const activeBorrowSourceCat = surplusCategories.find(c => c.id === activeBorrowSourceId) || surplusCategories[0];
        // Can't cover the gap if no other category has enough money for it.
        const isBlockedByZeroBalance = txType === 'EXPENSE' && deficit > 0 && (!activeBorrowSourceCat || activeBorrowSourceCat.available < deficit);

        // Transfers: must go to a different account, and can't move more than the source account has.
        const fromBalance = Number(
          ledger
            .filter(l => l.accountId === txAccountId)
            .reduce((sum, l) => sum + (l.type === 'INCOME' || l.type === 'TRANSFER_IN' ? l.amount : l.type === 'EXPENSE' || l.type === 'TRANSFER_OUT' ? -l.amount : 0n), 0n)
        ) / 100;
        const transferProblem = txType !== 'TRANSFER_OUT' ? null
          : !txToAccountId || txToAccountId === txAccountId ? 'Pick a different account to move money to.'
          : enteredAmt > fromBalance ? `That account only has ₹${fromBalance.toLocaleString('en-IN')}.`
          : null;

        return (
          <Modal
            title={txType === 'INCOME' ? 'Add money' : selectedCategoryName ? `Spend · ${selectedCategoryName}` : 'New entry'}
            onClose={() => {
              setShowAddTxModal(false);
              setSelectedCategoryName(null);
              setBorrowSourceCatId('');
            }}
            icon={<Plus className="w-4 h-4" />}
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (isBlockedByZeroBalance || transferProblem) return;
                if (!(enteredAmt > 0)) return;
                if (txAccountId) {
                  // Money added here goes to the Default Category ("General Funds" in this form).
                  const catRef = txType === 'INCOME' ? 'cat-default-buffer' : (targetCat?.id || txReferenceId || '');
                  try {
                  if (txType === 'EXPENSE' && deficit > 0 && activeBorrowSourceCat && targetCat) {
                    await borrowFromCategory(
                      activeBorrowSourceCat.id,
                      targetCat.id,
                      BigInt(Math.round(Math.min(deficit, activeBorrowSourceCat.available) * 100)),
                      txAccountId
                    );
                  }
                  await addTransaction(
                    txAccountId,
                    txType,
                    BigInt(Math.round(enteredAmt * 100)),
                    'INR',
                    catRef,
                    txMerchant || undefined,
                    txType === 'TRANSFER_OUT' ? txToAccountId : null
                  );
                  setShowAddTxModal(false);
                  setSelectedCategoryName(null);
                  setBorrowSourceCatId('');
                  } catch (err) {
                    console.error('Could not save entry', err);
                  }
                }
              }}
              className="space-y-4"
            >
              {/* Type selector (Only when adding general transaction; hidden when directly spending on a category) */}
              {!selectedCategoryName && (
                <div className="flex rounded-lg bg-canvas border border-line p-1 gap-1">
                  {(['EXPENSE', 'INCOME', 'TRANSFER_OUT'] as const).map(type => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => setTxType(type)}
                      className={`flex-1 min-h-10 text-label font-semibold rounded-md transition-colors cursor-pointer ${
                        txType === type
                          ? 'bg-primary text-ink'
                          : 'text-sage hover:text-fg hover:bg-surface-raised'
                      }`}
                    >
                      {type === 'TRANSFER_OUT' ? 'Transfer' : type === 'INCOME' ? 'Income' : 'Expense'}
                    </button>
                  ))}
                </div>
              )}

              <Field label="Amount (₹)">
                <input
                  type="text"
                  required
                  value={txAmount}
                  onChange={e => setTxAmount(e.target.value)}
                  placeholder="500.00"
                  className={inputCls}
                />
              </Field>

              <Field label={txType === 'INCOME' ? 'Into account' : 'From account'}>
                {accounts.length <= 1 ? (
                  <div className={staticFieldCls}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Wallet className="w-4 h-4 text-brand shrink-0" />
                      <span className="truncate">{accounts[0]?.name || 'Primary Account'}</span>
                    </div>
                    <span className="font-brand text-label text-brand font-medium shrink-0">
                      ₹{formatPaiseToRupees(balances.get(accounts[0]?.id || '')?.clearedBalance || 0n)}
                    </span>
                  </div>
                ) : (
                  <div className="relative">
                    <select
                      required
                      value={txAccountId}
                      onChange={e => setTxAccountId(e.target.value)}
                      className={selectCls}
                    >
                      <option value="" disabled className="bg-surface text-sage">Select account</option>
                      {accounts.map(a => (
                        <option key={a.id} value={a.id} className="bg-surface text-fg">
                          {a.name} (₹{formatPaiseToRupees(balances.get(a.id)?.clearedBalance || 0n)})
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-sage pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                )}
              </Field>

              {txType === 'TRANSFER_OUT' ? (
                <Field label="To account">
                  <div className="relative">
                    <select
                      required
                      value={txToAccountId}
                      onChange={e => setTxToAccountId(e.target.value)}
                      className={selectCls}
                    >
                      <option value="" disabled className="bg-surface text-sage">Select destination</option>
                      {accounts.filter(a => a.id !== txAccountId).map(a => (
                        <option key={a.id} value={a.id} className="bg-surface text-fg">{a.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-sage pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                  {transferProblem && (enteredAmt > 0 || txToAccountId === txAccountId) && (
                    <p className="mt-1.5 text-xs text-accent">{transferProblem}</p>
                  )}
                </Field>
              ) : txType === 'INCOME' ? (
                <Field label="Destination">
                  <div className={staticFieldCls}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-primary shrink-0" />
                      <span className="truncate">Default Category</span>
                    </div>
                    <span className="text-2xs font-medium px-2 py-0.5 rounded-md text-brand bg-primary/15 shrink-0">
                      Ready to split
                    </span>
                  </div>
                </Field>
              ) : selectedCategoryName ? (
                <Field label="Category">
                  <div className={staticFieldCls}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-primary shrink-0" />
                      <span className="truncate">{selectedCategoryName}</span>
                    </div>
                    <span className={`font-brand text-2xs font-medium px-2 py-0.5 rounded-md shrink-0 ${
                      targetAvail > 0
                        ? 'text-brand bg-primary/15'
                        : 'text-alert bg-accent/15'
                    }`}>
                      {targetAvail > 0
                        ? `₹${targetAvail.toLocaleString('en-IN')} available`
                        : 'Nothing left'}
                    </span>
                  </div>
                </Field>
              ) : (
                <Field label="Category">
                  <div className="relative">
                    <select
                      required
                      value={txReferenceId}
                      onChange={e => setTxReferenceId(e.target.value)}
                      className={selectCls}
                    >
                      <option value="" disabled className="bg-surface text-sage">Select category</option>
                      {accountCategoryFunds.map(c => (
                        <option key={c.id} value={c.id} className="bg-surface text-fg">
                          📂 {c.name} (₹{c.available.toLocaleString('en-IN')} in {selectedAcc?.name || 'Account'})
                        </option>
                      ))}
                      {goals.map(g => (
                        <option key={g.id} value={g.id} className="bg-surface text-fg">
                          🎯 {g.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-sage pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                </Field>
              )}

              {/* Borrow Option / Zero Balance Safeguard Banner */}
              {txType === 'EXPENSE' && enteredAmt > 0 && deficit > 0 && (
                surplusCategories.length > 0 ? (
                  <div className="bg-accent/10 border border-accent/30 rounded-lg p-3 space-y-3">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-alert shrink-0 mt-0.5" />
                      <div>
                        <p className="text-label font-semibold text-alert">
                          Short by ₹{deficit.toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs text-sage mt-0.5">
                          {targetCat?.name || 'This category'} has ₹{targetAvail.toLocaleString('en-IN')}. Borrow the rest from another category:
                        </p>
                        {activeBorrowSourceCat && activeBorrowSourceCat.available < deficit && (
                          <p className="text-xs text-alert mt-1">
                            {activeBorrowSourceCat.name} only has ₹{activeBorrowSourceCat.available.toLocaleString('en-IN')} — pick another, or add money first.
                          </p>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="field-label mb-1.5">Borrow from</label>
                      <div className="relative">
                        <select
                          value={activeBorrowSourceId}
                          onChange={e => setBorrowSourceCatId(e.target.value)}
                          className={selectCls}
                        >
                          {surplusCategories.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.name} (₹{c.available.toLocaleString('en-IN')} available)
                            </option>
                          ))}
                        </select>
                        <ChevronDown className="w-4 h-4 text-sage pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="bg-danger/10 border border-danger/30 rounded-lg p-3 space-y-3">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                      <div>
                        <p className="text-label font-semibold text-danger">
                          Not enough money
                        </p>
                        <p className="text-xs text-sage mt-0.5">
                          No other category has money to borrow from. Add money first.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAddTxModal(false);
                        setSelectedCategoryName(null);
                        setSettingsSubView('overview');
                        setActiveTab('settings');
                      }}
                      className="btn btn-outline btn-sm w-full"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add money</span>
                    </button>
                  </div>
                )
              )}

              <Field label="Paid to (optional)">
                <input
                  type="text"
                  value={txMerchant}
                  onChange={e => setTxMerchant(e.target.value)}
                  placeholder="Shop or person, e.g. Swiggy"
                  className={inputCls}
                />
              </Field>

              <div className="flex gap-3 pt-1">
                <SecondaryBtn
                  type="button"
                  onClick={() => {
                    setShowAddTxModal(false);
                    setSelectedCategoryName(null);
                    setBorrowSourceCatId('');
                  }}
                >
                  Cancel
                </SecondaryBtn>

                {isBlockedByZeroBalance || transferProblem ? (
                  <button
                    type="button"
                    disabled
                    title={transferProblem ?? undefined}
                    className="btn btn-outline flex-1"
                  >
                    {transferProblem ? 'Check transfer' : 'Not enough money'}
                  </button>
                ) : (
                  <PrimaryBtn type="submit">
                    {txType === 'INCOME'
                      ? 'Add money'
                      : deficit > 0 && activeBorrowSourceCat
                      ? `Borrow ₹${deficit.toLocaleString('en-IN')} & save`
                      : 'Save'}
                  </PrimaryBtn>
                )}
              </div>
            </form>
          </Modal>
        );
      })()}

      {/* Add Account */}
      {showAddAcctModal && (
        <Modal
          title="Add account"
          onClose={() => {
            setShowAddAcctModal(false);
          }}
          icon={<Wallet className="w-4 h-4" />}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (acctName) {
                addAccount(acctName.trim(), acctType, acctCurrency);
                setShowAddAcctModal(false);
              }
            }}
            className="space-y-4"
          >
            {/* Account Name */}
            <Field label="Account name">
              <input
                type="text"
                required
                autoFocus
                data-guide-target="account-name-input"
                value={acctName}
                onChange={e => setAcctName(e.target.value)}
                placeholder="e.g. HDFC Checking, Cash Wallet, Savings…"
                className={inputCls}
              />
            </Field>

            {/* Currency Dropdown (INR, USD, BTC) */}
            <Field label="Currency">
              <CurrencySelect value={acctCurrency} onChange={setAcctCurrency} />
            </Field>

            <div className="flex gap-3 pt-1">
              <SecondaryBtn
                type="button"
                onClick={() => {
                  setShowAddAcctModal(false);
                }}
              >
                Cancel
              </SecondaryBtn>
              <PrimaryBtn
                type="submit"
                data-guide-target="account-submit-btn"
                disabled={!acctName.trim()}
                className="flex-1"
              >
                Create account
              </PrimaryBtn>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Category */}
      {showAddCategoryModal && (
        <Modal title="Add category" onClose={() => setShowAddCategoryModal(false)} icon={<Plus className="w-4 h-4" />}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (categoryNameInput.trim()) {
                await addCategory(categoryNameInput.trim(), 0n);
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('guide:category-created'));
                }
                setShowAddCategoryModal(false);
              }
            }}
            className="space-y-4"
          >
            <Field label="Category name">
              <input
                type="text"
                required
                autoFocus
                data-guide-target="category-name-input"
                value={categoryNameInput}
                onChange={e => setCategoryNameInput(e.target.value)}
                placeholder="Needs, Rent, Groceries, Dining…"
                className={inputCls}
              />
            </Field>
            <div className="flex gap-3 pt-1">
              <SecondaryBtn type="button" onClick={() => setShowAddCategoryModal(false)}>Cancel</SecondaryBtn>
              <PrimaryBtn type="submit" data-guide-target="category-submit-btn">Create category</PrimaryBtn>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Goal */}
      {showAddGoalModal && (
        <Modal title="New savings goal" onClose={() => setShowAddGoalModal(false)} icon={<Target className="w-4 h-4" />}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (goalName && goalTarget && goalMonthly) {
                addGoal(goalName, formatRupeesToPaise(goalTarget), formatRupeesToPaise(goalMonthly), goalDate ? new Date(goalDate) : null, null);
                setShowAddGoalModal(false);
              }
            }}
            className="space-y-4"
          >
            <Field label="Goal name">
              <input type="text" required value={goalName} onChange={e => setGoalName(e.target.value)} placeholder="MacBook Pro, Vacation Fund…" className={inputCls} />
            </Field>
            <Field label="Target amount (₹)">
              <input type="text" required value={goalTarget} onChange={e => setGoalTarget(e.target.value)} placeholder="100000.00" className={inputCls} />
            </Field>
            <Field label="Monthly contribution (₹)">
              <input type="text" required value={goalMonthly} onChange={e => setGoalMonthly(e.target.value)} placeholder="5000.00" className={inputCls} />
            </Field>
            <Field label="Target date (optional)">
              <input type="date" value={goalDate} onChange={e => setGoalDate(e.target.value)} className={inputCls} />
            </Field>
            <div className="flex gap-3 pt-1">
              <SecondaryBtn type="button" onClick={() => setShowAddGoalModal(false)}>Cancel</SecondaryBtn>
              <PrimaryBtn type="submit">Create goal</PrimaryBtn>
            </div>
          </form>
        </Modal>
      )}

      {/* Smart Recovery */}
      {showRecoveryModal && (
        <Modal
          title="Smart Recovery"
          onClose={() => setShowRecoveryModal(null)}
          icon={<AlertTriangle className="w-4 h-4 text-danger" />}
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3 bg-danger/10 border border-danger/30 rounded-lg px-4 py-3">
              <AlertTriangle className="w-4 h-4 text-danger mt-0.5 shrink-0" />
              <p className="text-sm text-sage">
                <span className="text-fg font-semibold">{showRecoveryModal.name}</span> is overspent by{' '}
                <span className="text-danger font-bold num-display">₹{formatPaiseToRupees(showRecoveryModal.deficit)}</span>
              </p>
            </div>

            <div className="space-y-3">
              <p className="eyebrow">Suggested moves</p>
              {(() => {
                // Same balances as the Home cards (budgetAmount is a share, not money).
                const sources: RecoverySource[] = recoverySources(
                  categories, ledger, new Set(accounts.map(a => a.id)), showRecoveryModal.categoryId
                );
                const moves = recommendRecovery(showRecoveryModal.categoryId, showRecoveryModal.deficit, sources);
                if (moves.length === 0) return <p className="text-sm text-sage-dim">No surplus found to borrow from.</p>;
                return (
                  <div className="space-y-2">
                    {moves.map((move, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-3 bg-canvas border border-line rounded-lg min-h-12 px-4 text-sm">
                        <span className="text-sage">Borrow from <span className="text-fg font-semibold">{move.fromCategoryName}</span></span>
                        <span className="text-brand font-semibold num-display">₹{formatPaiseToRupees(move.amount)}</span>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-2 border-t border-line text-sm font-semibold">
                      <span className="text-sage">Total Recovery</span>
                      <span className="text-brand num-display">₹{formatPaiseToRupees(moves.reduce((s, m) => s + m.amount, 0n))}</span>
                    </div>

                    <div className="flex gap-3 pt-3">
                      <SecondaryBtn type="button" onClick={() => setShowRecoveryModal(null)}>Not now</SecondaryBtn>
                      <button
                        type="button"
                        onClick={() => { triggerRecovery(showRecoveryModal.categoryId, showRecoveryModal.deficit); setShowRecoveryModal(null); }}
                        className="btn btn-primary flex-1"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </Modal>
      )}

      {/* Real Interactive Onboarding Guide */}
      <OnboardingFlow
        accountsCount={accounts.length}
        categoriesCount={categories.length}
        totalBalanceRupees={totalBalanceRupees}
        onNavigateTab={(tab) => {
          setActiveTab(tab as TabId);
        }}
        onOpenAddAccount={() => {
          setAcctName('');
          setShowAddAcctModal(true);
        }}
        onOpenSpend={() => {
          setTxType('EXPENSE');
          setTxAmount('');
          setTxMerchant('');
          if (accounts.length > 0) setTxAccountId(accounts[0].id);
          setShowAddTxModal(true);
        }}
        onOpenSettings={() => {
          setActiveTab('settings');
        }}
      />
    </div>
  );
}

// ── SVG Arc Progress Component ────────────────────────────────────────────
function SvgArc({ pct, color, size = 80 }: { pct: number; color: string; size?: number }) {
  const r = (size / 2) - 6;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamp(pct, 0, 100) / 100) * circumference;
  const center = size / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
      <circle cx={center} cy={center} r={r} fill="none" stroke="var(--color-line)" strokeWidth={5} />
      <circle
        cx={center} cy={center} r={r}
        fill="none"
        stroke={color}
        strokeWidth={5}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        transform={`rotate(-90 ${center} ${center})`}
        style={{ transition: 'stroke-dashoffset 1s ease-out' }}
      />
      <text x={center} y={center + 5} textAnchor="middle" fill={color} fontSize="12" fontFamily="var(--font-brand)" fontWeight="600">
        {Math.round(pct)}%
      </text>
    </svg>
  );
}

// ── Category Row (Budget Tree) ─────────────────────────────────────────────
interface CategoryRowProps {
  node: CategoryNode;
  depth: number;
  expandedCategories: Record<string, boolean>;
  toggleCategory: (id: string) => void;
  onEditAllocation: (id: string, amount: bigint) => void;
  onTriggerRecovery: (id: string, deficit: bigint) => void;
}

function CategoryRow({ node, depth, expandedCategories, toggleCategory, onEditAllocation, onTriggerRecovery }: CategoryRowProps) {
  const hasChildren = node.children.length > 0;
  const isExpanded  = !!expandedCategories[node.id];
  const isOverspent = node.totalAvailableAmount < 0n;

  const [isEditing,       setIsEditing]       = useState(false);
  const [allocationInput, setAllocationInput] = useState('');

  const submitEdit = () => {
    try { onEditAllocation(node.id, formatRupeesToPaise(allocationInput)); } catch (err) { console.warn('Invalid input:', err); }
    setIsEditing(false);
  };

  const spentPct = node.budgetAmount > 0n
    ? Math.min(100, Number((node.totalSpentAmount * 100n) / node.budgetAmount))
    : 0;

  return (
    <>
      <div
        className={`grid grid-cols-12 gap-2 px-5 py-3 text-sm items-center hover:bg-surface-raised/40 transition-colors ${depth > 0 ? 'bg-canvas/40' : ''}`}
        style={{ paddingLeft: `${20 + depth * 20}px` }}
      >
        {/* Name column */}
        <div className="col-span-5 flex items-center gap-2 min-w-0">
          {hasChildren ? (
            <button onClick={() => toggleCategory(node.id)} className="text-sage-dim hover:text-fg transition-colors shrink-0 p-0.5">
              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          ) : (
            <span className="w-5 shrink-0" />
          )}
          <div className="min-w-0">
            <span className={`font-semibold truncate block ${depth === 0 ? 'text-fg' : 'text-sage'}`}>{node.name}</span>
            {/* Mini progress bar */}
            {!hasChildren && (
              <div className="w-16 bg-surface-raised rounded-full h-1 mt-1">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${spentPct}%`, background: isOverspent ? 'var(--color-danger)' : 'var(--color-primary)' }}
                />
              </div>
            )}
          </div>
        </div>

        {/* Assigned */}
        <div className="col-span-2 text-right">
          {isEditing ? (
            <input
              type="text"
              autoFocus
              value={allocationInput}
              onChange={e => setAllocationInput(e.target.value)}
              onBlur={submitEdit}
              onKeyDown={e => { if (e.key === 'Enter') submitEdit(); if (e.key === 'Escape') setIsEditing(false); }}
              aria-label={`Share of money for ${node.name}, in percent`}
              className="w-20 bg-surface-raised border border-primary rounded-lg text-right px-2 py-1 text-xs num-display text-fg outline-none"
            />
          ) : (
            <button
              onClick={() => { setAllocationInput(formatPaiseToRupees(node.budgetAmount)); setIsEditing(true); }}
              className="text-sage hover:text-brand hover:underline font-medium num-display text-xs transition-colors"
              title="Edit this category's share (%)"
            >
              {/* Assigned money in rupees; the editable value is the share, stored in basis points (50% = 5000). */}
              ₹{formatPaiseToRupees(node.totalAvailableAmount + node.totalSpentAmount)}
              <span className="ml-1 text-sage-dim">· {formatPaiseToRupees(node.budgetAmount)}%</span>
            </button>
          )}
        </div>

        {/* Spent */}
        <div className="col-span-2 text-right text-sage-dim font-medium num-display text-xs">
          ₹{formatPaiseToRupees(node.totalSpentAmount)}
        </div>

        {/* Available */}
        <div className={`col-span-2 text-right font-bold num-display text-xs ${isOverspent ? 'text-danger' : 'text-brand'}`}>
          {isOverspent ? '-' : ''}₹{formatPaiseToRupees(isOverspent ? -node.totalAvailableAmount : node.totalAvailableAmount)}
        </div>

        {/* Recovery */}
        <div className="col-span-1 flex justify-center">
          {isOverspent ? (
            <button
              onClick={() => onTriggerRecovery(node.id, -node.totalAvailableAmount)}
              className="text-danger bg-danger/10 hover:bg-danger/20 px-2.5 py-1 rounded-md text-2xs font-semibold transition-colors cursor-pointer"
              title="Trigger Smart Recovery"
            >
              Fix
            </button>
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-brand/40" />
          )}
        </div>
      </div>

      {/* Children */}
      {hasChildren && isExpanded && (
        <div className="border-l-2 border-line/50 ml-8">
          {node.children.map(child => (
            <CategoryRow
              key={child.id}
              node={child}
              depth={depth + 1}
              expandedCategories={expandedCategories}
              toggleCategory={toggleCategory}
              onEditAllocation={onEditAllocation}
              onTriggerRecovery={onTriggerRecovery}
            />
          ))}
        </div>
      )}
    </>
  );
}
