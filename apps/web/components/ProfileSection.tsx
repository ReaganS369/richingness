'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Pencil,
  ChevronRight,
  Plus,
  LogIn,
  LogOut,
  X,
  CheckCircle2,
  Download,
  Upload,
  RotateCcw,
  Loader2,
  Check,
  Shield,
  HelpCircle,
  Layers,
  Zap,
  Trash2,
  Wallet,
  ChevronDown,
  Repeat,
  Sun,
  Moon,
  History,
  AlertTriangle,
  RefreshCw,
  ArrowDownLeft,
  Mail
} from 'lucide-react';
import { useAppStore, authService, IncomeSource, ScheduledSpend } from '../app/store';
import { formatRupeesToPaise } from '@repo/shared';
import { AccountCategoriesScreen, CategoryNodeAllocation } from './AccountCategoriesScreen';
import { CurrencySelect } from './CurrencySelect';
import { HowItWorks } from './HowItWorks';
import { getStorageInfo, requestStoragePersistence, StorageInfo } from '../app/storageService';

// ── Types ───────────────────────────────────────────────────────────────────
export interface UserProfileItem {
  id: string;
  name: string;
  email: string;
  type: 'Personal' | 'Business' | 'Family' | 'Guest';
  tag: string;
  currency: string;
  color: string;
  avatarInitials: string;
  balanceNote: string;
}

export interface SettingCategoryItem {
  id: string;
  name: string;
  percentage: number;
}

export interface SettingAccountItem {
  id: string;
  name: string;
  amount: number;
}

export interface SettingGoalItem {
  id: string;
  name: string;
  targetDate: string;
  percentage: number;
  amountText: string;
}

// ── Default Presets ─────────────────────────────────────────────────────────
const DEFAULT_PROFILES: UserProfileItem[] = [
  {
    id: 'prof-guest',
    name: 'Personal Budget',
    email: 'Offline Vault · Guest Mode',
    type: 'Guest',
    tag: 'Primary Budget',
    currency: 'INR (₹)',
    color: '#8FAF4C',
    avatarInitials: 'PB',
    balanceNote: 'Active'
  }
];

const BUDGET_TEMPLATES = [
  {
    id: 'tmpl-503020',
    title: '50/30/20 Rule Budget',
    category: 'Balanced Lifestyle',
    description: '50% Needs (Rent, Food), 30% Wants (Hobbies, Dining), 20% Savings (Emergency, Investments).',
    allocations: ['Needs: 50%', 'Wants: 30%', 'Savings: 20%']
  },
  {
    id: 'tmpl-zero-based',
    title: 'Zero-Based Budget',
    category: 'Strict Discipline',
    description: 'Every single rupee is assigned a specific job. Income minus all envelopes equals exactly zero.',
    allocations: ['Fixed Costs: 45%', 'Discretionary: 25%', 'Debt Payoff: 20%', 'Buffer: 10%']
  },
  {
    id: 'tmpl-freelancer',
    title: 'Freelancer Variable Cashflow',
    category: 'Irregular Income',
    description: 'Designed for consultants and creators: built-in tax deduction pool and 3-month expense cushion.',
    allocations: ['Operating Expenses: 35%', 'Tax Buffer: 25%', 'Owner Pay: 30%', 'Emergency Fund: 10%']
  },
  {
    id: 'tmpl-fire',
    title: 'FIRE Aggressive Accumulation',
    category: 'Early Retirement',
    description: 'High-velocity wealth building: live frugally on 40% and invest 60% into index funds.',
    allocations: ['Essential Living: 35%', 'Joy Spending: 5%', 'Index Investments: 50%', 'Safety Pool: 10%']
  }
];

export const INCOME_SUGGESTIONS = [
  { label: 'Salary (Full-time)', keywords: 'salary sal job primary ctc full time work monthly company in hand' },
  { label: 'Salary Advance / Bonus', keywords: 'salary bonus advance incentive appraisal performance perk diwali' },
  { label: 'Side Hustle', keywords: 'side hustle gig freelancing second income hobby passive' },
  { label: 'Freelance Project', keywords: 'freelance project client dev design gig upwork fiverr' },
  { label: 'Consulting Retainer', keywords: 'consulting retainer advisory contract monthly professional fee' },
  { label: 'Business Revenue', keywords: 'business sales revenue store ecommerce profit invoice client' },
  { label: 'Rental Income', keywords: 'rental rent property house flat tenant lease pg commercial' },
  { label: 'Stock Dividends & Gains', keywords: 'dividend stocks equity shares mutual fund sip profit capital' },
  { label: 'Reimbursement / Claim', keywords: 'reimbursement expense claim refund medical travel food corporate' },
  { label: 'Gift / Family Support', keywords: 'gift family support parents relative transfer pocket money' },
  { label: 'Crypto Yield / Staking', keywords: 'crypto staking yield airdrop bitcoin eth defi rewards' },
  { label: 'Interest Income', keywords: 'interest fd fixed deposit savings bank returns rd post office' },
];

export const POPULAR_INCOME_PILLS = [
  'Salary',
  'Side Hustle',
  'Freelance',
  'Bonus',
  'Rental',
  'Dividends'
];

export const POPULAR_CURRENCIES = [
  { code: 'INR', symbol: '₹', label: 'INR (₹)' },
  { code: 'USD', symbol: '$', label: 'USD ($)' },
  { code: 'BTC', symbol: '₿', label: 'BTC (₿)' },
];

export const MORE_CURRENCIES: { code: string; symbol: string; label: string }[] = [];

// ── SVG Radial Progress Gauge ───────────────────────────────────────────────
function CircularProgress({
  percentage,
  size = 54,
  strokeWidth = 5
}: {
  percentage: number;
  size?: number;
  strokeWidth?: number;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.min(100, Math.max(0, percentage));
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  return (
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke="#28321E"
          strokeWidth={strokeWidth}
          fill="none"
        />
        {clampedPct > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            stroke="#6C8F3C"
            strokeWidth={strokeWidth}
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
            fill="none"
            className="transition-all duration-500 ease-out"
          />
        )}
      </svg>
      <span className="absolute text-2xs font-bold text-fg tabular-nums">
        {percentage}%
      </span>
    </div>
  );
}

import { createPortal } from 'react-dom';

// ── Modal Backdrop Shell ──────────────────────────────────────────────────
function Modal({
  title,
  onClose,
  children
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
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

    // Prevent background scrolling when modal is open
    const prevOverflow = document.body.style.overflow;
    const prevTouchAction = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';
    document.body.classList.add('modal-open');

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.body.hasAttribute('data-guide-step')) {
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // Strictly block touch drag on background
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
      window.removeEventListener('keydown', onKeyDown);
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
        aria-label={title}
        className="bg-surface border border-line border-b-0 sm:border-b rounded-t-3xl sm:rounded-2xl w-full sm:max-w-md text-fg shadow-2xl animate-slide-up sm:animate-scale-in flex flex-col overflow-hidden"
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
        <div className="flex items-start justify-between gap-3 px-5 pt-3 sm:pt-5 pb-2 shrink-0">
          <h3 className="font-display font-semibold text-heading text-fg pt-1">{title}</h3>
          <button
            type="button"
            aria-label="Close"
            disabled={isGuideActive}
            aria-disabled={isGuideActive}
            onClick={isGuideActive ? undefined : () => onCloseRef.current?.()}
            className={`w-10 h-10 -mr-2 shrink-0 rounded-lg flex items-center justify-center transition-colors modal-header-close-btn ${
              isGuideActive
                ? 'opacity-20 cursor-not-allowed pointer-events-none text-sage-dim'
                : 'text-sage hover:bg-surface-raised hover:text-fg cursor-pointer'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {/* Content body */}
        <div className="px-5 pt-3 pb-6 overflow-y-auto overscroll-contain modal-scrollable flex-1">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Main Settings Component ───────────────────────────────────────────────
export function ProfileSection({ onAddCategory }: { onAddCategory?: () => void } = {}) {
  const session = useAppStore(state => state.session);
  const syncStatus = useAppStore(state => state.syncStatus);
  const triggerSyncPass = useAppStore(state => state.triggerSyncPass);
  const updateProfile = useAppStore(state => state.updateProfile);
  const logout = useAppStore(state => state.logout);
  const addGoal = useAppStore(state => state.addGoal);
  const syncCategoryAllocations = useAppStore(state => state.syncCategoryAllocations);
  const exportAllData = useAppStore(state => state.exportAllData);
  const importAllData = useAppStore(state => state.importAllData);
  const accounts = useAppStore(state => state.accounts);
  const addAccount = useAppStore(state => state.addAccount);
  const updateAccountName = useAppStore(state => state.updateAccountName);
  const deleteAccount = useAppStore(state => state.deleteAccount);
  const categories = useAppStore(state => state.categories);
  const ledger = useAppStore(state => state.ledger);
  const goals = useAppStore(state => state.goals);
  const addTransaction = useAppStore(state => state.addTransaction);
  const storeSubView = useAppStore(state => state.settingsSubView);
  const setSettingsSubView = useAppStore(state => state.setSettingsSubView);
  const storeInitialTab = useAppStore(state => state.settingsInitialTab);
  const incomeSources = useAppStore(state => state.incomeSources);
  const scheduledSpends = useAppStore(state => state.scheduledSpends);
  const addIncomeSource = useAppStore(state => state.addIncomeSource);
  const updateIncomeSource = useAppStore(state => state.updateIncomeSource);
  const deleteIncomeSource = useAppStore(state => state.deleteIncomeSource);
  const addScheduledSpend = useAppStore(state => state.addScheduledSpend);
  const deleteScheduledSpend = useAppStore(state => state.deleteScheduledSpend);
  const payScheduledSpendEarly = useAppStore(state => state.payScheduledSpendEarly);
  const depositFromIncomeSource = useAppStore(state => state.depositFromIncomeSource);
  const resetMonthlyExpenses = useAppStore(state => state.resetMonthlyExpenses);
  const resetAccountLedger = useAppStore(state => state.resetAccountLedger);
  const resetAllData = useAppStore(state => state.resetAllData);
  const navigateToAccountHistory = useAppStore(state => state.navigateToAccountHistory);
  const theme = useAppStore(state => state.theme);
  const setTheme = useAppStore(state => state.setTheme);
  const setActiveTab = useAppStore(state => state.setActiveTab);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Storage Persistence Status
  const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);

  useEffect(() => {
    getStorageInfo().then(setStorageInfo);
  }, []);

  const handleRequestStorage = async () => {
    const granted = await requestStoragePersistence();
    const updated = await getStorageInfo();
    setStorageInfo(updated);
    if (granted || updated.isPersisted) {
      showToast('Persistent offline storage granted!');
    } else {
      showToast('Storage permission handled by browser policy.');
    }
  };

  // User custom display name (stored locally for guest / offline mode)
  const [userName, setUserName] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('richingness_user_custom_name_v1') || 'Personal Budget';
    }
    return 'Personal Budget';
  });
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [renameInput, setRenameInput] = useState(userName);

  // Expandable envelope categories state inside account breakdown
  const [expandedEnvelopeNodes, setExpandedEnvelopeNodes] = useState<Record<string, boolean>>({});

  // Hierarchical rules tree
  const hierarchicalTree: CategoryNodeAllocation[] = (() => {
    // If no categories exist in store, do NOT show fake/uncreated categories!
    if (categories.length === 0) {
      return [];
    }
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('richingness_category_allocations_v2');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.globalTree && parsed.globalTree.length > 0) {
            return parsed.globalTree;
          }
        }
      } catch {
        // fallback
      }
    }
    return categories.map(c => ({
      id: c.id,
      name: c.name,
      percentage: Number(c.budgetAmount) / 100 || 0,
      level: 1,
      children: []
    }));
  })();

  // Edit Income Source Modal State (Clickable Income Streams)
  const [editingIncome, setEditingIncome] = useState<IncomeSource | null>(null);
  const [showEditIncomeModal, setShowEditIncomeModal] = useState(false);
  const [editIncName, setEditIncName] = useState('');
  const [editIncAmount, setEditIncAmount] = useState('');
  const [editIncIsRegular, setEditIncIsRegular] = useState(true);
  const [editIncDay, setEditIncDay] = useState('1');
  const [editIncAllocationMode, setEditIncAllocationMode] = useState<'SPREAD' | 'DIRECT_CATEGORY'>('SPREAD');
  const [editIncTargetAccount, setEditIncTargetAccount] = useState<string>('GLOBAL');

  const openEditIncomeModal = (src: IncomeSource) => {
    setEditingIncome(src);
    setEditIncName(src.name);
    setEditIncAmount(src.amount.toString());
    setEditIncIsRegular(src.frequency !== 'ONE_TIME');
    setEditIncDay((src.dayOfMonth || 1).toString());
    setEditIncAllocationMode(src.allocationMode);
    setEditIncTargetAccount(src.targetAccountId || 'GLOBAL');
    setShowEditIncomeModal(true);
  };

  const handleUpdateIncomeSource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingIncome) return;
    const amt = parseFloat(editIncAmount);
    if (isNaN(amt) || amt <= 0) {
      showToast('Please enter a valid amount.');
      return;
    }
    updateIncomeSource(editingIncome.id, {
      name: editIncName.trim() || 'Income Stream',
      amount: amt,
      frequency: editIncIsRegular ? 'MONTHLY' : 'ONE_TIME',
      dayOfMonth: editIncIsRegular ? Math.max(1, Math.min(31, parseInt(editIncDay) || 1)) : undefined,
      allocationMode: editIncAllocationMode,
      targetAccountId: editIncTargetAccount,
    });
    setShowEditIncomeModal(false);
    showToast(`Updated income stream "${editIncName}"!`);
  };

  // ── Profiles System ("This, That, and Those") ────────────────────────────
  const [profiles, setProfiles] = useState<UserProfileItem[]>(DEFAULT_PROFILES);
  const [activeProfileId, setActiveProfileId] = useState<string>('prof-guest');

  const activeProfile = profiles.find(p => p.id === activeProfileId) || profiles[0];
  const isGuestActive = activeProfile.type === 'Guest' || activeProfile.id === 'prof-guest';

  // Toggle tab: 'my-account' vs 'all-categories' (defaults to 'my-account' when going to Settings)
  const [activeSegment, setActiveSegment] = useState<'my-account' | 'all-categories'>(() => {
    if (categories.length === 0 && storeSubView === 'account-categories') {
      return 'all-categories';
    }
    return 'my-account';
  });
  const [subView, setSubView] = useState<'overview' | 'account-categories'>(() => {
    if (storeSubView) return storeSubView;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('screen') === 'allocations' || params.get('view') === 'allocations') {
        return 'account-categories';
      }
    }
    return 'overview';
  });

  useEffect(() => {
    if (storeSubView) {
      setSubView(storeSubView);
      if (storeSubView === 'overview') {
        setActiveSegment('my-account');
      }
    } else {
      setSubView('overview');
      setActiveSegment('my-account');
    }
  }, [storeSubView]);

  const [selectedAccountId, setSelectedAccountId] = useState<string>(accounts[0]?.id || '');

  // Modals
  const [showProfilesModal, setShowProfilesModal] = useState(false);
  const [showAddProfileModal, setShowAddProfileModal] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showProfileEditModal, setShowProfileEditModal] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showAddFundsModal, setShowAddFundsModal] = useState(false);
  const [isSubmittingFunds, setIsSubmittingFunds] = useState(false);
  const [fundsAmount, setFundsAmount] = useState('');
  const [fundsAccountId, setFundsAccountId] = useState(accounts[0]?.id || '');
  const [fundsNote, setFundsNote] = useState('');
  // Start the setup tour again from the welcome screen (used by "Restart Onboarding" and "Replay setup tour").
  const replaySetupTour = () => {
    if (typeof window === 'undefined') return;
    localStorage.removeItem('richingness_onboarding_completed');
    localStorage.removeItem('richingness_live_tour');
    localStorage.removeItem('richingness_tour_step');
    setActiveTab('dashboard');
    window.dispatchEvent(new CustomEvent('richingness:reset-welcome'));
  };

  const [fundsDepositType, setFundsDepositType] = useState<'REGULAR' | 'ONE_TIME'>('ONE_TIME'); // most people first add money they already have; salary can be set up later
  const [fundsAllocationMode, setFundsAllocationMode] = useState<'SPREAD' | 'DEFAULT'>('SPREAD');
  const [fundsAmountMode, setFundsAmountMode] = useState<'MONTHLY' | 'CTC'>('MONTHLY');
  const [fundsCtcInput, setFundsCtcInput] = useState('');
  const [fundsFrequency, setFundsFrequency] = useState<'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY'>('MONTHLY');
  const [fundsDayOfMonth, setFundsDayOfMonth] = useState('1');
  const [fundsSaveAsRecurring, setFundsSaveAsRecurring] = useState(true);
  const [fundsNoteFocused, setFundsNoteFocused] = useState(false);

  // Unsaved changes confirmation dialog state
  const [unsavedWarning, setUnsavedWarning] = useState<{
    isOpen: boolean;
    title?: string;
    message?: string;
    onDiscard: () => void;
  } | null>(null);

  // Cash Flow & Schedules state
  const [showAddIncomeModal, setShowAddIncomeModal] = useState(false);
  const [showAddSpendModal, setShowAddSpendModal] = useState(false);

  // New Income Source form state
  const [newIncName, setNewIncName] = useState('');
  const [newIncAmount, setNewIncAmount] = useState('');
  const [newIncFrequency, setNewIncFrequency] = useState<'ONE_TIME' | 'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY'>('MONTHLY');
  const [newIncDay, setNewIncDay] = useState('1');
  const [newIncTargetAccount, setNewIncTargetAccount] = useState<'GLOBAL' | string>('GLOBAL');
  const [newIncAllocationMode, setNewIncAllocationMode] = useState<'SPREAD' | 'DIRECT_CATEGORY'>('SPREAD');
  const [newIncTargetCategory, setNewIncTargetCategory] = useState('cat-needs');

  // New Scheduled Spend form state
  const [newSpendName, setNewSpendName] = useState('');
  const [newSpendAmount, setNewSpendAmount] = useState('');
  const [newSpendFrequency, setNewSpendFrequency] = useState<'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ONE_TIME'>('MONTHLY');
  const [newSpendDueDay, setNewSpendDueDay] = useState('5');
  const [newSpendAccount, setNewSpendAccount] = useState('');
  const [newSpendCategory, setNewSpendCategory] = useState('cat-needs');

  // Account Unallocated buffers (loaded from localStorage)
  const [unallocatedByAccount, setUnallocatedByAccount] = useState<Record<string, number>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('richingness_unallocated_by_account_v1');
        if (raw) return JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    return {};
  });
  const [showAddGoalModal, setShowAddGoalModal] = useState(false);
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [confirmResetType, setConfirmResetType] = useState<'MONTHLY_EXPENSES' | 'ACCOUNTS' | 'ALL_DATA' | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  // Account Management & Creation Modals
  const [showAddAccountModal, setShowAddAccountModal] = useState(false);
  const [newAccountName, setNewAccountName] = useState('');
  const [newAccountType] = useState<'checking' | 'savings' | 'credit' | 'cash'>('savings');
  const [newAccountCurrency, setNewAccountCurrency] = useState('INR');
  const [showEditAccountModal, setShowEditAccountModal] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState('');
  const [editingAccountName, setEditingAccountName] = useState('');
  const [showAccountOptionsModal, setShowAccountOptionsModal] = useState(false);
  const [showDeleteAccountConfirm, setShowDeleteAccountConfirm] = useState<string | null>(null);

  // Toast feedback
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(null), 3000);
  };

  // Lock background scroll when any modal in Settings is open
  const isAnyProfileModalOpen = Boolean(
    showRenameModal ||
    showEditIncomeModal ||
    showProfilesModal ||
    showAddProfileModal ||
    showAuthModal ||
    showProfileEditModal ||
    showTransferModal ||
    showAddFundsModal ||
    showAddIncomeModal ||
    showAddSpendModal ||
    showAddGoalModal ||
    showTemplatesModal ||
    showPrivacyModal ||
    showHelpModal ||
    showSignOutConfirm ||
    confirmResetType ||
    showAddAccountModal ||
    showEditAccountModal ||
    showAccountOptionsModal ||
    showDeleteAccountConfirm ||
    Boolean(unsavedWarning)
  );

  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (isAnyProfileModalOpen) {
        document.body.classList.add('modal-open');
      } else {
        document.body.classList.remove('modal-open');
      }
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.body.classList.remove('modal-open');
      }
    };
  }, [isAnyProfileModalOpen]);

  useEffect(() => {
    const handleCloseGuideModal = () => {
      setShowAddAccountModal(false);
      setShowAddFundsModal(false);
      setShowEditIncomeModal(false);
      setUnsavedWarning(null);
    };
    window.addEventListener('guide:close-modal', handleCloseGuideModal);
    return () => window.removeEventListener('guide:close-modal', handleCloseGuideModal);
  }, []);

  // Auth Modal State
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'forgot' | 'check_email'>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

  // Profile Edit State
  const [editName, setEditName] = useState(activeProfile.name);
  const [editEmail, setEditEmail] = useState(activeProfile.email);
  const [editType, setEditType] = useState<UserProfileItem['type']>(activeProfile.type);

  // Add Profile State
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileEmail, setNewProfileEmail] = useState('');
  const [newProfileType, setNewProfileType] = useState<UserProfileItem['type']>('Personal');
  const [newProfileCurrency, setNewProfileCurrency] = useState('INR (₹)');

  // Compute Categories list, Accounts list, and Goals dynamically from real store
  const getBalances = useAppStore(state => state.getBalances);
  const balances = getBalances();

  const accountsList: SettingAccountItem[] = accounts.map(a => {
    const bal = balances.get(a.id);
    const amountRupees = bal ? Number((bal.clearedBalance + bal.pendingBalance) / 100n) : 0;
    return {
      id: a.id,
      name: a.name,
      amount: amountRupees,
    };
  });

  // Deduplicate categories by normalized name to guarantee clean UI and accurate percentages
  type CatType = (typeof categories)[number];
  const uniqueCategories = Array.from(
    categories.reduce((map, cat) => {
      const anyCat = cat as unknown as { deletedAt?: Date; isHidden?: boolean };
      if (!anyCat.deletedAt && !anyCat.isHidden) {
        const lower = cat.name.toLowerCase().trim();
        if (!map.has(lower)) {
          map.set(lower, cat);
        }
      }
      return map;
    }, new Map<string, CatType>()).values()
  );

  const totalBudget = uniqueCategories.reduce((sum, c) => sum + (c.budgetAmount || 0n), 0n);
  const categoriesList: SettingCategoryItem[] = uniqueCategories.map(c => {
    const pct = totalBudget > 0n ? Math.round(Number((c.budgetAmount * 100n) / totalBudget)) : 0;
    return {
      id: c.id,
      name: c.name,
      percentage: pct,
    };
  });

  // The income/scheduled-spend forms must point at a real category (they used to default to a
  // made-up 'cat-needs' id, so those entries landed in no category).
  const firstCategoryId = categoriesList[0]?.id ?? 'cat-default-buffer';
  useEffect(() => {
    const valid = (id: string) => id === 'cat-default-buffer' || categoriesList.some(c => c.id === id);
    if (!valid(newIncTargetCategory)) setNewIncTargetCategory(firstCategoryId);
    if (!valid(newSpendCategory)) setNewSpendCategory(firstCategoryId);
  }, [firstCategoryId, newIncTargetCategory, newSpendCategory]);

  const goalsList: SettingGoalItem[] = goals.map(g => {
    const pct = g.targetAmount > 0n ? Number((g.currentAmount * 100n) / g.targetAmount) : 0;
    const targetRupees = Number(g.targetAmount / 100n);
    const currentRupees = Number(g.currentAmount / 100n);
    return {
      id: g.id,
      name: g.name,
      targetDate: g.targetDate ? new Date(g.targetDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : 'No Target',
      percentage: Math.min(100, Math.max(0, pct)),
      amountText: `₹${currentRupees.toLocaleString('en-IN')} / ₹${targetRupees.toLocaleString('en-IN')}`,
    };
  });

  // Transfer Modal State
  const [transferFromId, setTransferFromId] = useState(accounts[0]?.id || '');
  const [transferToId, setTransferToId] = useState(accounts[1]?.id || '');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferPurpose, setTransferPurpose] = useState('');

  // Add Goal Modal State
  const [goalName, setGoalName] = useState('');
  const [goalTargetAmount, setGoalTargetAmount] = useState('');
  const [goalCurrentAmount, setGoalCurrentAmount] = useState('');
  const [goalTargetMonth, setGoalTargetMonth] = useState('December 2027');

  // Handlers
  const handleSelectProfile = (profile: UserProfileItem) => {
    setActiveProfileId(profile.id);
    setEditName(profile.name);
    setEditEmail(profile.email);
    setEditType(profile.type);
    if (profile.type === 'Guest') {
      logout();
    } else {
      updateProfile(profile.name, profile.email);
    }
    setShowProfilesModal(false);
    showToast(`Switched to ${profile.name} (${profile.type})!`);
  };

  const handleAddNewProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;

    const initials = newProfileName
      .split(' ')
      .map(w => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);

    const colors: Record<UserProfileItem['type'], string> = {
      Personal: '#8FAF4C',
      Business: '#243C50',
      Family: '#6E4D26',
      Guest: '#2A2F25'
    };

    const newProfile: UserProfileItem = {
      id: `prof-${Date.now()}`,
      name: newProfileName.trim(),
      email: newProfileEmail.trim() || `${newProfileName.toLowerCase().replace(/\s+/g, '')}@richingness.app`,
      type: newProfileType,
      tag: `${newProfileType} Wallet`,
      currency: newProfileCurrency,
      color: colors[newProfileType] || '#8FAF4C',
      avatarInitials: initials || 'NP',
      balanceNote: '₹0 Active'
    };

    setProfiles(prev => [...prev, newProfile]);
    setActiveProfileId(newProfile.id);
    setShowAddProfileModal(false);
    setShowProfilesModal(false);
    setNewProfileName('');
    setNewProfileEmail('');
    showToast(`Created & switched to profile "${newProfile.name}"!`);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    setAuthInfo(null);
    try {
      if (authMode === 'signin') {
        await authService.signIn(authEmail.trim(), authPassword);
        showToast('Signed in successfully!');
        setShowAuthModal(false);
      } else if (authMode === 'signup') {
        try {
          await authService.signUp(authEmail.trim(), authPassword, authName.trim() || undefined);
          showToast('Account created & signed in!');
          setShowAuthModal(false);
        } catch (signUpErr: unknown) {
          const msg = signUpErr instanceof Error ? signUpErr.message : '';
          if (msg.toLowerCase().includes('email verification required')) {
            setAuthInfo(`We sent a verification link to ${authEmail.trim()}. Please verify your email, then sign in.`);
            setAuthMode('check_email');
          } else {
            throw signUpErr;
          }
        }
      } else if (authMode === 'forgot') {
        const redirectTo = `${window.location.origin}/auth/update-password`;
        await authService.resetPasswordForEmail(authEmail.trim(), redirectTo);
        setAuthInfo(`We sent a password reset link to ${authEmail.trim()}. Check your inbox and spam folder.`);
        setAuthMode('check_email');
      }
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (editName.trim()) {
      setProfiles(prev =>
        prev.map(p =>
          p.id === activeProfileId
            ? { ...p, name: editName.trim(), email: editEmail.trim(), type: editType }
            : p
        )
      );
      updateProfile(editName.trim(), editEmail.trim() || undefined);
      setShowProfileEditModal(false);
      showToast('Profile updated!');
    }
  };

  // Transfer between the user's own accounts: step 1 = form, step 2 = summary (Figma "Transfer Summary").
  const [transferStep, setTransferStep] = useState<'form' | 'summary'>('form');
  const openTransfer = () => {
    const from = accountsList[0]?.id || '';
    setTransferFromId(from);
    setTransferToId(accountsList.find(a => a.id !== from)?.id || '');
    setTransferAmount('');
    setTransferPurpose('');
    setTransferStep('form');
    setShowTransferModal(true);
  };
  const transferFromAcc = accountsList.find(a => a.id === transferFromId);
  const transferToAcc = accountsList.find(a => a.id === transferToId);
  const transferAmt = Number(transferAmount);
  const transferError =
    !transferFromAcc || !transferToAcc ? 'Pick both accounts.'
    : transferFromId === transferToId ? 'Pick two different accounts.'
    : !(transferAmt > 0) ? null
    : transferAmt > transferFromAcc.amount ? `${transferFromAcc.name} only has ₹${transferFromAcc.amount.toLocaleString('en-IN')}.`
    : null;

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (transferError || !(transferAmt > 0)) return;
    if (transferStep === 'form') {
      setTransferStep('summary');
      return;
    }
    await addTransaction(
      transferFromId,
      'TRANSFER_OUT',
      formatRupeesToPaise(transferAmount),
      'INR',
      '',
      transferPurpose.trim() || 'Transfer',
      transferToId
    );
    showToast(`₹${transferAmt.toLocaleString('en-IN')} moved from ${transferFromAcc?.name} to ${transferToAcc?.name}`);
    setShowTransferModal(false);
    setTransferAmount('');
    setTransferPurpose('');
    setTransferStep('form');
  };

  const handleAddGoalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalName.trim() || !goalTargetAmount) return;
    try {
      const targetPaise = formatRupeesToPaise(goalTargetAmount);
      await addGoal(goalName.trim(), targetPaise, 1000000n, new Date('2027-12-31'));
      setShowAddGoalModal(false);
      setGoalName('');
      setGoalTargetAmount('');
      setGoalCurrentAmount('');
      showToast(`Goal "${goalName}" created!`);
    } catch {
      showToast('Failed to create goal.');
    }
  };

  // Apply a template: create/update its categories with the template's shares (e.g. "Needs: 50%").
  const handleApplyTemplate = async (tmpl: typeof BUDGET_TEMPLATES[0]) => {
    const allocations = tmpl.allocations
      .map(line => {
        const m = line.match(/^(.+?):\s*([\d.]+)%$/);
        return m ? { name: m[1].trim(), percentage: Number(m[2]) } : null;
      })
      .filter((a): a is { name: string; percentage: number } => !!a && a.percentage > 0);
    setShowTemplatesModal(false);
    if (allocations.length === 0) return;
    await syncCategoryAllocations(allocations);
    showToast(`"${tmpl.title}" applied — ${allocations.map(a => `${a.name} ${a.percentage}%`).join(', ')}`);
  };

  const handleExportBackup = async () => {
    try {
      const jsonStr = await exportAllData();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `richingness_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Offline backup downloaded successfully!');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = await importAllData(text);
      if (result.success) {
        showToast(`Imported ${result.count} records into offline database!`);
      } else {
        showToast(`Import failed: ${result.error || 'Invalid file format'}`);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to parse file');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResetDefaults = () => {
    setConfirmResetType('ALL_DATA');
  };

  const handleAddFundsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingFunds) return;
    const amt = parseFloat(fundsAmount);
    if (isNaN(amt) || amt <= 0) {
      showToast('Please enter a valid amount');
      return;
    }
    const targetAccId = fundsAccountId || selectedAccountId || accounts[0]?.id;
    if (!targetAccId) {
      showToast('No account found to deposit funds into');
      return;
    }

    setIsSubmittingFunds(true);
    try {
      const finalNote = fundsNote.trim() || (fundsDepositType === 'REGULAR' ? 'Regular Salary / Income' : 'Deposit / Add Funds');

      if (fundsAllocationMode === 'DEFAULT') {
        const nextUnallocated = {
          ...unallocatedByAccount,
          [targetAccId]: (unallocatedByAccount[targetAccId] || 0) + amt
        };
        setUnallocatedByAccount(nextUnallocated);
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem('richingness_unallocated_by_account_v1', JSON.stringify(nextUnallocated));
          } catch {
            // ignore
          }
        }
        await addTransaction(
          targetAccId,
          'INCOME',
          formatRupeesToPaise(fundsAmount),
          'INR',
          'cat-default',
          finalNote,
          null,
          'Default Category Buffer'
        );
        showToast(`₹${amt.toLocaleString('en-IN')} deposited into Default Category (Unspread Pool)!`);
      } else {
        await addTransaction(
          targetAccId,
          'INCOME',
          formatRupeesToPaise(fundsAmount),
          'INR',
          '',
          finalNote,
          null,
          'Dynamic Category Spread'
        );
        showToast(`₹${amt.toLocaleString('en-IN')} added! Funds distributed across envelopes.`);
      }

      if (fundsDepositType === 'REGULAR' && fundsSaveAsRecurring) {
        addIncomeSource({
          name: finalNote,
          amount: amt,
          frequency: fundsFrequency,
          dayOfMonth: parseInt(fundsDayOfMonth, 10) || 1,
          targetAccountId: targetAccId,
          allocationMode: fundsAllocationMode === 'DEFAULT' ? 'DIRECT_CATEGORY' : 'SPREAD',
          targetCategoryId: fundsAllocationMode === 'DEFAULT' ? 'cat-default' : undefined,
          isActive: true
        });
      }

      setShowAddFundsModal(false);
      setFundsAmount('');
      setFundsCtcInput('');
      setFundsNote('');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('guide:funds-added'));
      }
    } catch {
      showToast('Failed to add funds.');
    } finally {
      setIsSubmittingFunds(false);
    }
  };

  const handleCreateIncomeSource = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(newIncAmount);
    if (!newIncName.trim() || isNaN(amt) || amt <= 0) {
      showToast('Please enter a valid stream name and amount.');
      return;
    }
    addIncomeSource({
      name: newIncName.trim(),
      amount: amt,
      frequency: newIncFrequency,
      dayOfMonth: parseInt(newIncDay, 10) || 1,
      targetAccountId: newIncTargetAccount,
      allocationMode: newIncAllocationMode,
      targetCategoryId: newIncAllocationMode === 'DIRECT_CATEGORY' ? newIncTargetCategory : undefined,
      isActive: true
    });
    setShowAddIncomeModal(false);
    setNewIncName('');
    setNewIncAmount('');
    showToast(`Income stream "${newIncName}" added!`);
  };

  const handleCreateScheduledSpend = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseFloat(newSpendAmount);
    if (!newSpendName.trim() || isNaN(amt) || amt <= 0) {
      showToast('Please enter a valid bill name and amount.');
      return;
    }
    const targetAccId = newSpendAccount || accounts[0]?.id || '';
    addScheduledSpend({
      name: newSpendName.trim(),
      amount: amt,
      frequency: newSpendFrequency,
      dueDay: parseInt(newSpendDueDay, 10) || 5,
      accountId: targetAccId,
      categoryId: newSpendCategory,
      nextDueDate: `${newSpendDueDay}th of each month`
    });
    setShowAddSpendModal(false);
    setNewSpendName('');
    setNewSpendAmount('');
    showToast(`Scheduled spend / EMI "${newSpendName}" created!`);
  };

  if (subView === 'account-categories') {
    return (
      <AccountCategoriesScreen
        onBack={(targetSegment) => {
          setSubView('overview');
          setSettingsSubView('overview');
          if (targetSegment) {
            setActiveSegment(targetSegment);
          }
        }}
        initialTab={storeInitialTab || (activeSegment === 'my-account' ? 'per-account' : 'global')}
      />
    );
  }

  return (
    <div className="w-full md:max-w-xl lg:max-w-2xl md:mx-auto space-y-6 text-fg animate-fade-up">

      {/* ── Toast Notification ── */}
      {feedbackMsg && (
        <div role="status" className="fixed top-4 left-1/2 -translate-x-1/2 z-[10030] max-w-[calc(100vw-2.5rem)] bg-surface text-fg px-4 py-2.5 rounded-lg border border-line-strong shadow-xl flex items-center gap-2 text-label font-medium animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-brand shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* ── Top Header: Settings (Figma Style) ── */}
      <div className="flex items-center justify-between">
        <h1 className="text-title font-bold text-fg">
          Settings
        </h1>
      </div>

      {/* ── Profile Card ── */}
      <div className="relative bg-primary rounded-2xl p-4 text-ink overflow-hidden flex items-center justify-between min-h-[88px] gap-3">
        <div
          onClick={() => {
            setRenameInput(session && !session.isGuest ? (session.name || userName) : userName);
            setShowRenameModal(true);
          }}
          className="cursor-pointer group flex-1 min-w-0"
          title="Tap to rename"
        >
          <div className="flex items-center gap-2">
            <h2 className="font-display font-semibold text-heading text-ink truncate group-hover:underline">
              {session && !session.isGuest ? (session.name || userName) : userName}
            </h2>
            <Pencil aria-hidden="true" className="w-4 h-4 text-ink/60 group-hover:text-ink shrink-0 transition-colors" />
          </div>
          <p className="text-ink/75 text-label mt-0.5 truncate">
            {session && !session.isGuest ? session.email : 'Offline Vault'}
          </p>
        </div>

        {/* Top-Right Sign In / Sign Out Action */}
        {session && !session.isGuest ? (
          <button
            type="button"
            onClick={() => setShowSignOutConfirm(true)}
            className="flex items-center gap-1.5 min-h-10 px-3.5 rounded-lg bg-ink/10 hover:bg-ink/20 text-ink text-label font-semibold transition-colors cursor-pointer shrink-0"
            title="Sign out"
          >
            <LogOut aria-hidden="true" className="w-4 h-4" />
            <span>Sign out</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              setAuthMode('signin');
              setShowAuthModal(true);
            }}
            className="flex items-center gap-1.5 min-h-10 px-3.5 rounded-lg bg-ink hover:bg-ink/85 text-cream text-label font-semibold transition-colors active:scale-95 cursor-pointer shrink-0"
            title="Sign in"
          >
            <LogIn aria-hidden="true" className="w-4 h-4" />
            <span>Sign in</span>
          </button>
        )}
      </div>

      {/* ── Accounts & Categories Section ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-heading font-semibold text-fg">Accounts & Categories</h3>
          {onAddCategory && (
            <button
              type="button"
              data-guide-target="create-category"
              onClick={onAddCategory}
              aria-label="Add category"
              title="Add category"
              className="btn btn-outline btn-sm shrink-0"
            >
              <Plus aria-hidden="true" className="w-4 h-4 text-brand" />
              <span>Add</span>
            </button>
          )}
        </div>

        {/* Figma Segmented Control: dark oval container with full rounded green pill */}
        <div className="bg-surface border border-line p-1 rounded-lg flex items-center gap-1">
          <button
            onClick={() => setActiveSegment('my-account')}
            className={`flex-1 min-h-10 px-3 rounded-md text-label font-semibold transition-colors cursor-pointer text-center ${
              activeSegment === 'my-account'
                ? 'bg-primary text-ink'
                : 'text-sage hover:text-fg hover:bg-surface-raised'
            }`}
          >
            My account
          </button>
          <button
            onClick={() => setActiveSegment('all-categories')}
            className={`flex-1 min-h-10 px-3 rounded-md text-label font-semibold transition-colors cursor-pointer text-center ${
              activeSegment === 'all-categories'
                ? 'bg-primary text-ink'
                : 'text-sage hover:text-fg hover:bg-surface-raised'
            }`}
          >
            All categories
          </button>
        </div>

        {/* Content Card below segmented control (Exact Figma Node 554-1763) */}
        <div className="card p-4 space-y-4">
          <div className="flex items-center justify-between min-h-8">
            <span className="font-display font-semibold text-base text-fg">
              {activeSegment === 'all-categories' ? 'All categories' : 'My account'}
            </span>
            {activeSegment === 'all-categories' && (
              <button
                onClick={() => setSubView('account-categories')}
                aria-label="Edit how money is split"
                className="-mr-2 flex h-10 w-10 items-center justify-center rounded-lg text-sage hover:text-fg hover:bg-surface-raised transition-colors cursor-pointer"
                title="Edit how money is split"
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}
          </div>

          {activeSegment === 'all-categories' ? (
            /* 1. All Categories Tab */
            <>
              {categoriesList.length > 0 ? (
                <div className="divide-y divide-line">
                  {categoriesList.map(cat => {
                    return (
                      <div
                        key={cat.id}
                        className="flex items-center justify-between py-3 group"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              cat.name.toLowerCase().includes('need')
                                ? 'bg-primary'
                                : cat.name.toLowerCase().includes('want')
                                ? 'bg-primary-hover'
                                : 'bg-accent'
                            }`}
                          />
                          <span className="text-sm font-medium text-fg group-hover:text-fg/95">
                            {cat.name}
                          </span>
                        </div>
                        <span className="text-sm font-semibold text-fg/90">
                          {cat.percentage}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-6 text-center text-sage text-xs">
                  No categories created yet. Tap the edit pencil to create categories.
                </div>
              )}
            </>
          ) : (
            /* 2. My Account Tab */
            <>
              {accountsList.length > 0 ? (
                <div className="divide-y divide-line">
                  {accountsList.map(acc => {
                    const unallocated = unallocatedByAccount[acc.id] || 0;
                    // Money this account put into categories: balance + what it already spent − what's parked in Default.
                    // (The balance already has spends taken out; using it directly would count each spend twice.)
                    const accSpent = ledger
                      .filter(op => op.accountId === acc.id && op.type === 'EXPENSE')
                      .reduce((sum, op) => sum + Number(op.amount) / 100, 0);
                    const pool = Math.max(0, acc.amount + accSpent - unallocated);
                    const isExpanded = acc.id === selectedAccountId;

                    // Recursive renderer for an envelope node with subcategories
                    const renderEnvelopeNode = (node: CategoryNodeAllocation, parentAlloc: number, depth: number = 0): React.ReactNode => {
                      const alloc = Math.round(parentAlloc * node.percentage) / 100;
                      // Match spends by this rule's id or the real category with the same name (no fuzzy word matching).
                      const storeId = categories.find(c => c.name.trim().toLowerCase() === node.name.trim().toLowerCase())?.id;
                      const spent = ledger
                        .filter(op => op.accountId === acc.id && op.type === 'EXPENSE' && op.referenceId && (
                          op.referenceId === node.id || op.referenceId === storeId
                        ))
                        .reduce((sum, op) => sum + Number(op.amount) / 100, 0);
                      const available = Math.max(0, alloc - spent);

                      // If zero allocation at root and pool is 0, don't show ("if category has money assigned then only will show")
                      if (alloc === 0 && spent === 0 && depth === 0) return null;

                      const hasChildren = Boolean(node.children && node.children.length > 0);
                      const isNodeExpanded = !!expandedEnvelopeNodes[`${acc.id}-${node.id}`];

                      return (
                        <div key={node.id} className="space-y-1">
                          <div
                            onClick={() => {
                              if (hasChildren) {
                                setExpandedEnvelopeNodes(prev => ({
                                  ...prev,
                                  [`${acc.id}-${node.id}`]: !prev[`${acc.id}-${node.id}`]
                                }));
                              }
                            }}
                            className={`flex items-center justify-between p-2.5 rounded-lg border transition-all ${
                              depth === 0 ? 'bg-canvas border-line' : 'bg-surface border-line ml-3'
                            } ${hasChildren ? 'cursor-pointer hover:border-line-strong' : ''}`}
                          >
                            <div className="flex items-center gap-2">
                              {hasChildren ? (
                                <ChevronRight
                                  className={`w-3.5 h-3.5 text-sage transition-transform duration-200 shrink-0 ${
                                    isNodeExpanded ? 'rotate-90 text-brand' : ''
                                  }`}
                                />
                              ) : (
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    node.name.toLowerCase().includes('need') || node.name.toLowerCase().includes('rent')
                                      ? 'bg-primary'
                                      : node.name.toLowerCase().includes('want') || node.name.toLowerCase().includes('dining')
                                      ? 'bg-primary-hover'
                                      : 'bg-accent'
                                  }`}
                                />
                              )}
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-semibold text-fg">{node.name}</span>
                                  <span className="text-2xs text-sage">({node.percentage}%)</span>
                                </div>
                                <span className="text-2xs text-sage-dim">
                                  Alloc: ₹{alloc.toLocaleString('en-IN')} · Spent: ₹{spent.toLocaleString('en-IN')}
                                </span>
                              </div>
                            </div>

                            <div className="text-right">
                              <span className="text-xs font-bold text-brand block">
                                ₹{available.toLocaleString('en-IN')}
                              </span>
                              <span className="text-2xs text-sage-dim">available</span>
                            </div>
                          </div>

                          {hasChildren && isNodeExpanded && (
                            <div className="space-y-1 pt-0.5">
                              {node.children!.map(child => renderEnvelopeNode(child, alloc, depth + 1))}
                            </div>
                          )}
                        </div>
                      );
                    };

                    const accIncomes = incomeSources.filter(src => src.targetAccountId === acc.id || (src.targetAccountId === 'GLOBAL' && acc.id === accountsList[0]?.id));
                    const accSpends = scheduledSpends.filter(s => s.accountId === acc.id || (!s.accountId && acc.id === accountsList[0]?.id));
                    const hasCashFlow = accIncomes.length > 0 || accSpends.length > 0;

                    return (
                      <div key={acc.id} className="py-2.5">
                        <div
                          onClick={() => setSelectedAccountId(isExpanded ? '' : acc.id)}
                          className="flex items-center justify-between cursor-pointer group py-1"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-xl bg-surface-raised border border-line-strong flex items-center justify-center text-brand shrink-0">
                              <Wallet className="w-4 h-4" />
                            </div>
                            <div>
                              <span className="text-sm font-medium text-fg group-hover:text-fg/95 block">
                                {acc.name}
                              </span>
                              <span className="text-2xs text-sage block">
                                {isExpanded ? 'Hide details' : 'Show details'}
                              </span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              data-guide-target="add-funds"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFundsAccountId(acc.id);
                                setShowAddFundsModal(true);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary-hover text-ink font-bold text-xs flex items-center gap-1 shrink-0 cursor-pointer shadow-sm transition-all"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Funds</span>
                            </button>
                            <div className="text-right">
                              <span className="text-sm font-semibold text-fg num-display block">
                                ₹{acc.amount.toLocaleString('en-IN')}
                              </span>
                              {unallocated > 0 && (
                                <span className="text-2xs text-alert font-medium">
                                  ₹{unallocated.toLocaleString('en-IN')} in General Funds
                                </span>
                              )}
                            </div>
                            <ChevronDown className={`w-4 h-4 text-sage transition-transform duration-200 ${isExpanded ? 'rotate-180 text-brand' : ''}`} />
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-2.5 p-3.5 bg-surface rounded-xl border border-line space-y-3 animate-fade-in">
                            <div className="flex items-center justify-between border-b border-line pb-2">
                              <div className="flex items-center gap-1.5">
                                <Layers className="w-3.5 h-3.5 text-brand" />
                                <span className="text-xs font-bold text-fg uppercase tracking-wider">Account Categories</span>
                              </div>
                              <span className="text-2xs text-sage">Net Available Funds</span>
                            </div>

                            {/* Envelopes Table with Net Math */}
                            <div className="space-y-1.5">
                              {hierarchicalTree.length > 0 ? (
                                hierarchicalTree.map(rootNode => renderEnvelopeNode(rootNode, pool, 0))
                              ) : (
                                <div className="p-3 bg-surface rounded-lg border border-line text-center space-y-1">
                                  <p className="text-xs text-sage">No categories created yet.</p>
                                  <p className="text-2xs text-sage-dim">
                                    All account funds ({acc.amount > 0 ? `₹${acc.amount.toLocaleString('en-IN')}` : '₹0'}) are in General Balance.
                                  </p>
                                </div>
                              )}

                              {/* General Funds (Single unspread category) */}
                              {unallocated > 0 && (
                                <div className="flex items-center justify-between bg-surface p-2.5 rounded-lg border border-line-strong">
                                  <div>
                                    <div className="flex items-center gap-2">
                                      <span className="w-2 h-2 rounded-full bg-accent" />
                                      <span className="text-xs font-semibold text-fg">General Funds</span>
                                      <span className="text-2xs bg-line text-alert px-1.5 py-0.5 rounded font-bold">General Pool</span>
                                    </div>
                                    <span className="text-2xs text-sage">
                                      Flexible unallocated buffer · Not split across subcategories
                                    </span>
                                  </div>
                                  <div className="text-right">
                                    <span className="text-xs font-bold text-alert block">
                                      ₹{unallocated.toLocaleString('en-IN')}
                                    </span>
                                    <span className="text-2xs text-sage">available</span>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Account Cash Flow (Income Streams & Recurring Spends / EMIs) */}
                            {hasCashFlow && (
                              <div className="pt-2 border-t border-line space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-2xs font-bold text-fg uppercase tracking-wider flex items-center gap-1.5">
                                    <RefreshCw className="w-3 h-3 text-brand" />
                                    Cash Flow & Schedules
                                  </span>
                                  <span className="text-2xs text-sage">
                                    {accIncomes.length} Income · {accSpends.length} Spends
                                  </span>
                                </div>

                                {/* Income Streams (CLICKABLE to edit regular vs one-time, general vs spread) */}
                                {accIncomes.map(src => (
                                  <div
                                    key={src.id}
                                    onClick={() => openEditIncomeModal(src)}
                                    className="p-2.5 bg-canvas hover:bg-surface rounded-xl border border-line hover:border-line-strong flex items-center justify-between gap-2 cursor-pointer transition-all group"
                                    title="Tap to edit this income stream"
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="font-semibold text-xs text-fg group-hover:text-brand transition-colors truncate">
                                          {src.name}
                                        </span>
                                        <span className="text-2xs px-1.5 py-0.5 rounded bg-line text-brand font-medium shrink-0">
                                          {src.frequency === 'ONE_TIME' ? 'One-Time' : `Day ${src.dayOfMonth || 1}`}
                                        </span>
                                        <span className="text-2xs px-1.5 py-0.5 rounded bg-surface-raised text-brand border border-primary-pressed font-semibold shrink-0">
                                          {src.allocationMode === 'SPREAD' ? '50/30/20' : 'General'}
                                        </span>
                                      </div>
                                      <p className="text-2xs text-sage">
                                        ₹{src.amount.toLocaleString('en-IN')} · Tap to adjust rules or frequency
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="text-xs font-bold text-brand">
                                        +₹{src.amount.toLocaleString('en-IN')}
                                      </span>
                                      <Pencil className="w-3 h-3 text-sage-dim group-hover:text-fg" />
                                    </div>
                                  </div>
                                ))}

                                {/* Recurring Spends & EMIs */}
                                {accSpends.map(spend => (
                                  <div
                                    key={spend.id}
                                    className="p-2.5 bg-canvas rounded-xl border border-line flex items-center justify-between gap-2"
                                  >
                                    <div className="space-y-0.5 min-w-0">
                                      <div className="flex items-center gap-2">
                                        <span className="font-semibold text-xs text-fg truncate">
                                          {spend.name}
                                        </span>
                                        <span className="text-2xs px-1.5 py-0.5 rounded bg-accent/15 text-alert font-medium shrink-0">
                                          Due {spend.dueDay}th
                                        </span>
                                      </div>
                                      <p className="text-2xs text-sage">
                                        ₹{spend.amount.toLocaleString('en-IN')} · {spend.frequency} · Deducts from {spend.categoryId.replace('cat-', '')}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => payScheduledSpendEarly(spend.id)}
                                        className="py-1 px-2 rounded-lg bg-accent hover:bg-accent text-ink font-bold text-2xs transition-all cursor-pointer flex items-center gap-1"
                                        title="Pay now ahead of schedule"
                                      >
                                        <Zap className="w-3 h-3" />
                                        Pay Early
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          deleteScheduledSpend(spend.id);
                                          showToast(`Removed scheduled spend "${spend.name}"`);
                                        }}
                                        className="p-1 rounded-lg text-sage-dim hover:text-danger hover:bg-danger/10 transition-colors cursor-pointer"
                                        title="Delete EMI / Bill"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Inside Account Actions: Add Funds, History & Edit */}
                            <div className="pt-2 flex items-center gap-2">
                              <button
                                type="button"
                                data-guide-target="add-funds"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFundsAccountId(acc.id);
                                  setShowAddFundsModal(true);
                                }}
                                className="btn btn-primary btn-sm flex-1"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add Funds</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigateToAccountHistory(acc.id);
                                }}
                                className="btn btn-outline btn-sm"
                                title="View Account History"
                              >
                                <History className="w-3.5 h-3.5 text-brand" />
                                <span>History</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingAccountId(acc.id);
                                  setEditingAccountName(acc.name);
                                  setShowEditAccountModal(true);
                                }}
                                className="btn btn-outline btn-sm"
                                title="Edit Account Details"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-6 text-center text-sage text-label">
                  No accounts added yet.
                </div>
              )}

              {/* Action Buttons: Add Account + Transfer Funds (only when 2+ accounts exist) */}
              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  data-guide-target="add-account"
                  onClick={() => setShowAddAccountModal(true)}
                  className="btn btn-outline w-full"
                >
                  <Plus aria-hidden="true" className="w-4 h-4 text-brand" />
                  <span>Add account</span>
                </button>

                {accountsList.length > 1 && (
                  <button
                    type="button"
                    onClick={openTransfer}
                    className="btn btn-primary w-full"
                  >
                    Transfer between accounts
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Goals Section ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-heading font-semibold text-fg">Goals</h3>
          <button
            onClick={() => setShowAddGoalModal(true)}
            aria-label="Add goal"
            className="w-10 h-10 rounded-lg bg-surface border border-line text-brand hover:bg-surface-raised flex items-center justify-center transition-colors cursor-pointer"
            title="Add goal"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Goals List or Empty State */}
        {goalsList.length > 0 ? (
          <div className="grid grid-cols-3 gap-2">
            {goalsList.map(goal => (
              <div
                key={goal.id}
                className="card p-3 flex flex-col items-center justify-between text-center min-h-[148px]"
              >
                <div>
                  <h4 className="font-semibold text-xs text-fg truncate max-w-full">
                    {goal.name}
                  </h4>
                  <p className="text-2xs text-sage-dim mt-0.5 truncate">
                    {goal.targetDate}
                  </p>
                </div>

                {/* Radial Progress Gauge */}
                <div className="my-1.5">
                  <CircularProgress percentage={goal.percentage} size={48} strokeWidth={4.5} />
                </div>

                <p className="text-2xs text-sage font-semibold truncate max-w-full num-display">
                  {goal.amountText}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <div className="card px-5 py-6 text-center text-sage text-label">
            No savings goals yet. Tap + to create your first one.
          </div>
        )}
      </div>

      {/* ── Templates (Figma: Templates → Browse Templates) ── */}
      <div className="space-y-3">
        <h3 className="text-heading font-semibold text-fg">Templates</h3>
        <button
          type="button"
          onClick={() => setShowTemplatesModal(true)}
          className="card w-full min-h-[64px] flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised transition-colors cursor-pointer text-left"
        >
          <span>
            <span className="block text-body font-medium text-fg">Browse templates</span>
            <span className="block text-xs text-sage">Ready-made category splits, like 50/30/20</span>
          </span>
          <ChevronRight aria-hidden="true" className="w-4 h-4 text-sage" />
        </button>
      </div>

      {/* ── Data & Backups Section ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-heading font-semibold text-fg">Data & Backups</h3>
          <span className="font-brand text-2xs font-medium text-brand bg-primary/15 px-2.5 py-1 rounded-full flex items-center gap-1.5 shrink-0">
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-primary" />
            Stored on this device
          </span>
        </div>

        <div className="card p-4 space-y-4">
          {/* Quick Storage Stats */}
          <div className="grid grid-cols-4 gap-2">
            <div className="bg-canvas px-1 py-2.5 rounded-lg text-center min-w-0">
              <span className="block font-brand text-lg font-semibold text-fg leading-tight">{accounts.length}</span>
              <span className="block text-2xs text-sage truncate">Accounts</span>
            </div>
            <div className="bg-canvas px-1 py-2.5 rounded-lg text-center min-w-0">
              <span className="block font-brand text-lg font-semibold text-fg leading-tight">{categories.length}</span>
              <span className="block text-2xs text-sage truncate">Categories</span>
            </div>
            <div className="bg-canvas px-1 py-2.5 rounded-lg text-center min-w-0">
              <span className="block font-brand text-lg font-semibold text-fg leading-tight">{ledger.length}</span>
              <span className="block text-2xs text-sage truncate">Entries</span>
            </div>
            <div className="bg-canvas px-1 py-2.5 rounded-lg text-center min-w-0">
              <span className="block font-brand text-lg font-semibold text-fg leading-tight">{goals.length}</span>
              <span className="block text-2xs text-sage truncate">Goals</span>
            </div>
          </div>

          {/* Backup Action Buttons */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={handleExportBackup}
              className="btn btn-outline btn-sm flex-1"
            >
              <Download aria-hidden="true" className="w-4 h-4 text-brand" />
              <span>Export</span>
            </button>

            <label className="btn btn-outline btn-sm">
              <Upload aria-hidden="true" className="w-4 h-4 text-brand" />
              <span>Import</span>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleImportBackup}
                className="hidden"
              />
            </label>
          </div>

          {/* Browser Storage Permission & Persistence Status */}
          <div className="pt-3 border-t border-line space-y-1">
            <div className="flex items-center gap-2 text-label">
              <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${storageInfo?.isPersisted ? 'bg-primary' : 'bg-accent'}`} />
              <span className="text-sage">
                {storageInfo?.isPersisted ? 'Kept safe by this browser' : 'Browser may clear this data'}
              </span>
              {storageInfo?.usageFormatted && (
                <span className="font-brand text-sage-dim ml-auto">{storageInfo.usageFormatted}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 -ml-0.5">
              {!storageInfo?.isPersisted && (
                <button
                  type="button"
                  onClick={handleRequestStorage}
                  className="min-h-10 px-0.5 text-label font-medium text-brand hover:underline cursor-pointer"
                >
                  Keep data safe
                </button>
              )}
              <button
                type="button"
                onClick={replaySetupTour}
                className="min-h-10 px-0.5 text-label font-medium text-brand hover:underline cursor-pointer"
                title="Restart onboarding from the Get Started welcome screen"
              >
                Restart onboarding
              </button>
              <button
                type="button"
                onClick={handleResetDefaults}
                className="min-h-10 px-0.5 text-label font-medium text-danger hover:underline cursor-pointer"
                title="Clear all local data and reset cache"
              >
                Reset all data
              </button>
            </div>
          </div>
        </div>
      </div>


      {/* ── How it works: what each part does, plus a way to replay the setup tour ── */}
      <HowItWorks onReplayTour={replaySetupTour} />

      {/* ── Appearance & Theme (Dark Black Default vs Light White) ── */}
      <div className="space-y-3">
        <h3 className="text-heading font-semibold text-fg">Appearance</h3>

        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Theme">
          {/* Dark / Black Option (Default) */}
          <button
            type="button"
            onClick={() => setTheme('dark')}
            role="radio"
            aria-checked={theme === 'dark'}
            className={`card min-h-[64px] p-3 text-left transition-colors cursor-pointer flex items-center gap-3 ${
              theme === 'dark' ? 'border-primary' : 'hover:border-line-strong'
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-ink border border-line-strong flex items-center justify-center shrink-0">
              <Moon aria-hidden="true" className="w-[18px] h-[18px] text-primary" />
            </div>
            <div className="min-w-0">
              <span className="font-brand text-sm font-semibold text-fg block">Dark</span>
              <span className="text-xs text-sage block truncate">Brand black</span>
            </div>
          </button>

          {/* Light / White Option */}
          <button
            type="button"
            onClick={() => setTheme('light')}
            role="radio"
            aria-checked={theme === 'light'}
            className={`card min-h-[64px] p-3 text-left transition-colors cursor-pointer flex items-center gap-3 ${
              theme === 'light' ? 'border-primary' : 'hover:border-line-strong'
            }`}
          >
            <div className="w-10 h-10 rounded-lg bg-cream border border-line-strong flex items-center justify-center shrink-0">
              <Sun aria-hidden="true" className="w-[18px] h-[18px] text-ink" />
            </div>
            <div className="min-w-0">
              <span className="font-brand text-sm font-semibold text-fg block">Light</span>
              <span className="text-xs text-sage block truncate">Brand white</span>
            </div>
          </button>
        </div>
      </div>

      {/* ── Support Section ── */}
      <div className="space-y-3">
        <h3 className="text-heading font-semibold text-fg">Support</h3>
        <div className="card divide-y divide-line overflow-hidden">
          <button
            onClick={() => setShowPrivacyModal(true)}
            className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 shrink-0 rounded-lg bg-surface-raised flex items-center justify-center"><Shield aria-hidden="true" className="w-4 h-4 text-brand" /></span>
              <span className="text-sm font-medium text-fg">Privacy & security</span>
            </div>
            <ChevronRight aria-hidden="true" className="w-4 h-4 text-sage" />
          </button>
          <button
            onClick={() => setShowHelpModal(true)}
            className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-raised transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3">
              <span className="w-8 h-8 shrink-0 rounded-lg bg-surface-raised flex items-center justify-center"><HelpCircle aria-hidden="true" className="w-4 h-4 text-brand" /></span>
              <span className="text-sm font-medium text-fg">Help & support</span>
            </div>
            <ChevronRight aria-hidden="true" className="w-4 h-4 text-sage" />
          </button>
          {!isGuestActive && (
            <button
              onClick={() => setShowSignOutConfirm(true)}
              className="w-full min-h-[52px] flex items-center justify-between gap-3 px-4 py-3 hover:bg-danger/10 transition-colors cursor-pointer text-left text-danger group"
            >
              <span className="text-sm font-medium text-danger">Sign out</span>
              <LogOut aria-hidden="true" className="w-4 h-4 text-danger" />
            </button>
          )}
        </div>
      </div>

      {/* ══════════════ MODALS ══════════════ */}

      {/* ── 1. PROFILES SWITCHER MODAL ("This, That, and Those") ── */}
      {showProfilesModal && (
        <Modal title="Manage Profiles" onClose={() => setShowProfilesModal(false)}>
          <div className="space-y-3">
            <p className="text-xs text-sage">
              Switch seamlessly between personal, freelance, family, or offline guest budgets:
            </p>

            {/* List of profiles */}
            <div className="space-y-2">
              {profiles.map(p => {
                const isActive = p.id === activeProfileId;
                return (
                  <div
                    key={p.id}
                    onClick={() => handleSelectProfile(p)}
                    className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between ${
                      isActive
                        ? 'bg-primary-pressed/30 border-primary-pressed ring-1 ring-primary-pressed/50'
                        : 'bg-canvas border-line hover:border-line-strong'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Avatar initials with profile custom color */}
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-fg font-bold text-xs shrink-0 shadow-sm"
                        style={{ backgroundColor: p.color }}
                      >
                        {p.avatarInitials}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-semibold text-fg truncate">{p.name}</p>
                          <span className="text-2xs font-bold uppercase px-1.5 py-0.5 rounded bg-fg/10 text-fg/90">
                            {p.type}
                          </span>
                        </div>
                        <p className="text-2xs text-sage truncate mt-0.5">{p.email} • {p.balanceNote}</p>
                      </div>
                    </div>

                    {/* Active check icon */}
                    {isActive ? (
                      <div className="w-6 h-6 rounded-full bg-primary-pressed text-brand flex items-center justify-center shrink-0">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </div>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectProfile(p);
                        }}
                        className="text-2xs font-semibold px-2.5 py-1 rounded-lg bg-fg/5 hover:bg-fg/10 text-brand shrink-0"
                      >
                        Switch
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Bottom Actions */}
            <div className="flex flex-col gap-2 pt-2 border-t border-line">
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setShowProfilesModal(false);
                    setShowAddProfileModal(true);
                  }}
                  className="btn btn-primary flex-1"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Profile</span>
                </button>
                <button
                  onClick={() => {
                    setShowProfilesModal(false);
                    setEditName(activeProfile.name);
                    setEditEmail(activeProfile.email);
                    setEditType(activeProfile.type);
                    setShowProfileEditModal(true);
                  }}
                  className="btn btn-outline"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Current</span>
                </button>
              </div>
              <button
                onClick={() => {
                  setShowProfilesModal(false);
                  setShowAuthModal(true);
                }}
                className="btn btn-outline w-full"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In to Cloud Account</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── 2. ADD NEW PROFILE MODAL ── */}
      {showAddProfileModal && (
        <Modal title="Create New Profile" onClose={() => setShowAddProfileModal(false)}>
          <form onSubmit={handleAddNewProfile} className="space-y-3">
            <div>
              <label className="field-label mb-1.5">Profile Name</label>
              <input
                type="text"
                required
                value={newProfileName}
                onChange={e => setNewProfileName(e.target.value)}
                placeholder="e.g. Consulting Studio, Family Fund"
                className="field"
                autoFocus
              />
            </div>
            <div>
              <label className="field-label mb-1.5">Email / Label</label>
              <input
                type="email"
                value={newProfileEmail}
                onChange={e => setNewProfileEmail(e.target.value)}
                placeholder="e.g. consulting@richingness.app"
                className="field"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="field-label mb-1.5">Profile Type</label>
                <select
                  value={newProfileType}
                  onChange={e => setNewProfileType(e.target.value as UserProfileItem['type'])}
                  className="field"
                >
                  <option value="Personal">Personal</option>
                  <option value="Business">Business</option>
                  <option value="Family">Family</option>
                  <option value="Guest">Guest</option>
                </select>
              </div>
              <div>
                <label className="field-label mb-1.5">Currency</label>
                <select
                  value={newProfileCurrency}
                  onChange={e => setNewProfileCurrency(e.target.value)}
                  className="field"
                >
                  <option value="INR (₹)">INR (₹)</option>
                  <option value="USD ($)">USD ($)</option>
                  <option value="EUR (€)">EUR (€)</option>
                  <option value="GBP (£)">GBP (£)</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              className="btn btn-primary w-full mt-2"
            >
              Save Profile
            </button>
          </form>
        </Modal>
      )}

      {/* ── 3. BROWSE TEMPLATES MODAL ── */}
      {showTemplatesModal && (
        <Modal title="Budget Templates" onClose={() => setShowTemplatesModal(false)}>
          <div className="space-y-3">
            <p className="text-xs text-sage">
              Choose a proven allocation framework for your cash flow:
            </p>
            <div className="space-y-2.5">
              {BUDGET_TEMPLATES.map(tmpl => (
                <div
                  key={tmpl.id}
                  className="p-3 bg-canvas border border-line rounded-xl hover:border-primary-pressed transition-all space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-bold text-fg">{tmpl.title}</h4>
                      <p className="text-2xs text-brand font-semibold">{tmpl.category}</p>
                    </div>
                    <button
                      onClick={() => handleApplyTemplate(tmpl)}
                      className="px-2.5 py-1 rounded-lg bg-primary-pressed hover:bg-primary-hover text-ink font-bold text-2xs transition-all cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  <p className="text-2xs text-sage leading-relaxed">{tmpl.description}</p>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {tmpl.allocations.map(al => (
                      <span key={al} className="text-2xs bg-fg/5 border border-fg/10 px-1.5 py-0.5 rounded text-fg/80 font-medium">
                        {al}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {/* ── 4. Auth Modal ── */}
      {showAuthModal && (
        <Modal
          title={
            authMode === 'signin'
              ? 'Sign In'
              : authMode === 'signup'
              ? 'Create Account'
              : authMode === 'forgot'
              ? 'Reset Password'
              : 'Check Your Email'
          }
          onClose={() => {
            setShowAuthModal(false);
            setAuthError(null);
            setAuthInfo(null);
          }}
        >
          {authMode === 'check_email' ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-12 h-12 bg-primary/10 text-brand rounded-full flex items-center justify-center mx-auto">
                <Mail className="w-6 h-6" />
              </div>
              <p className="text-sm text-fg font-medium">
                {authInfo || `Check ${authEmail} for a link to continue.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setAuthError(null);
                  setAuthInfo(null);
                }}
                className="btn btn-primary w-full"
              >
                Back to Sign In
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {authMode !== 'forgot' && (
                <>
                  {/* Google One-Click Sign In Button */}
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={async () => {
                      setAuthLoading(true);
                      setAuthError(null);
                      try {
                        const redirectTo = `${window.location.origin}/auth/callback`;
                        await authService.signInWithOAuth('google', redirectTo);
                      } catch (err: unknown) {
                        setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed');
                        setAuthLoading(false);
                      }
                    }}
                    className="btn btn-outline w-full"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    <span>Continue with Google</span>
                  </button>

                  <div className="relative flex py-0.5 items-center">
                    <div className="flex-grow border-t border-line"></div>
                    <span className="flex-shrink mx-3 text-2xs text-sage-dim uppercase tracking-wider font-semibold">or continue with email</span>
                    <div className="flex-grow border-t border-line"></div>
                  </div>

                  {/* Mode Switch Tabs */}
                  <div className="flex bg-canvas p-1 rounded-xl border border-line">
                    <button
                      type="button"
                      onClick={() => { setAuthMode('signin'); setAuthError(null); }}
                      className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                        authMode === 'signin' ? 'bg-line text-fg' : 'text-sage'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAuthMode('signup'); setAuthError(null); }}
                      className={`flex-1 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                        authMode === 'signup' ? 'bg-line text-fg' : 'text-sage'
                      }`}
                    >
                      Register
                    </button>
                  </div>
                </>
              )}

              {authError && (
                <div className="p-2.5 rounded-lg bg-danger/10 border border-danger/20 text-danger text-xs">
                  {authError}
                </div>
              )}

              <form onSubmit={handleAuthSubmit} className="space-y-3">
                {authMode === 'signup' && (
                  <div>
                    <label className="field-label mb-1.5">Full Name</label>
                    <input
                      type="text"
                      required
                      value={authName}
                      onChange={e => setAuthName(e.target.value)}
                      placeholder="Your Name"
                      className="field"
                    />
                  </div>
                )}
                <div>
                  <label className="field-label mb-1.5">Email</label>
                  <input
                    type="email"
                    required
                    value={authEmail}
                    onChange={e => setAuthEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="field"
                  />
                </div>
                {authMode !== 'forgot' && (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="field-label">Password</label>
                      {authMode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => { setAuthMode('forgot'); setAuthError(null); }}
                          className="text-2xs text-brand hover:underline font-medium"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={authPassword}
                      onChange={e => setAuthPassword(e.target.value)}
                      placeholder="••••••••"
                      className="field"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="btn btn-primary w-full mt-2"
                >
                  {authLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {authMode === 'signin'
                      ? 'Sign In'
                      : authMode === 'signup'
                      ? 'Create Account'
                      : 'Send Reset Link'}
                  </span>
                </button>
                {authMode === 'forgot' && (
                  <button
                    type="button"
                    onClick={() => { setAuthMode('signin'); setAuthError(null); }}
                    className="w-full text-center text-xs text-sage hover:text-fg pt-1"
                  >
                    Back to Sign In
                  </button>
                )}
              </form>
            </div>
          )}
        </Modal>
      )}

      {/* ── 5. Edit Profile Modal ── */}
      {showProfileEditModal && (
        <Modal title="Edit Profile" onClose={() => setShowProfileEditModal(false)}>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div>
              <label className="field-label mb-1.5">Name</label>
              <input
                type="text"
                required
                value={editName}
                onChange={e => setEditName(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="field-label mb-1.5">Email</label>
              <input
                type="email"
                value={editEmail}
                onChange={e => setEditEmail(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label className="field-label mb-1.5">Profile Type</label>
              <select
                value={editType}
                onChange={e => setEditType(e.target.value as UserProfileItem['type'])}
                className="field"
              >
                <option value="Personal">Personal</option>
                <option value="Business">Business</option>
                <option value="Family">Family</option>
                <option value="Guest">Guest</option>
              </select>
            </div>
            <div className="flex gap-2 pt-2">
              <button
                type="submit"
                className="btn btn-primary flex-1"
              >
                Save Changes
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowProfileEditModal(false);
                  setShowSignOutConfirm(true);
                }}
                className="btn btn-danger"
              >
                Sign Out
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── Transfer Funds (Figma: Transfer funds → Transfer Summary) ── */}
      {showTransferModal && (
        <Modal
          title={transferStep === 'form' ? 'Transfer Funds' : 'Transfer Summary'}
          onClose={() => { setShowTransferModal(false); setTransferStep('form'); }}
        >
          <form onSubmit={handleTransferSubmit} className="space-y-4">
            {transferStep === 'form' ? (
              <>
                <p className="text-label text-sage -mt-1">Move money between your own accounts.</p>
                <fieldset>
                  <legend className="text-xs font-medium text-sage mb-2">From</legend>
                  <div role="radiogroup" aria-label="From account" className="space-y-2">
                    {accountsList.map(acc => {
                      const selected = transferFromId === acc.id;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => { setTransferFromId(acc.id); if (transferToId === acc.id) setTransferToId(accountsList.find(x => x.id !== acc.id)?.id || ''); }}
                          className={`w-full min-h-[56px] flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors cursor-pointer ${
                            selected ? 'border-primary bg-primary/10' : 'border-line bg-canvas hover:border-line-strong'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-fg truncate">{acc.name}</span>
                            <span className="block text-xs text-sage">Available ₹{acc.amount.toLocaleString('en-IN')}</span>
                          </span>
                          <span aria-hidden="true" className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? 'border-primary' : 'border-line-strong'}`}>
                            {selected && <span className="w-2.5 h-2.5 rounded-full bg-primary" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <fieldset>
                  <legend className="text-xs font-medium text-sage mb-2">To</legend>
                  <div role="radiogroup" aria-label="To account" className="space-y-2">
                    {accountsList.filter(acc => acc.id !== transferFromId).map(acc => {
                      const selected = transferToId === acc.id;
                      return (
                        <button
                          key={acc.id}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => setTransferToId(acc.id)}
                          className={`w-full min-h-[56px] flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-left transition-colors cursor-pointer ${
                            selected ? 'border-primary bg-primary/10' : 'border-line bg-canvas hover:border-line-strong'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-sm font-medium text-fg truncate">{acc.name}</span>
                            <span className="block text-xs text-sage">Available ₹{acc.amount.toLocaleString('en-IN')}</span>
                          </span>
                          <span aria-hidden="true" className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${selected ? 'border-primary' : 'border-line-strong'}`}>
                            {selected && <span className="w-2.5 h-2.5 rounded-full bg-primary" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="transfer-amount" className="field-label mb-2">Amount</label>
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-canvas px-4 focus-within:border-primary">
                    <span className="font-brand text-base text-sage">₹</span>
                    <input
                      id="transfer-amount"
                      type="number"
                      inputMode="decimal"
                      min="1"
                      step="any"
                      required
                      value={transferAmount}
                      onChange={e => setTransferAmount(e.target.value)}
                      placeholder="1,000"
                      className="flex-1 min-h-[48px] bg-transparent font-brand text-base text-fg placeholder-sage-dim outline-none"
                    />
                  </div>
                  {transferError && transferAmt > 0 && <p className="mt-1.5 text-xs text-alert">{transferError}</p>}
                </div>
                <div>
                  <label htmlFor="transfer-note" className="field-label mb-2">Note (optional)</label>
                  <input
                    id="transfer-note"
                    type="text"
                    value={transferPurpose}
                    onChange={e => setTransferPurpose(e.target.value)}
                    placeholder="e.g. Move to savings"
                    className="field"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!!transferError || !(transferAmt > 0)}
                  className="btn btn-primary w-full"
                >
                  {transferAmt > 0 ? `Transfer ₹${transferAmt.toLocaleString('en-IN')}` : 'Transfer'}
                </button>
              </>
            ) : (
              <>
                <p className="text-label text-sage -mt-1">Check before confirming. This moves money between your own accounts.</p>
                <dl className="divide-y divide-line rounded-xl border border-line bg-canvas">
                  {[
                    ['From', transferFromAcc?.name],
                    ['To', transferToAcc?.name],
                    ['Amount', `₹${transferAmt.toLocaleString('en-IN')}`],
                    ...(transferPurpose.trim() ? [['Note', transferPurpose.trim()]] : []),
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between px-4 py-3">
                      <dt className="text-sm text-sage">{k}</dt>
                      <dd className={`text-sm text-fg ${k === 'Amount' ? 'font-brand font-semibold' : 'font-medium'}`}>{v}</dd>
                    </div>
                  ))}
                </dl>
                <button
                  type="submit"
                  className="btn btn-primary w-full"
                >
                  Confirm transfer
                </button>
                <button
                  type="button"
                  onClick={() => setTransferStep('form')}
                  className="btn btn-outline w-full"
                >
                  Back
                </button>
              </>
            )}
          </form>
        </Modal>
      )}

      {/* ── Add Funds to Account Modal ── */}
      {showAddFundsModal && (
        <Modal
          title="Add Funds to Account"
          onClose={() => {
            const hasData = fundsAmount.trim() !== '' || fundsCtcInput.trim() !== '' || fundsNote.trim() !== '';
            if (hasData) {
              setUnsavedWarning({
                isOpen: true,
                title: 'Discard Unsaved Deposit?',
                message: 'You have entered deposit details that are not saved yet. Do you want to discard them?',
                onDiscard: () => {
                  setUnsavedWarning(null);
                  setShowAddFundsModal(false);
                  setFundsAmount('');
                  setFundsCtcInput('');
                  setFundsNote('');
                  setFundsNoteFocused(false);
                }
              });
            } else {
              setShowAddFundsModal(false);
              setFundsNoteFocused(false);
            }
          }}
        >
          <form onSubmit={handleAddFundsSubmit} className="space-y-3.5">
            {/* One-Time vs Regular selector — pinned to the top of the popup so it never scrolls away */}
            <div className="sticky -top-4 sm:-top-5 z-10 -mx-4 sm:-mx-5 -mt-4 sm:-mt-5 px-4 sm:px-5 pt-4 sm:pt-5 pb-3 bg-surface border-b border-line">
              <label className="field-label mb-1.5">Deposit Type</label>
              <div className="grid grid-cols-2 gap-2 bg-canvas p-1 rounded-xl border border-line">
                <button
                  type="button"
                  onClick={() => setFundsDepositType('ONE_TIME')}
                  className={`min-h-[40px] py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    fundsDepositType === 'ONE_TIME'
                      ? 'bg-primary text-ink shadow-sm'
                      : 'text-sage hover:text-fg'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>One-Time</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFundsDepositType('REGULAR')}
                  className={`min-h-[40px] py-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    fundsDepositType === 'REGULAR'
                      ? 'bg-primary text-ink shadow-sm'
                      : 'text-sage hover:text-fg'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>Regular / Salary</span>
                </button>
              </div>
              <p className="mt-1.5 text-2xs text-sage">
                {fundsDepositType === 'ONE_TIME' ? 'Money you have right now, added once.' : 'Income that repeats, like your salary.'}
              </p>
            </div>

            {/* Target Account */}
            <div>
              <label className="field-label mb-1.5">Target Account</label>
              {accountsList.length <= 1 ? (
                <div className="w-full bg-canvas border border-line rounded-xl px-3 py-2.5 text-xs text-fg font-medium flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wallet className="w-4 h-4 text-brand" />
                    <span>{accounts[0]?.name || 'Primary Account'}</span>
                  </div>
                  <span className="text-brand font-semibold">₹{(accountsList[0]?.amount || 0).toLocaleString('en-IN')}</span>
                </div>
              ) : (
                <select
                  value={fundsAccountId}
                  onChange={e => setFundsAccountId(e.target.value)}
                  className="field"
                >
                  {accountsList.map(acc => (
                    <option key={acc.id} value={acc.id}>{acc.name} (₹{acc.amount.toLocaleString('en-IN')})</option>
                  ))}
                </select>
              )}
            </div>

            {/* Amount Field: If ONE_TIME, clean direct amount; if REGULAR, Monthly vs CTC mode */}
            {fundsDepositType === 'ONE_TIME' ? (
              <div>
                <label className="field-label mb-1.5">
                  Deposit Amount (₹)
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  data-guide-target="funds-amount-input"
                  value={fundsAmount}
                  onChange={e => setFundsAmount(e.target.value)}
                  placeholder="e.g. 25000"
                  className="field"
                />
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="field-label mb-1.5">
                    {fundsAmountMode === 'CTC' ? 'Annual CTC / Package (₹)' : 'Monthly Deposit Amount (₹)'}
                  </label>
                  <div className="flex items-center gap-1 bg-canvas p-0.5 rounded-lg border border-line">
                    <button
                      type="button"
                      onClick={() => setFundsAmountMode('MONTHLY')}
                      className={`px-2 py-0.5 text-2xs font-bold rounded transition-all cursor-pointer ${
                        fundsAmountMode === 'MONTHLY' ? 'bg-primary/20 text-brand' : 'text-sage hover:text-fg'
                      }`}
                    >
                      Monthly Base
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFundsAmountMode('CTC');
                        if (fundsAmount && !fundsCtcInput) {
                          const parsed = parseFloat(fundsAmount);
                          if (!isNaN(parsed) && parsed > 0) {
                            setFundsCtcInput(String(Math.round(parsed * 12)));
                          }
                        }
                      }}
                      className={`px-2 py-0.5 text-2xs font-bold rounded transition-all cursor-pointer ${
                        fundsAmountMode === 'CTC' ? 'bg-primary/20 text-brand' : 'text-sage hover:text-fg'
                      }`}
                    >
                      Annual CTC (÷ 12)
                    </button>
                  </div>
                </div>

                {fundsAmountMode === 'CTC' ? (
                  <div className="space-y-1.5">
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      data-guide-target="funds-amount-input"
                      value={fundsCtcInput}
                      onChange={e => {
                        const val = e.target.value;
                        setFundsCtcInput(val);
                        const parsed = parseFloat(val);
                        if (!isNaN(parsed) && parsed > 0) {
                          setFundsAmount(String(Math.round(parsed / 12)));
                        } else {
                          setFundsAmount('');
                        }
                      }}
                      placeholder="e.g. 1200000 (12 LPA)"
                      className="field"
                    />
                    {parseFloat(fundsCtcInput) > 0 && (
                      <p className="text-2xs text-brand font-medium pl-1">
                        ≈ ₹{Math.round(parseFloat(fundsCtcInput) / 12).toLocaleString('en-IN')} / month in-hand deposit
                      </p>
                    )}
                  </div>
                ) : (
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    data-guide-target="funds-amount-input"
                    value={fundsAmount}
                    onChange={e => setFundsAmount(e.target.value)}
                    placeholder="e.g. 50000"
                    className="field"
                  />
                )}
              </div>
            )}

            {/* Recurring Schedule Details ONLY if Regular Deposit */}
            {fundsDepositType === 'REGULAR' && (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="field-label mb-1.5">Frequency</label>
                    <select
                      value={fundsFrequency}
                      onChange={e => setFundsFrequency(e.target.value as 'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY')}
                      className="field"
                    >
                      <option value="MONTHLY">Monthly</option>
                      <option value="BI_WEEKLY">Bi-Weekly</option>
                      <option value="WEEKLY">Weekly</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label mb-1.5">Payout Day</label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={fundsDayOfMonth}
                      onChange={e => setFundsDayOfMonth(e.target.value)}
                      placeholder="1"
                      className="field"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={fundsSaveAsRecurring}
                    onChange={e => setFundsSaveAsRecurring(e.target.checked)}
                    className="accent-primary-pressed w-4 h-4 rounded cursor-pointer"
                  />
                  <span className="text-xs text-brand">Save as recurring stream in Cash Flow schedules</span>
                </label>
              </>
            )}

            {/* Source / Note with Interactive Autocomplete & Suggestions */}
            <div className="relative">
              <label className="field-label mb-1.5">Source / Note (Optional)</label>
              <input
                type="text"
                value={fundsNote}
                onFocus={() => setFundsNoteFocused(true)}
                onChange={e => {
                  setFundsNote(e.target.value);
                  setFundsNoteFocused(true);
                }}
                placeholder="e.g. Monthly Salary, Freelance Deposit, Client Payment"
                className="field"
              />

              {/* Dynamic Typeahead Suggestions Dropdown */}
              {fundsNoteFocused && fundsNote.trim().length > 0 && (() => {
                const q = fundsNote.trim().toLowerCase();
                const matches = INCOME_SUGGESTIONS.filter(s =>
                  s.label.toLowerCase().includes(q) || s.keywords.includes(q)
                );
                if (matches.length === 0) return null;
                return (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-surface border border-line rounded-xl shadow-2xl p-1.5 z-50 animate-scale-in max-h-48 overflow-y-auto">
                    <p className="text-2xs font-semibold text-sage-dim uppercase px-2 py-1">Matching Sources</p>
                    {matches.map(s => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => {
                          setFundsNote(s.label);
                          setFundsNoteFocused(false);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-fg hover:bg-primary/15 hover:text-brand transition-colors flex items-center justify-between cursor-pointer"
                      >
                        <span>{s.label}</span>
                        <span className="text-2xs text-sage-dim">Select</span>
                      </button>
                    ))}
                  </div>
                );
              })()}

              {/* Quick Preset Pills */}
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="text-2xs text-sage-dim">Presets:</span>
                {POPULAR_INCOME_PILLS.map(pill => (
                  <button
                    key={pill}
                    type="button"
                    onClick={() => {
                      setFundsNote(pill);
                      setFundsNoteFocused(false);
                    }}
                    className={`text-2xs px-2 py-0.5 rounded-md border transition-all cursor-pointer ${
                      fundsNote === pill
                        ? 'bg-primary/15 text-brand border-primary'
                        : 'bg-surface text-sage border-surface-raised hover:border-line-strong hover:text-fg'
                    }`}
                  >
                    {pill}
                  </button>
                ))}
              </div>
            </div>

            {/* Allocation Method: Spread vs Default Category */}
            <div>
              <label className="field-label mb-1.5">Allocation Method</label>
              <div className="grid grid-cols-2 gap-2 bg-canvas p-1 rounded-xl border border-line">
                <button
                  type="button"
                  onClick={() => setFundsAllocationMode('SPREAD')}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer text-center ${
                    fundsAllocationMode === 'SPREAD'
                      ? 'bg-primary text-ink shadow-sm font-bold'
                      : 'text-sage hover:text-fg'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>Spread Categories</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFundsAllocationMode('DEFAULT')}
                  className={`py-2 px-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 cursor-pointer text-center ${
                    fundsAllocationMode === 'DEFAULT'
                      ? 'bg-primary text-ink shadow-sm font-bold'
                      : 'text-sage hover:text-fg'
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Default Category</span>
                </button>
              </div>
              <p className="text-2xs text-sage-dim mt-1 pl-1">
                {fundsAllocationMode === 'SPREAD'
                  ? 'Distributes across categories according to your configured percentages.'
                  : 'Single unspread default buffer category — funds stay intact without splitting.'}
              </p>
            </div>

            <button
              type="submit"
              data-guide-target="funds-submit-btn"
              disabled={isSubmittingFunds}
              className={`btn btn-primary w-full mt-2 ${
                isSubmittingFunds ? 'opacity-50 cursor-not-allowed' : ''
              }`}
            >
              {isSubmittingFunds ? 'Processing Deposit…' : 'Deposit & Distribute Funds'}
            </button>
          </form>
        </Modal>
      )}

      {/* ── Add New Account Modal ── */}
      {showAddAccountModal && (
        <Modal
          title="Add New Account"
          onClose={() => {
            if (newAccountName.trim() !== '') {
              setUnsavedWarning({
                isOpen: true,
                title: 'Discard New Account?',
                message: "You have entered an account name that hasn't been saved. Do you want to discard it?",
                onDiscard: () => {
                  setUnsavedWarning(null);
                  setShowAddAccountModal(false);
                  setNewAccountName('');
                }
              });
            } else {
              setShowAddAccountModal(false);
              setNewAccountName('');
            }
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newAccountName.trim()) return;
              await addAccount(newAccountName.trim(), newAccountType, newAccountCurrency);
              setShowAddAccountModal(false);
              setNewAccountName('');
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('guide:account-created'));
              }
              showToast(`Account "${newAccountName.trim()}" created successfully!`);
            }}
            className="space-y-4"
          >
            {/* Account Name */}
            <div>
              <label className="field-label mb-1.5">
                Account Name
              </label>
              <input
                type="text"
                required
                autoFocus
                data-guide-target="account-name-input"
                value={newAccountName}
                onChange={e => setNewAccountName(e.target.value)}
                placeholder="e.g. HDFC Checking, Cash Wallet, Savings…"
                className="field"
              />
            </div>

            {/* Currency Dropdown (INR, USD, BTC) */}
            <div>
              <label className="field-label mb-1.5">
                Currency
              </label>
              <CurrencySelect value={newAccountCurrency} onChange={setNewAccountCurrency} />
            </div>

            {/* Actions: Cancel & Create Account */}
            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddAccountModal(false);
                }}
                className="btn btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-guide-target="account-submit-btn"
                disabled={!newAccountName.trim()}
                className={`flex-1 py-3 rounded-lg font-bold text-xs transition-all shadow-md cursor-pointer flex items-center justify-center gap-1.5 ${
                  newAccountName.trim()
                    ? 'bg-primary hover:bg-primary-hover text-ink shadow-primary/30'
                    : 'bg-surface text-sage-dim border border-line cursor-not-allowed opacity-60'
                }`}
              >
                Create Account
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ── Edit Account Details & Manage Funds Modal ── */}
      {showEditAccountModal && (
        <Modal
          title="Account Details & Actions"
          onClose={() => {
            const orig = accounts.find(a => a.id === editingAccountId)?.name || '';
            if (editingAccountName.trim() !== orig && editingAccountName.trim() !== '') {
              setUnsavedWarning({
                isOpen: true,
                title: 'Discard Account Changes?',
                message: 'You have edited the account name without saving. Do you want to discard your changes?',
                onDiscard: () => {
                  setUnsavedWarning(null);
                  setShowEditAccountModal(false);
                  setEditingAccountId('');
                  setEditingAccountName('');
                }
              });
            } else {
              setShowEditAccountModal(false);
              setEditingAccountId('');
              setEditingAccountName('');
            }
          }}
        >
          <div className="space-y-4">
            <div>
              <label className="field-label mb-1.5">
                Account Name
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={editingAccountName}
                  onChange={e => setEditingAccountName(e.target.value)}
                  placeholder="Account name"
                  className="field flex-1"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (editingAccountId && editingAccountName.trim()) {
                      await updateAccountName(editingAccountId, editingAccountName.trim());
                      showToast('Account name updated!');
                    }
                  }}
                  className="btn btn-outline btn-sm"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-surface border border-line space-y-2.5">
              <span className="text-2xs font-semibold text-sage uppercase tracking-wider block">
                Manage Funds & Envelopes
              </span>
              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditAccountModal(false);
                    setFundsAccountId(editingAccountId);
                    setShowAddFundsModal(true);
                  }}
                  className="btn btn-primary w-full"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Funds / Deposit to this Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowEditAccountModal(false);
                    setSubView('account-categories');
                  }}
                  className="btn btn-outline w-full"
                >
                  <Layers className="w-4 h-4 text-brand" />
                  <span>Configure Category Allocation Rules</span>
                </button>
              </div>
            </div>

            <div className="pt-1 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowEditAccountModal(false)}
                className="btn btn-outline"
              >
                Close
              </button>

              {/* Discrete Delete Account Option */}
              <button
                type="button"
                onClick={() => {
                  if (accounts.length <= 1) {
                    showToast('Cannot delete your only account. Add another account first.');
                    return;
                  }
                  setShowDeleteAccountConfirm(editingAccountId);
                }}
                className="text-2xs font-semibold text-danger hover:text-danger transition-colors flex items-center gap-1.5 p-2 rounded-lg hover:bg-danger/15 cursor-pointer"
                title="Delete this account"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Account</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Confirm Delete Account Warning Modal ── */}
      {showDeleteAccountConfirm && (
        <Modal
          title="Delete Account"
          onClose={() => setShowDeleteAccountConfirm(null)}
        >
          <div className="space-y-4">
            <div className="bg-danger/15 border border-danger/30 rounded-xl p-3.5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-danger shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="font-bold text-xs text-fg">
                  Warning: Delete &ldquo;{accounts.find(a => a.id === showDeleteAccountConfirm)?.name}&rdquo;?
                </h4>
                <p className="text-2xs text-danger leading-relaxed">
                  This account will be permanently removed from your active accounts list. Envelopes for this account will be archived. Historical transaction records will be retained.
                </p>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowDeleteAccountConfirm(null)}
                className="btn btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = showDeleteAccountConfirm;
                  const targetObj = accounts.find(a => a.id === targetId);
                  setShowDeleteAccountConfirm(null);
                  setShowEditAccountModal(false);
                  if (targetId) {
                    await deleteAccount(targetId);
                    showToast(`Account "${targetObj?.name || 'Account'}" deleted.`);
                    if (selectedAccountId === targetId) {
                      const remaining = accounts.filter(a => a.id !== targetId);
                      setSelectedAccountId(remaining[0]?.id || '');
                    }
                  }
                }}
                className="btn btn-danger flex-1"
              >
                Yes, Delete Account
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Account Options Modal (Header Pencil Tap) ── */}
      {showAccountOptionsModal && (
        <Modal
          title="Account & Funds Management"
          onClose={() => setShowAccountOptionsModal(false)}
        >
          <div className="space-y-3">
            <p className="text-xs text-sage">
              Select an action to manage your account, deposit funds, or configure envelope allocations:
            </p>

            <button
              type="button"
              onClick={() => {
                setShowAccountOptionsModal(false);
                setFundsAccountId(selectedAccountId || accounts[0]?.id || '');
                setShowAddFundsModal(true);
              }}
              className="w-full p-3 rounded-xl bg-surface hover:bg-line border border-line hover:border-primary text-left transition-all cursor-pointer group flex items-center gap-3"
            >
              <div className="w-9 h-9 rounded-lg bg-primary/20 text-brand flex items-center justify-center shrink-0">
                <Plus className="w-5 h-5" />
              </div>
              <div>
                <span className="font-semibold text-xs text-fg group-hover:text-fg block">
                  Add Funds / Deposit
                </span>
                <span className="text-2xs text-sage block">
                  Deposit salary, side income, or one-time funds with automatic envelope allocation
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowAccountOptionsModal(false);
                setShowAddAccountModal(true);
              }}
              className="w-full p-3 rounded-xl bg-surface hover:bg-line border border-line hover:border-primary text-left transition-all cursor-pointer group flex items-center gap-3"
            >
              <div className="w-9 h-9 rounded-lg bg-surface-raised text-fg flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div>
                <span className="font-semibold text-xs text-fg group-hover:text-fg block">
                  Add New Account
                </span>
                <span className="text-2xs text-sage block">
                  Connect another bank checking, savings, or cash wallet account
                </span>
              </div>
            </button>

            {accounts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowAccountOptionsModal(false);
                  const acc = accounts.find(a => a.id === selectedAccountId) || accounts[0];
                  setEditingAccountId(acc.id);
                  setEditingAccountName(acc.name);
                  setShowEditAccountModal(true);
                }}
                className="w-full p-3 rounded-xl bg-surface hover:bg-line border border-line hover:border-primary text-left transition-all cursor-pointer group flex items-center gap-3"
              >
                <div className="w-9 h-9 rounded-lg bg-surface-raised text-brand flex items-center justify-center shrink-0">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-semibold text-xs text-fg group-hover:text-fg block">
                    Edit Account Details
                  </span>
                  <span className="text-2xs text-sage block">
                    Rename account or manage account settings
                  </span>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowAccountOptionsModal(false);
                setSubView('account-categories');
              }}
              className="w-full p-3 rounded-xl bg-surface hover:bg-line border border-line hover:border-primary text-left transition-all cursor-pointer group flex items-center gap-3"
            >
              <div className="w-9 h-9 rounded-lg bg-surface-raised text-alert flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div>
                <span className="font-semibold text-xs text-fg group-hover:text-fg block">
                  Category Allocation Rules
                </span>
                <span className="text-2xs text-sage block">
                  Customize percentage splits (Needs 50%, Wants 30%, Savings 20%)
                </span>
              </div>
            </button>
          </div>
        </Modal>
      )}

      {/* ── Add Income Stream Modal ── */}
      {showAddIncomeModal && (
        <Modal title="Add Income Stream" onClose={() => setShowAddIncomeModal(false)}>
          <form onSubmit={handleCreateIncomeSource} className="space-y-3.5">
            <div>
              <label className="field-label mb-1.5">Stream Name</label>
              <input
                type="text"
                required
                value={newIncName}
                onChange={e => setNewIncName(e.target.value)}
                placeholder="e.g. Full-time Salary, Rental Income"
                className="field"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="field-label mb-1.5">Expected Amount (₹)</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  value={newIncAmount}
                  onChange={e => setNewIncAmount(e.target.value)}
                  placeholder="50000"
                  className="field"
                />
              </div>

              <div>
                <label className="field-label mb-1.5">Frequency</label>
                <select
                  value={newIncFrequency}
                  onChange={e => setNewIncFrequency(e.target.value as IncomeSource['frequency'])}
                  className="field"
                >
                  <option value="MONTHLY">Monthly</option>
                  <option value="BI_WEEKLY">Bi-Weekly</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="ONE_TIME">One-Time</option>
                </select>
              </div>
            </div>

            {newIncFrequency === 'MONTHLY' && (
              <div>
                <label className="field-label mb-1.5">Day of Month</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={newIncDay}
                  onChange={e => setNewIncDay(e.target.value)}
                  placeholder="1"
                  className="field"
                />
              </div>
            )}

            <div>
              <label className="field-label mb-1.5">Target Account</label>
              <select
                value={newIncTargetAccount}
                onChange={e => setNewIncTargetAccount(e.target.value)}
                className="field"
              >
                <option value="GLOBAL">All Accounts (Global Default)</option>
                {accountsList.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label mb-1.5">Allocation Mode</label>
              <select
                value={newIncAllocationMode}
                onChange={e => setNewIncAllocationMode(e.target.value as IncomeSource['allocationMode'])}
                className="field"
              >
                <option value="SPREAD">Auto-Spread across Categories (50/30/20)</option>
                <option value="DIRECT_CATEGORY">Route to Specific Category</option>
              </select>
            </div>

            {newIncAllocationMode === 'DIRECT_CATEGORY' && (
              <div>
                <label className="field-label mb-1.5">Target Category</label>
                <select
                  value={newIncTargetCategory}
                  onChange={e => setNewIncTargetCategory(e.target.value)}
                  className="field"
                >
                  {categoriesList.map(cat => (
                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary w-full mt-2"
            >
              Create Income Stream
            </button>
          </form>
        </Modal>
      )}

      {/* ── Add Scheduled Spend / EMI Modal ── */}
      {showAddSpendModal && (
        <Modal title="Schedule Recurring Spend / EMI" onClose={() => setShowAddSpendModal(false)}>
          <form onSubmit={handleCreateScheduledSpend} className="space-y-3.5">
            <div>
              <label className="field-label mb-1.5">Bill / EMI Name</label>
              <input
                type="text"
                required
                value={newSpendName}
                onChange={e => setNewSpendName(e.target.value)}
                placeholder="e.g. Home Loan EMI, Netflix, Rent"
                className="field"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="field-label mb-1.5">Amount (₹)</label>
                <input
                  type="number"
                  required
                  min="1"
                  step="any"
                  value={newSpendAmount}
                  onChange={e => setNewSpendAmount(e.target.value)}
                  placeholder="15000"
                  className="field"
                />
              </div>

              <div>
                <label className="field-label mb-1.5">Due Day of Month</label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={newSpendDueDay}
                  onChange={e => setNewSpendDueDay(e.target.value)}
                  placeholder="5"
                  className="field"
                />
              </div>
            </div>

            <div>
              <label className="field-label mb-1.5">Frequency</label>
              <select
                value={newSpendFrequency}
                onChange={e => setNewSpendFrequency(e.target.value as ScheduledSpend['frequency'])}
                className="field"
              >
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="YEARLY">Yearly</option>
                <option value="ONE_TIME">One-Time</option>
              </select>
            </div>

            <div>
              <label className="field-label mb-1.5">Deduct from Account</label>
              <select
                value={newSpendAccount}
                onChange={e => setNewSpendAccount(e.target.value)}
                className="field"
              >
                {accountsList.map(acc => (
                  <option key={acc.id} value={acc.id}>{acc.name} (₹{acc.amount.toLocaleString('en-IN')})</option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label mb-1.5">Envelope Category</label>
              <select
                value={newSpendCategory}
                onChange={e => setNewSpendCategory(e.target.value)}
                className="field"
              >
                {categoriesList.map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              className="btn btn-primary w-full mt-2"
            >
              Schedule Spend / EMI
            </button>
          </form>
        </Modal>
      )}

      {/* ── 7. Add Goal Modal ── */}
      {showAddGoalModal && (
        <Modal title="Create New Goal" onClose={() => setShowAddGoalModal(false)}>
          <form onSubmit={handleAddGoalSubmit} className="space-y-3">
            <div>
              <label className="field-label mb-1.5">Goal Name</label>
              <input
                type="text"
                required
                value={goalName}
                onChange={e => setGoalName(e.target.value)}
                placeholder="e.g. Europe Trip or New Laptop"
                className="field"
              />
            </div>
            <div>
              <label className="field-label mb-1.5">Target Amount (₹)</label>
              <input
                type="number"
                required
                min="100"
                value={goalTargetAmount}
                onChange={e => setGoalTargetAmount(e.target.value)}
                placeholder="e.g. 50000"
                className="field"
              />
            </div>
            <div>
              <label className="field-label mb-1.5">Initial Saved Amount (₹)</label>
              <input
                type="number"
                min="0"
                value={goalCurrentAmount}
                onChange={e => setGoalCurrentAmount(e.target.value)}
                placeholder="0"
                className="field"
              />
            </div>
            <div>
              <label className="field-label mb-1.5">Target Date</label>
              <input
                type="text"
                value={goalTargetMonth}
                onChange={e => setGoalTargetMonth(e.target.value)}
                placeholder="e.g. December 2027"
                className="field"
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary w-full mt-2"
            >
              Add Goal
            </button>
          </form>
        </Modal>
      )}

      {/* ── 8. Privacy & Security Modal ── */}
      {showPrivacyModal && (
        <Modal title="Privacy & Security" onClose={() => setShowPrivacyModal(false)}>
          <div className="space-y-3 text-xs text-sage">
            <div className="p-3 bg-canvas border border-line rounded-xl">
              <p className="font-semibold text-fg mb-1">Encrypted Secure Storage</p>
              <p>Your financial records are encrypted with bank-grade privacy. Sign in anytime to sync securely across all your devices.</p>
            </div>
            <div className="flex items-center justify-between p-3 bg-canvas border border-line rounded-xl">
              <div>
                <p className="font-semibold text-fg">Cloud Sync Status</p>
                <p className="text-2xs capitalize">{syncStatus}</p>
              </div>
              <button
                onClick={async () => {
                  await triggerSyncPass();
                  showToast('Sync pass executed');
                }}
                className="px-3 py-1.5 rounded-lg bg-primary-pressed text-ink font-semibold text-2xs hover:bg-primary-hover cursor-pointer"
              >
                Sync Now
              </button>
            </div>
            {/* Deep Privacy & Reset Controls */}
            <div className="pt-2 border-t border-line space-y-2">
              <p className="font-semibold text-fg text-xs">Reset & Data Controls</p>
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowPrivacyModal(false);
                    setConfirmResetType('MONTHLY_EXPENSES');
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-line hover:bg-line border border-line text-alert text-xs font-semibold flex items-center justify-between cursor-pointer transition-all"
                >
                  <span>Clear this month's spends</span>
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPrivacyModal(false);
                    setConfirmResetType('ACCOUNTS');
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-line hover:bg-line border border-line text-alert text-xs font-semibold flex items-center justify-between cursor-pointer transition-all"
                >
                  <span>Reset Account Balances to Zero</span>
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowPrivacyModal(false);
                    setConfirmResetType('ALL_DATA');
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-danger/15 hover:bg-danger/15 border border-danger/30 text-danger text-xs font-semibold flex items-center justify-between cursor-pointer transition-all"
                >
                  <span>Factory Reset (Wipe All Data)</span>
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                onClick={handleExportBackup}
                className="btn btn-outline flex-1"
              >
                <Download className="w-4 h-4" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Confirmation Modal for Data Resets ── */}
      {confirmResetType && (
        <Modal
          title={
            confirmResetType === 'MONTHLY_EXPENSES'
              ? "Clear this month's spends?"
              : confirmResetType === 'ACCOUNTS'
              ? 'Reset Account Balances?'
              : 'Factory Reset All Data?'
          }
          onClose={() => setConfirmResetType(null)}
        >
          <div className="space-y-4">
            <div className="bg-surface-raised border border-accent/30 rounded-xl p-3 text-xs text-alert">
              <p className="font-semibold text-fg">⚠️ Please confirm this action</p>
              <p className="text-2xs text-sage mt-1 leading-relaxed">
                {confirmResetType === 'MONTHLY_EXPENSES'
                  ? "This removes this month's spends and category borrowing. Earlier months, your money in and your categories stay as they are."
                  : confirmResetType === 'ACCOUNTS'
                  ? 'This will wipe all ledger records and reset all account balances back to ₹0.'
                  : 'This will permanently wipe all local database records, custom categories, goals, income schedules, and reset the app back to initial defaults.'}
              </p>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmResetType(null)}
                className="btn btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={async () => {
                  setIsResetting(true);
                  try {
                    if (confirmResetType === 'MONTHLY_EXPENSES') {
                      await resetMonthlyExpenses();
                      showToast("This month's spends cleared.");
                    } else if (confirmResetType === 'ACCOUNTS') {
                      await resetAccountLedger();
                      // The store cleared the saved Default amounts; clear this screen's copy too so it can't write them back.
                      setUnallocatedByAccount({});
                      showToast('Account balances reset to zero.');
                    } else if (confirmResetType === 'ALL_DATA') {
                      await resetAllData();
                      setUnallocatedByAccount({});
                      showToast('All local data wiped. Factory defaults restored.');
                    }
                  } catch {
                    showToast('Reset failed.');
                  } finally {
                    setIsResetting(false);
                    setConfirmResetType(null);
                  }
                }}
                className="btn btn-danger flex-1"
              >
                {isResetting ? 'Resetting…' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── 9. Help & Support Modal ── */}
      {showHelpModal && (
        <Modal title="Help & Support" onClose={() => setShowHelpModal(false)}>
          <div className="space-y-3 text-xs text-sage">
            <div className="p-3 bg-canvas border border-line rounded-xl space-y-1">
              <p className="font-semibold text-fg">About Richingness</p>
              <p>Richingness is a zero-based financial operating system designed to give every Rupee a purpose.</p>
              <p className="text-2xs text-sage-dim pt-1">Version 1.0.0 • Richingness Finance</p>
            </div>
            <div className="p-3 bg-canvas border border-line rounded-xl space-y-1.5">
              <p className="font-semibold text-fg">Common Questions</p>
              <p><strong className="text-fg">Do I need an account?</strong> You can start tracking your finances right away without signing in, or create an account to back up and sync across devices.</p>
              <p><strong className="text-fg">Can I switch profiles?</strong> Yes! Tap the top profile card anytime to switch between Personal, Business, Family, or Guest profiles.</p>
            </div>
            <button
              onClick={() => setShowHelpModal(false)}
              className="btn btn-primary w-full"
            >
              Got it
            </button>
          </div>
        </Modal>
      )}

      {/* ── 10. Sign Out Confirmation ── */}
      {showSignOutConfirm && (
        <Modal title="Sign Out?" onClose={() => setShowSignOutConfirm(false)}>
          <p className="text-xs text-sage">
            You will be signed out of your account. Your records will remain securely accessible.
          </p>
          <div className="flex gap-2 pt-2">
            <button
              onClick={() => setShowSignOutConfirm(false)}
              className="btn btn-outline flex-1"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                setActiveProfileId('prof-guest');
                setShowSignOutConfirm(false);
                setShowProfileEditModal(false);
                showToast('Signed out to Guest profile.');
              }}
              className="btn btn-danger flex-1"
            >
              Confirm Sign Out
            </button>
          </div>
        </Modal>
      )}

      {/* ── 11. Unsaved Changes Warning Confirmation Modal ── */}
      {unsavedWarning?.isOpen && (
        <Modal
          title={unsavedWarning.title || 'Discard Unsaved Changes?'}
          onClose={() => setUnsavedWarning(null)}
        >
          <div className="space-y-4">
            <div className="bg-accent/15 border border-accent/30 rounded-xl p-3.5 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-alert shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h4 className="font-bold text-xs text-fg">
                  {unsavedWarning.title || 'Unsaved Changes'}
                </h4>
                <p className="text-2xs text-alert leading-relaxed">
                  {unsavedWarning.message || 'You have entered changes that have not been saved yet. If you leave now, your input will be discarded.'}
                </p>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setUnsavedWarning(null)}
                className="btn btn-outline flex-1"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={unsavedWarning.onDiscard}
                className="btn btn-primary flex-1"
              >
                Discard Changes
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Rename Profile Modal ── */}
      {showRenameModal && (
        <Modal title="Rename Profile" onClose={() => setShowRenameModal(false)}>
          <div className="space-y-4">
            <div>
              <label className="field-label mb-1.5">
                Profile Name
              </label>
              <input
                type="text"
                value={renameInput}
                onChange={e => setRenameInput(e.target.value)}
                placeholder="e.g. Personal Budget"
                className="field"
                autoFocus
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    const trimmed = renameInput.trim() || 'Personal Budget';
                    setUserName(trimmed);
                    if (typeof window !== 'undefined') {
                      localStorage.setItem('richingness_user_custom_name_v1', trimmed);
                    }
                    setShowRenameModal(false);
                    showToast('Profile name updated!');
                  }
                }}
              />
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowRenameModal(false)}
                className="btn btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const trimmed = renameInput.trim() || 'Personal Budget';
                  setUserName(trimmed);
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('richingness_user_custom_name_v1', trimmed);
                  }
                  setShowRenameModal(false);
                  showToast('Profile name updated!');
                }}
                className="btn btn-primary flex-1"
              >
                Save
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ── Edit Income Modal (Regular vs One-Time & General Funds vs Spread) ── */}
      {showEditIncomeModal && editingIncome && (
        <Modal title={`Edit Income · ${editingIncome.name}`} onClose={() => setShowEditIncomeModal(false)}>
          <form onSubmit={handleUpdateIncomeSource} className="space-y-4">
            <div>
              <label className="field-label mb-1.5">
                Income Source Name
              </label>
              <input
                type="text"
                value={editIncName}
                onChange={e => setEditIncName(e.target.value)}
                className="field"
                required
              />
            </div>

            <div>
              <label className="field-label mb-1.5">
                Amount (₹)
              </label>
              <input
                type="number"
                step="0.01"
                value={editIncAmount}
                onChange={e => setEditIncAmount(e.target.value)}
                className="field"
                required
              />
            </div>

            {/* Regular vs One-Time */}
            <div>
              <label className="field-label mb-1.5">
                Frequency
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditIncIsRegular(true)}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    editIncIsRegular
                      ? 'bg-primary-pressed text-ink border-primary-hover'
                      : 'bg-surface text-sage border-line hover:text-fg'
                  }`}
                >
                  Regular (Monthly)
                </button>
                <button
                  type="button"
                  onClick={() => setEditIncIsRegular(false)}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                    !editIncIsRegular
                      ? 'bg-primary-pressed text-ink border-primary-hover'
                      : 'bg-surface text-sage border-line hover:text-fg'
                  }`}
                >
                  One-Time
                </button>
              </div>
            </div>

            {editIncIsRegular && (
              <div>
                <label className="field-label mb-1.5">
                  Day of Month (1 - 31)
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={editIncDay}
                  onChange={e => setEditIncDay(e.target.value)}
                  className="field"
                />
              </div>
            )}

            {/* Destination Mode: Spread Envelopes vs General Funds */}
            <div>
              <label className="field-label mb-1.5">
                Category Allocation Mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditIncAllocationMode('SPREAD')}
                  className={`py-2 px-2.5 rounded-lg text-xs font-semibold border text-center transition-all cursor-pointer ${
                    editIncAllocationMode === 'SPREAD'
                      ? 'bg-primary-pressed text-ink border-primary-hover'
                      : 'bg-surface text-sage border-line hover:text-fg'
                  }`}
                >
                  Spread (50/30/20)
                </button>
                <button
                  type="button"
                  onClick={() => setEditIncAllocationMode('DIRECT_CATEGORY')}
                  className={`py-2 px-2.5 rounded-lg text-xs font-semibold border text-center transition-all cursor-pointer ${
                    editIncAllocationMode === 'DIRECT_CATEGORY'
                      ? 'bg-primary-pressed text-ink border-primary-hover'
                      : 'bg-surface text-sage border-line hover:text-fg'
                  }`}
                >
                  General Funds
                </button>
              </div>
              <p className="text-2xs text-sage-dim mt-1.5">
                {editIncAllocationMode === 'SPREAD'
                  ? 'Allocates across Needs, Wants, and Savings according to category percentages.'
                  : 'Deposits into General Funds as a flexible reserve pool.'}
              </p>
            </div>

            {/* Target Account */}
            <div>
              <label className="field-label mb-1.5">
                Target Account
              </label>
              <select
                value={editIncTargetAccount}
                onChange={e => setEditIncTargetAccount(e.target.value)}
                className="field"
              >
                <option value="GLOBAL">Primary / Default Account</option>
                {accounts.map(acc => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Quick Actions: Deposit Now, Save, Delete */}
            <div className="pt-2 border-t border-line space-y-2">
              <button
                type="button"
                onClick={() => {
                  depositFromIncomeSource(editingIncome.id);
                  setShowEditIncomeModal(false);
                  showToast(`Deposited ₹${editingIncome.amount.toLocaleString()} into account!`);
                }}
                className="btn btn-outline w-full"
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                Deposit Now (Instant Credit)
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    deleteIncomeSource(editingIncome.id);
                    setShowEditIncomeModal(false);
                    showToast(`Deleted income stream "${editingIncome.name}"`);
                  }}
                  className="btn btn-danger"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setShowEditIncomeModal(false)}
                  className="btn btn-outline flex-1"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary flex-1"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </form>
        </Modal>
      )}

    </div>
  );
}
