import { create } from 'zustand';
import { 
  buildCategoryTree, 
  aggregateCategoryTree, 
  recommendRecovery,
  BudgetCategory,
  CategoryNode,
  RecoverySource
} from '@repo/module-budget';

import { 
  computeAccountBalances, 
  calculateNetWorth, 
  createTransferOperations,
  Account,
  LedgerOperation,
  AccountBalance
} from '@repo/module-finance';

import { 
  calculateGoalProgress, 
  SavingGoal, 
  GoalProgressSummary 
} from '@repo/module-goals';

import { 
  generateSpendingSummary, 
  generateBudgetHealthSummary, 
  SpendingSummary,
  BudgetHealthSummary 
} from '@repo/module-reports';

import { 
  SyncEngine, 
  BackgroundSyncWorker, 
  SupabaseSyncAdapter 
} from '@repo/sync';

import { WebRepository } from '@repo/storage-web';
import { IRepository } from '@repo/database';
import { requestStoragePersistence } from './storageService';
import { budgetTreeAmounts, recoverySources } from '../components/categoryShares';

export type TabId = 'dashboard' | 'accounts' | 'budget' | 'transactions' | 'goals' | 'reports' | 'settings';
export type SyncStatusType = 'offline' | 'connecting' | 'pulling' | 'pushing' | 'synced' | 'failed' | 'conflict' | 'syncing' | 'pending';

export interface UserSession {
  id: string;
  email: string;
  name: string;
  avatar_url?: string;
  isGuest?: boolean;
}

export interface IncomeSource {
  id: string;
  name: string;
  amount: number; // in Rupees
  frequency: 'ONE_TIME' | 'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY';
  dayOfMonth?: number; // 1-31
  targetAccountId: string | 'GLOBAL';
  allocationMode: 'SPREAD' | 'DIRECT_CATEGORY';
  targetCategoryId?: string;
  isActive: boolean;
  lastProcessedDate?: string;
}

export interface ScheduledSpend {
  id: string;
  name: string;
  amount: number; // in Rupees
  frequency: 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ONE_TIME';
  dueDay: number; // 1-31
  accountId: string;
  categoryId: string;
  status: 'ACTIVE' | 'PAID' | 'PAID_EARLY';
  lastPaidDate?: string;
  nextDueDate: string;
}

interface AppState {
  // Auth
  session: UserSession | null;
  // Sync Status
  syncStatus: SyncStatusType;
  // Theme (Dark / Black Default vs Light / White)
  theme: 'dark' | 'light';
  setTheme: (theme: 'dark' | 'light') => void;
  // Navigation
  activeTab: TabId;
  settingsSubView?: 'overview' | 'account-categories';
  settingsInitialTab?: 'global' | 'per-account' | 'currencies';
  historyAccountFilter: string | null;
  setHistoryAccountFilter: (accountId: string | null) => void;
  navigateToAccountHistory: (accountId: string) => void;
  // Ledger Databases
  accounts: Account[];
  categories: BudgetCategory[];
  ledger: LedgerOperation[];
  goals: SavingGoal[];
  incomeSources: IncomeSource[];
  scheduledSpends: ScheduledSpend[];
  
  // Storage & Sync Controllers
  initializeStore: (userId: string) => Promise<void>;
  triggerSyncPass: () => Promise<void>;

  // Auth Initialization
  initAuth: () => void;
  updateProfile: (name: string, email?: string) => Promise<void>;
  resetDatabaseToDefaults: () => Promise<void>;
  wipeAllSiteData: () => Promise<void>;
  exportAllData: () => Promise<string>;
  importAllData: (jsonData: string) => Promise<{ success: boolean; count: number; error?: string }>;

  // Actions
  logout: () => Promise<void>;
  setActiveTab: (tab: TabId) => void;
  setSettingsSubView: (subView?: 'overview' | 'account-categories') => void;
  openSettingsAllocations: (initialTab?: 'global' | 'per-account' | 'currencies') => void;
  setSyncStatus: (status: SyncStatusType) => void;
  
  // Accounts Actions
  addAccount: (name: string, type: Account['type'], currency: string) => Promise<void>;
  updateAccountName: (accountId: string, newName: string) => Promise<void>;
  deleteAccount: (accountId: string) => Promise<void>;
  // Transactions Actions
  addTransaction: (
    accountId: string,
    type: LedgerOperation['type'],
    amount: bigint,
    currency: string,
    categoryOrTargetId: string,
    merchantName?: string,
    toAccountId?: string | null,
    purpose?: string
  ) => Promise<void>;
  
  // Budget Actions
  addCategory: (name: string, budgetAmount?: bigint, parentId?: string | null) => Promise<void>;
  updateAllocation: (categoryId: string, amount: bigint) => Promise<void>;
  syncCategoryAllocations: (allocations: { name: string; percentage: number }[]) => Promise<void>;
  triggerRecovery: (targetCategoryId: string, deficitAmount: bigint) => Promise<void>;

  // Goals Actions
  addGoal: (
    name: string,
    targetAmount: bigint,
    monthlyContribution: bigint,
    targetDate?: Date | null,
    linkedCategoryId?: string | null
  ) => Promise<void>;

  // Income Sources & Scheduled Spends Actions
  addIncomeSource: (source: Omit<IncomeSource, 'id'>) => void;
  updateIncomeSource: (id: string, updates: Partial<IncomeSource>) => void;
  deleteIncomeSource: (id: string) => void;
  addScheduledSpend: (spend: Omit<ScheduledSpend, 'id' | 'status'>) => void;
  updateScheduledSpend: (id: string, updates: Partial<ScheduledSpend>) => void;
  deleteScheduledSpend: (id: string) => void;
  payScheduledSpendEarly: (id: string) => Promise<void>;
  depositFromIncomeSource: (sourceId: string, customAmount?: number) => Promise<void>;
  borrowFromCategory: (
    fromCategoryId: string,
    toCategoryId: string,
    amountPaise: bigint,
    accountId: string
  ) => Promise<void>;
  resetMonthlyExpenses: () => Promise<void>;
  resetAccountLedger: () => Promise<void>;
  resetAllData: () => Promise<void>;
  
  // Computed Selectors (Derived logic without UI calculations)
  getBalances: () => Map<string, AccountBalance>;
  getNetWorth: () => bigint;
  getBudgetTree: () => CategoryNode[];
  getGoalsProgress: () => (SavingGoal & { progress: GoalProgressSummary })[];
  getSpendingSummary: () => SpendingSummary;
  getBudgetHealth: () => BudgetHealthSummary;
}

// Initial Seed Data (Standard values loaded if IndexedDB is uninitialized)

import { AuthService } from '@repo/identity';
import { createClient, Session as SupabaseSession } from '@supabase/supabase-js';

const supabaseUrl = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_URL : undefined;
const supabaseAnonKey = typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY : undefined;

export const supabase = (supabaseUrl && supabaseAnonKey)
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : undefined;

export const authService = new AuthService(supabase);

function mapSupabaseSession(sbSession: SupabaseSession): UserSession {
  const user = sbSession.user;
  const email = user.email || '';
  const metaName = user.user_metadata?.full_name || user.user_metadata?.name;
  return {
    id: user.id,
    email,
    name: metaName || (email ? email.split('@')[0] : 'User'),
    avatar_url: user.user_metadata?.avatar_url || '',
    isGuest: false,
  };
}

let authSubscriptionInitialized = false;

export const DEFAULT_GUEST_SESSION: UserSession = {
  id: 'guest',
  email: '',
  name: '',
  avatar_url: '',
  isGuest: true
};

export const getUserKey = (session: UserSession | null): string => {
  if (!session || session.isGuest || !session.email) return 'richingness_guest_user';
  return session.email;
};

let globalRepository: IRepository | null = null;
let activeSyncEngine: SyncEngine | null = null;
let activeSyncWorker: BackgroundSyncWorker | null = null;

const STORAGE_INCOME_KEY = 'richingness_income_sources_v1';
const STORAGE_SPENDS_KEY = 'richingness_scheduled_spends_v1';

export const DEFAULT_INCOME_SOURCES: IncomeSource[] = [
  {
    id: 'inc-salary',
    name: 'Primary Salary',
    amount: 50000,
    frequency: 'MONTHLY',
    dayOfMonth: 1,
    targetAccountId: 'GLOBAL',
    allocationMode: 'SPREAD',
    isActive: true
  },
  {
    id: 'inc-freelance',
    name: 'Freelance & Consulting',
    amount: 15000,
    frequency: 'MONTHLY',
    dayOfMonth: 15,
    targetAccountId: 'GLOBAL',
    allocationMode: 'SPREAD',
    isActive: true
  }
];

export const DEFAULT_SCHEDULED_SPENDS: ScheduledSpend[] = [
  {
    id: 'spend-rent-emi',
    name: 'Home Rent / Housing EMI',
    amount: 15000,
    frequency: 'MONTHLY',
    dueDay: 5,
    accountId: '',
    categoryId: 'cat-needs',
    status: 'ACTIVE',
    nextDueDate: '5th of each month'
  },
  {
    id: 'spend-vehicle-emi',
    name: 'Vehicle Loan EMI',
    amount: 6500,
    frequency: 'MONTHLY',
    dueDay: 10,
    accountId: '',
    categoryId: 'cat-needs',
    status: 'ACTIVE',
    nextDueDate: '10th of each month'
  }
];

function loadStoredIncomeSources(): IncomeSource[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_INCOME_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

function loadStoredScheduledSpends(): ScheduledSpend[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_SPENDS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return [];
}

export const useAppStore = create<AppState>((set, get) => ({
  session: DEFAULT_GUEST_SESSION,
  syncStatus: 'offline',
  theme: typeof window !== 'undefined' && localStorage.getItem('richingness_theme') === 'light' ? 'light' : 'dark',
  activeTab: 'dashboard',
  historyAccountFilter: null,
  accounts: [],
  categories: [],
  ledger: [],
  goals: [],
  incomeSources: loadStoredIncomeSources(),
  scheduledSpends: loadStoredScheduledSpends(),

  initializeStore: async (userId: string) => {
    if (typeof window === 'undefined') return;

    if (activeSyncWorker) {
      activeSyncWorker.stop();
      activeSyncWorker = null;
    }

    // 1. Initialize IndexedDB WebRepository
    const repo = new WebRepository();
    const scopedRepo = repo.forUser(userId);

    // 2. Initialize sync components
    const supabaseAdapter = new SupabaseSyncAdapter(supabase);
    const syncEng = new SyncEngine(scopedRepo, supabaseAdapter, 'web-client-device');
    const worker = new BackgroundSyncWorker(syncEng, 15000);

    globalRepository = repo;
    activeSyncEngine = syncEng;
    activeSyncWorker = worker;

    // 3. Register change observers on repository tables
    repo.subscribe(
      ['accounts', 'categories', 'ledger', 'goals'],
      async () => {
        const accounts = await scopedRepo.getAccounts();
        const categories = await scopedRepo.getCategories();
        const ledger = await scopedRepo.getLedger();
        const goals = await scopedRepo.getGoals();
        set({ accounts, categories, ledger, goals });
      }
    );

    // Observe sync engine state changes
    syncEng.onStatusChange((event) => {
      set({ syncStatus: event.state as SyncStatusType });
    });

    // 4. Request persistent browser storage permission (offline-first persistence)
    if (typeof window !== 'undefined') {
      requestStoragePersistence().catch(() => {});
    }

    // 5. Load initial database records
    let accounts = await scopedRepo.getAccounts();
    let categories = await scopedRepo.getCategories();
    let ledger = await scopedRepo.getLedger();
    let goals = await scopedRepo.getGoals();

    // Clean up any test dummy data or legacy seed records if present
    const hasDummyTransactions = ledger.some(l => l.id?.startsWith('op-init-'));
    const isLegacyDemo = accounts.some(a => a.id === 'acct-hdfc' && a.name.includes('HDFC Salary'));
    if (hasDummyTransactions || isLegacyDemo) {
      const rawRepo = scopedRepo as unknown as {
        saveAccount: (record: unknown) => Promise<void>;
        saveCategory: (record: unknown) => Promise<void>;
        saveTransaction: (record: unknown) => Promise<void>;
        saveGoal: (record: unknown) => Promise<void>;
      };
      if (hasDummyTransactions) {
        for (const l of ledger.filter(l => l.id?.startsWith('op-init-'))) {
          await rawRepo.saveTransaction({ ...l, deletedAt: new Date() });
        }
        ledger = await scopedRepo.getLedger();
      }
      if (isLegacyDemo) {
        for (const a of accounts) await rawRepo.saveAccount({ ...a, deletedAt: new Date() });
        for (const c of categories) await rawRepo.saveCategory({ ...c, deletedAt: new Date() });
        for (const l of ledger) await rawRepo.saveTransaction({ ...l, deletedAt: new Date() });
        for (const g of goals) await rawRepo.saveGoal({ ...g, deletedAt: new Date() });
        accounts = [];
        categories = [];
        ledger = [];
        goals = [];
      }
    }

    // New users start with 0 accounts so progressive onboarding is shown.
    // accounts will be populated when the user creates their first account.

    // Deduplicate existing categories in the local database by normalized lowercase name
    const rawRepo = scopedRepo as unknown as { saveCategory: (record: unknown) => Promise<void> };
    const seenCatNames = new Set<string>();
    const cleanedCategories: BudgetCategory[] = [];
    for (const cat of categories) {
      const anyCat = cat as unknown as { deletedAt?: Date; isHidden?: boolean };
      if (anyCat.deletedAt || anyCat.isHidden) continue;
      const lower = cat.name.toLowerCase().trim();
      if (seenCatNames.has(lower)) {
        await rawRepo.saveCategory({ ...cat, deletedAt: new Date(), isHidden: true });
      } else {
        seenCatNames.add(lower);
        cleanedCategories.push(cat);
      }
    }
    categories = cleanedCategories;

    set({ accounts, categories, ledger, goals });

    // 6. Start background sync service only if authenticated
    if (supabase && userId !== 'richingness_guest_user') {
      const schemaCheck = await supabaseAdapter.verifySchema();
      if (schemaCheck.valid) {
        worker.start();
      } else {
        set({ syncStatus: 'offline' });
      }
    } else {
      set({ syncStatus: 'offline' });
    }
  },

  triggerSyncPass: async () => {
    if (activeSyncWorker) {
      await activeSyncWorker.triggerSync();
    }
  },

  initAuth: () => {
    if (!supabase) {
      const currentUser = DEFAULT_GUEST_SESSION;
      set({ session: currentUser });
      get().initializeStore(getUserKey(currentUser));
      return;
    }

    if (!authSubscriptionInitialized) {
      authSubscriptionInitialized = true;
      authService.onAuthStateChange((event, sbSession) => {
        if (sbSession?.user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
          const nextSession = mapSupabaseSession(sbSession);
          const prevSession = get().session;
          if (!prevSession || prevSession.isGuest || prevSession.id !== nextSession.id || prevSession.email !== nextSession.email || prevSession.name !== nextSession.name) {
            set({ session: nextSession });
            get().initializeStore(getUserKey(nextSession));
          }
        } else if (event === 'SIGNED_OUT') {
          const prevSession = get().session;
          if (activeSyncWorker) {
            activeSyncWorker.stop();
          }
          if (!prevSession || !prevSession.isGuest) {
            set({ session: DEFAULT_GUEST_SESSION, syncStatus: 'offline' });
            get().initializeStore(getUserKey(DEFAULT_GUEST_SESSION));
          }
        }
      });
    }

    supabase.auth.getSession().then(({ data: { session: sbSession } }) => {
      if (sbSession?.user) {
        const nextSession = mapSupabaseSession(sbSession);
        set({ session: nextSession });
        get().initializeStore(getUserKey(nextSession));
      } else {
        const currentUser = DEFAULT_GUEST_SESSION;
        set({ session: currentUser });
        get().initializeStore(getUserKey(currentUser));
      }
    }).catch(() => {
      const currentUser = DEFAULT_GUEST_SESSION;
      set({ session: currentUser });
      get().initializeStore(getUserKey(currentUser));
    });
  },

  updateProfile: async (name: string, email?: string) => {
    const current = get().session;
    const updated: UserSession = {
      id: current?.id && current.id !== 'guest' ? current.id : 'usr-active-user',
      name,
      email: email || current?.email || '',
      avatar_url: current?.avatar_url || '',
      isGuest: false
    };
    if (typeof window !== 'undefined') {
      localStorage.setItem('richingness_session', JSON.stringify(updated));
    }
    set({ session: updated });
  },

  wipeAllSiteData: async () => {
    // 1. Wipe IndexedDB completely
    try {
      if (globalRepository && 'closeAndWipe' in (globalRepository as unknown as Record<string, unknown>)) {
        await (globalRepository as unknown as { closeAndWipe: () => Promise<void> }).closeAndWipe();
      }
    } catch (e) {
      console.warn('Failed to close/wipe repository:', e);
    }

    if (typeof window !== 'undefined') {
      // 2. Clear all localStorage and sessionStorage
      try {
        localStorage.clear();
        sessionStorage.clear();
      } catch (e) {
        console.warn('Failed to clear storage:', e);
      }

      // 3. Delete IndexedDB databases
      try {
        if ('indexedDB' in window) {
          const dbNames = ['RichingnessDB', 'richingness'];
          if (typeof window.indexedDB.databases === 'function') {
            try {
              const dbs = await window.indexedDB.databases();
              for (const db of dbs) {
                if (db.name && !dbNames.includes(db.name)) dbNames.push(db.name);
              }
            } catch {
              // Ignore databases listing errors
            }
          }
          for (const name of dbNames) {
            await new Promise<void>((resolve) => {
              try {
                const req = window.indexedDB.deleteDatabase(name);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
                setTimeout(resolve, 300);
              } catch {
                resolve();
              }
            });
          }
        }
      } catch (e) {
        console.warn('Failed to delete IndexedDB databases:', e);
      }

      // 4. Reset in-memory Zustand store
      set({
        session: DEFAULT_GUEST_SESSION,
        syncStatus: 'offline',
        theme: 'dark',
        activeTab: 'dashboard',
        historyAccountFilter: null,
        accounts: [],
        categories: [],
        ledger: [],
        goals: [],
        incomeSources: [],
        scheduledSpends: []
      });

      // 5. Force a hard reload to clean route
      const cleanUrl = window.location.origin + window.location.pathname;
      window.location.replace(cleanUrl);
      setTimeout(() => {
        window.location.reload();
      }, 50);
      return;
    }

    // 4. Reset in-memory Zustand store (SSR fallback)
    set({
      session: DEFAULT_GUEST_SESSION,
      syncStatus: 'offline',
      theme: 'dark',
      activeTab: 'dashboard',
      historyAccountFilter: null,
      accounts: [],
      categories: [],
      ledger: [],
      goals: [],
      incomeSources: [],
      scheduledSpends: []
    });
  },

  resetDatabaseToDefaults: async () => {
    await get().wipeAllSiteData();
  },

  exportAllData: async () => {
    const session = get().session;
    if (!globalRepository) return '{}';
    const userKey = getUserKey(session);
    const scopedRepo = globalRepository.forUser(userKey);

    const accounts = await scopedRepo.getAccounts();
    const categories = await scopedRepo.getCategories();
    const ledger = await scopedRepo.getLedger();
    const goals = await scopedRepo.getGoals();

    const payload = {
      app: 'Richingness',
      version: '1.0.0',
      exportedAt: new Date().toISOString(),
      userKey,
      data: {
        accounts,
        categories,
        ledger,
        goals
      }
    };

    return JSON.stringify(payload, (_key, value) => {
      if (typeof value === 'bigint') {
        return value.toString();
      }
      return value;
    }, 2);
  },

  importAllData: async (jsonStr: string) => {
    try {
      const parsed = JSON.parse(jsonStr);
      const data = parsed.data || parsed;
      const session = get().session;
      if (!globalRepository) return { success: false, count: 0, error: 'Repository not ready' };
      const userKey = getUserKey(session);
      const scopedRepo = globalRepository.forUser(userKey);

      let count = 0;

      if (Array.isArray(data.accounts)) {
        for (const a of data.accounts) {
          if (a.id && a.name) {
            await scopedRepo.saveAccount({
              id: a.id,
              name: a.name,
              type: a.type || 'checking',
              currency: a.currency || 'INR'
            });
            count++;
          }
        }
      }

      if (Array.isArray(data.categories)) {
        for (const c of data.categories) {
          if (c.id && c.name) {
            await scopedRepo.saveCategory({
              id: c.id,
              name: c.name,
              parentId: c.parentId || null,
              rolloverMode: c.rolloverMode || 'none',
              budgetAmount: BigInt(c.budgetAmount || 0),
              priority: c.priority || 1,
              isIncome: !!c.isIncome,
              isHidden: !!c.isHidden,
              sortOrder: c.sortOrder || 1
            });
            count++;
          }
        }
      }

      if (Array.isArray(data.ledger)) {
        for (const l of data.ledger) {
          if (l.id && l.accountId) {
            await scopedRepo.saveTransaction({
              id: l.id,
              accountId: l.accountId,
              type: l.type,
              amount: BigInt(l.amount || 0),
              currency: l.currency || 'INR',
              exchangeRate: Number(l.exchangeRate || 1.0),
              date: new Date(l.date || Date.now()),
              referenceId: l.referenceId || null
            });
            count++;
          }
        }
      }

      if (Array.isArray(data.goals)) {
        for (const g of data.goals) {
          if (g.id && g.name) {
            await scopedRepo.saveGoal({
              id: g.id,
              name: g.name,
              targetAmount: BigInt(g.targetAmount || 0),
              currentAmount: BigInt(g.currentAmount || 0),
              monthlyContribution: BigInt(g.monthlyContribution || 0),
              targetDate: g.targetDate ? new Date(g.targetDate) : undefined,
              linkedCategoryId: g.linkedCategoryId || undefined
            });
            count++;
          }
        }
      }

      // Re-load the store tables
      await get().initializeStore(userKey);
      return { success: true, count };
    } catch (err: unknown) {
      return { success: false, count: 0, error: err instanceof Error ? err.message : 'Invalid backup format' };
    }
  },

  logout: async () => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('richingness_demo_session');
    }
    if (activeSyncWorker) {
      activeSyncWorker.stop();
    }
    await authService.signOut().catch(() => {});
    set({ session: DEFAULT_GUEST_SESSION, syncStatus: 'offline' });
    await get().initializeStore('richingness_guest_user');
  },

  setActiveTab: (activeTab) => set({ activeTab }),
  setTheme: (theme: 'dark' | 'light') => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('richingness_theme', theme);
        if (theme === 'light') {
          document.documentElement.classList.add('theme-light');
          document.documentElement.classList.remove('dark');
        } else {
          document.documentElement.classList.remove('theme-light');
          document.documentElement.classList.add('dark');
        }
      } catch {
        // ignore
      }
    }
    set({ theme });
  },
  setSettingsSubView: (settingsSubView) => set({ settingsSubView }),
  openSettingsAllocations: (initialTab = 'global') => set({
    activeTab: 'settings',
    settingsSubView: 'account-categories',
    settingsInitialTab: initialTab
  }),
  setHistoryAccountFilter: (historyAccountFilter) => set({ historyAccountFilter }),
  navigateToAccountHistory: (accountId) => set({
    activeTab: 'transactions',
    historyAccountFilter: accountId
  }),
  setSyncStatus: (syncStatus) => set({ syncStatus }),

  addAccount: async (name, type, currency) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));

    const newAcct: Account = {
      id: `acc-${Date.now()}`,
      name,
      type,
      currency
    };

    await scopedRepo.saveAccount(newAcct);

    if (activeSyncEngine) {
      await activeSyncEngine.enqueueOperation('accounts', 'insert', newAcct as unknown as Record<string, unknown>);
    }
  },

  updateAccountName: async (accountId: string, newName: string) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));

    const acct = get().accounts.find(a => a.id === accountId);
    if (!acct) return;

    const updated: Account = { ...acct, name: newName.trim() };
    await scopedRepo.saveAccount(updated);

    if (activeSyncEngine) {
      await activeSyncEngine.enqueueOperation('accounts', 'update', updated as unknown as Record<string, unknown>);
    }
  },

  deleteAccount: async (accountId: string) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));
    const rawRepo = scopedRepo as unknown as { saveAccount: (a: unknown) => Promise<void> };

    const acct = get().accounts.find(a => a.id === accountId);
    if (!acct) return;

    await rawRepo.saveAccount({
      ...acct,
      deletedAt: new Date()
    });

    if (activeSyncEngine) {
      await activeSyncEngine.enqueueOperation('accounts', 'delete', { id: accountId } as unknown as Record<string, unknown>);
    }

    set(state => ({
      accounts: state.accounts.filter(a => a.id !== accountId)
    }));
  },

  addTransaction: async (accountId, type, amount, currency, categoryOrTargetId, merchantName, toAccountId = null, purpose) => {
    // Keep what the user typed (shop / person / note) so History can show it. Placeholder text isn't a real note.
    const rawNote = (merchantName && merchantName !== 'Merchant' ? merchantName : purpose) || '';
    const note = rawNote.trim() ? rawNote.trim().slice(0, 120) : null;
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));
    const id = `op-${Date.now()}`;
    const date = new Date();

    if (type === 'TRANSFER_OUT' && toAccountId) {
      const transferOps = createTransferOperations(
        id,
        accountId,
        toAccountId,
        amount,
        currency,
        1.0,
        date
      ).map(op => ({ ...op, note }));

      await scopedRepo.runInTransaction(async (txn) => {
        for (const op of transferOps) {
          await txn.saveTransaction(op);
          if (activeSyncEngine) {
            await activeSyncEngine.enqueueOperation('ledger', 'insert', op as unknown as Record<string, unknown>);
          }
        }
      });
      set(state => {
        const existingIds = new Set(state.ledger.map(l => l.id));
        const newOps = transferOps.filter(op => !existingIds.has(op.id));
        return { ledger: [...state.ledger, ...newOps] };
      });
      return;
    }

    const newOp: LedgerOperation & { note?: string | null } = {
      id,
      accountId,
      type,
      amount,
      currency,
      exchangeRate: 1.0,
      date,
      referenceId: categoryOrTargetId,
      toAccountId,
      note
    };

    await scopedRepo.runInTransaction(async (txn) => {
      await txn.saveTransaction(newOp);
      if (activeSyncEngine) {
        await activeSyncEngine.enqueueOperation('ledger', 'insert', newOp as unknown as Record<string, unknown>);
      }

      // If it is a contribution to a Saving Goal, update the Goal balance atomically
      if (categoryOrTargetId && typeof categoryOrTargetId === 'string' && categoryOrTargetId.startsWith('goal-') && type === 'EXPENSE') {
        const goal = get().goals.find(g => g.id === categoryOrTargetId);
        if (goal) {
          const updatedGoal = { ...goal, currentAmount: goal.currentAmount + amount };
          await txn.saveGoal(updatedGoal);
          if (activeSyncEngine) {
            await activeSyncEngine.enqueueOperation('goals', 'update', updatedGoal as unknown as Record<string, unknown>);
          }
        }
      }
    });

    set(state => {
      const exists = state.ledger.some(l => l.id === newOp.id);
      return {
        ledger: exists ? state.ledger : [...state.ledger, newOp],
        goals: (categoryOrTargetId && typeof categoryOrTargetId === 'string' && categoryOrTargetId.startsWith('goal-') && type === 'EXPENSE')
          ? state.goals.map(g => g.id === categoryOrTargetId ? { ...g, currentAmount: g.currentAmount + amount } : g)
          : state.goals
      };
    });
  },

  addCategory: async (name: string, budgetAmount = 0n, parentId: string | null = null) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));

    const existingCats = get().categories;
    const cleanName = name.trim();
    const existing = existingCats.find(c => c.name.toLowerCase() === cleanName.toLowerCase());

    if (existing) {
      const updated: BudgetCategory = {
        ...existing,
        budgetAmount: budgetAmount > 0n ? budgetAmount : existing.budgetAmount,
        parentId: parentId !== undefined ? parentId : existing.parentId
      };
      await scopedRepo.saveCategory(updated);
      if (activeSyncEngine) {
        await activeSyncEngine.enqueueOperation('categories', 'update', updated as unknown as Record<string, unknown>);
      }
      return;
    }

    const newCategory: BudgetCategory = {
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      parentId: parentId || null,
      name: cleanName,
      rolloverMode: 'carry',
      budgetAmount,
      priority: 3,
      isIncome: false,
      isHidden: false,
      sortOrder: existingCats.length + 1
    };

    await scopedRepo.saveCategory(newCategory);

    if (activeSyncEngine) {
      await activeSyncEngine.enqueueOperation('categories', 'insert', newCategory as unknown as Record<string, unknown>);
    }
  },

  syncCategoryAllocations: async (allocations: { name: string; percentage: number }[]) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));

    const rawRepo = scopedRepo as unknown as { saveCategory: (c: unknown) => Promise<void> };
    const currentCats = await scopedRepo.getCategories();

    // 1. Deduplicate existing categories by lowercased name: keep first occurrence, soft-delete duplicates
    const seenNames = new Set<string>();
    for (const cat of currentCats) {
      const anyCat = cat as unknown as { deletedAt?: Date; isHidden?: boolean };
      if (anyCat.deletedAt || anyCat.isHidden) continue;
      const lower = cat.name.toLowerCase().trim();
      if (seenNames.has(lower)) {
        await rawRepo.saveCategory({
          ...cat,
          isHidden: true,
          deletedAt: new Date()
        });
      } else {
        seenNames.add(lower);
      }
    }

    // Refresh after cleanup
    const dedupedCats = (await scopedRepo.getCategories()).filter(c => {
      const anyC = c as unknown as { deletedAt?: Date; isHidden?: boolean };
      return !anyC.deletedAt && !anyC.isHidden;
    });

    // 2. Upsert each allocation
    for (const alloc of allocations) {
      const cleanName = alloc.name.trim();
      const existing = dedupedCats.find(c => c.name.toLowerCase() === cleanName.toLowerCase());
      const budgetAmount = BigInt(Math.round(alloc.percentage * 100));

      if (existing) {
        const updated = { ...existing, budgetAmount };
        await rawRepo.saveCategory(updated);
      } else {
        const newCat: BudgetCategory = {
          id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          parentId: null,
          name: cleanName,
          rolloverMode: 'carry',
          budgetAmount,
          priority: 3,
          isIncome: false,
          isHidden: false,
          sortOrder: dedupedCats.length + 1
        };
        await rawRepo.saveCategory(newCat);
      }
    }

    // Refresh store tables
    await get().initializeStore(getUserKey(session));
  },

  updateAllocation: async (categoryId, amount) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));

    const cat = get().categories.find(c => c.id === categoryId);
    if (!cat) return;

    const updated = { ...cat, budgetAmount: amount };
    await scopedRepo.saveCategory(updated);
    // Update the in-memory list too, so the screen shows the new share right away.
    set(state => ({ categories: state.categories.map(c => (c.id === categoryId ? updated : c)) }));

    if (activeSyncEngine) {
      await activeSyncEngine.enqueueOperation('categories', 'update', updated as unknown as Record<string, unknown>);
    }
  },

  triggerRecovery: async (targetCategoryId, deficitAmount) => {
    const state = get();
    // Category moves are book-keeping inside the budget; attach them to the user's first live account.
    const recoveryAccountId = state.accounts[0]?.id;
    if (!recoveryAccountId) return;

    // Same balances as the Home cards, so the suggestion matches what each category really has.
    const sources: RecoverySource[] = recoverySources(
      state.categories,
      state.ledger,
      new Set(state.accounts.map(a => a.id)),
      targetCategoryId
    );
    const moves = recommendRecovery(targetCategoryId, deficitAmount, sources);

    // Record each move as a normal borrow, so it shows as "Repay" and can be paid back from the Repay sheet.
    for (const move of moves) {
      await get().borrowFromCategory(move.fromCategoryId, targetCategoryId, move.amount, recoveryAccountId);
    }
  },

  addGoal: async (name, targetAmount, monthlyContribution, targetDate, linkedCategoryId) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));

    const newGoal: SavingGoal = {
      id: `goal-${Date.now()}`,
      name,
      targetAmount,
      currentAmount: 0n,
      monthlyContribution,
      targetDate: targetDate || undefined,
      linkedCategoryId: linkedCategoryId || undefined
    };

    await scopedRepo.saveGoal(newGoal);

    if (activeSyncEngine) {
      await activeSyncEngine.enqueueOperation('goals', 'insert', newGoal as unknown as Record<string, unknown>);
    }
  },

  addIncomeSource: (source) => {
    const newSource: IncomeSource = {
      ...source,
      id: `inc-${Date.now()}`
    };
    const updated = [...get().incomeSources, newSource];
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_INCOME_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ incomeSources: updated });
  },

  deleteIncomeSource: (id) => {
    const updated = get().incomeSources.filter(s => s.id !== id);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_INCOME_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ incomeSources: updated });
  },

  updateIncomeSource: (id, updates) => {
    const updated = get().incomeSources.map(s => s.id === id ? { ...s, ...updates } : s);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_INCOME_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ incomeSources: updated });
  },

  addScheduledSpend: (spend) => {
    const newSpend: ScheduledSpend = {
      ...spend,
      id: `spend-${Date.now()}`,
      status: 'ACTIVE'
    };
    const updated = [...get().scheduledSpends, newSpend];
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_SPENDS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ scheduledSpends: updated });
  },

  deleteScheduledSpend: (id) => {
    const updated = get().scheduledSpends.filter(s => s.id !== id);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_SPENDS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ scheduledSpends: updated });
  },

  updateScheduledSpend: (id, updates) => {
    const updated = get().scheduledSpends.map(s => s.id === id ? { ...s, ...updates } : s);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_SPENDS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ scheduledSpends: updated });
  },

  payScheduledSpendEarly: async (id) => {
    const spends = get().scheduledSpends;
    const target = spends.find(s => s.id === id);
    if (!target) return;

    const accounts = get().accounts;
    const targetAccountId = target.accountId || (accounts[0] ? accounts[0].id : '');
    if (!targetAccountId) return;

    const amountPaise = BigInt(Math.round(target.amount * 100));

    await get().addTransaction(
      targetAccountId,
      'EXPENSE',
      amountPaise,
      'INR',
      target.categoryId || '',
      target.name,
      null,
      'EMI / Scheduled Bill (Paid Early)'
    );

    const updated = spends.map(s => {
      if (s.id === id) {
        return {
          ...s,
          status: 'PAID_EARLY' as const,
          lastPaidDate: new Date().toISOString()
        };
      }
      return s;
    });

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_SPENDS_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ scheduledSpends: updated });
  },

  depositFromIncomeSource: async (sourceId, customAmount) => {
    const sources = get().incomeSources;
    const src = sources.find(s => s.id === sourceId);
    if (!src) return;

    const accounts = get().accounts;
    const targetAccountId = (src.targetAccountId && src.targetAccountId !== 'GLOBAL')
      ? src.targetAccountId
      : (accounts[0] ? accounts[0].id : '');
    if (!targetAccountId) return;

    const finalAmount = customAmount !== undefined && customAmount > 0 ? customAmount : src.amount;
    const amountPaise = BigInt(Math.round(finalAmount * 100));

    await get().addTransaction(
      targetAccountId,
      'INCOME',
      amountPaise,
      'INR',
      src.allocationMode === 'DIRECT_CATEGORY' ? (src.targetCategoryId || '') : '',
      src.name,
      null,
      src.allocationMode === 'DIRECT_CATEGORY' ? 'Direct Category Deposit' : 'Dynamic Category Spread'
    );

    const updated = sources.map(s => {
      if (s.id === sourceId) {
        return { ...s, lastProcessedDate: new Date().toISOString() };
      }
      return s;
    });

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_INCOME_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
    }
    set({ incomeSources: updated });
  },

  borrowFromCategory: async (fromCategoryId, toCategoryId, amountPaise, accountId) => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));
    // Unique per move: "Repay all" records several moves back to back, often in the same millisecond,
    // and saving reuses the id as the key (a repeated id would overwrite the earlier move).
    // The debit and credit share the suffix so the Repay sheet can pair them.
    const timestamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const debitOp: LedgerOperation = {
      id: `op-borrow-debit-${timestamp}`,
      accountId,
      type: 'ADJUSTMENT',
      amount: -amountPaise,
      currency: 'INR',
      exchangeRate: 1.0,
      date: new Date(),
      referenceId: fromCategoryId
    };
    const creditOp: LedgerOperation = {
      id: `op-borrow-credit-${timestamp}`,
      accountId,
      type: 'ADJUSTMENT',
      amount: amountPaise,
      currency: 'INR',
      exchangeRate: 1.0,
      date: new Date(),
      referenceId: toCategoryId
    };
    await scopedRepo.runInTransaction(async (txn) => {
      for (const op of [debitOp, creditOp]) {
        await txn.saveTransaction(op);
        if (activeSyncEngine) {
          await activeSyncEngine.enqueueOperation('ledger', 'insert', op as unknown as Record<string, unknown>);
        }
      }
    });
    set(state => {
      const existingIds = new Set(state.ledger.map(l => l.id));
      const newOps = [debitOp, creditOp].filter(op => !existingIds.has(op.id));
      return { ledger: [...state.ledger, ...newOps] };
    });
  },

  resetMonthlyExpenses: async () => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));
    const currentLedger = get().ledger;
    // Only this month's spends (and this month's borrowing between categories) — earlier months stay as history.
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const isThisMonth = (op: LedgerOperation) => new Date(op.date).getTime() >= monthStart;
    const toRemove = currentLedger.filter(op => (op.type === 'EXPENSE' || op.type === 'ADJUSTMENT') && isThisMonth(op));
    const removeIds = new Set(toRemove.map(op => op.id));
    await scopedRepo.runInTransaction(async (txn) => {
      for (const op of toRemove) {
        await txn.saveTransaction({ ...op, deletedAt: new Date().toISOString() } as unknown as LedgerOperation);
      }
    });
    set({ ledger: currentLedger.filter(op => !removeIds.has(op.id)) });
  },

  resetAccountLedger: async () => {
    const session = get().session;
    if (!globalRepository || !session) return;
    const scopedRepo = globalRepository.forUser(getUserKey(session));
    const currentLedger = get().ledger;
    await scopedRepo.runInTransaction(async (txn) => {
      for (const op of currentLedger) {
        await txn.saveTransaction({ ...op, deletedAt: new Date().toISOString() } as unknown as LedgerOperation);
      }
    });
    set({ ledger: [] });
    // Money parked in Default Category was tracked here too; clear it with the ledger.
    if (typeof window !== 'undefined') {
      try { localStorage.removeItem('richingness_unallocated_by_account_v1'); } catch { /* ignore */ }
    }
  },

  resetAllData: async () => {
    await get().wipeAllSiteData();
  },

  getBalances: () => {
    const state = get();
    return computeAccountBalances(state.accounts, state.ledger);
  },

  getNetWorth: () => {
    const state = get();
    const bals = state.getBalances();
    // Every amount is recorded in rupees today, so don't convert any account (USD used to be multiplied by 83.5).
    const rates: Record<string, number> = { INR: 1.0 };
    for (const acc of state.accounts) rates[acc.currency] = 1.0;
    const summary = calculateNetWorth(state.accounts, bals, rates);
    return summary.netWorth;
  },

  getBudgetTree: () => {
    const state = get();
    
    // budgetAmount holds each category's share (percent × 100), not money — use the same numbers as the Home cards.
    const amounts = budgetTreeAmounts(state.categories, state.ledger, new Set(state.accounts.map(a => a.id)));

    const tree = buildCategoryTree(state.categories);
    aggregateCategoryTree(tree, amounts.spent, amounts.assigned);
    return tree;
  },

  getGoalsProgress: () => {
    const state = get();
    return state.goals.map(g => {
      const progress = calculateGoalProgress(g, new Date());
      return {
        ...g,
        progress
      };
    });
  },

  getSpendingSummary: () => {
    const state = get();
    const mappedTxs = state.ledger
      .filter(op => op.type === 'EXPENSE')
      .map(op => {
        const cat = state.categories.find(c => c.id === op.referenceId);
        return {
          categoryId: op.referenceId || 'misc',
          categoryName: cat ? cat.name : 'Uncategorized',
          merchantName: 'Merchant',
          amountInBase: op.amount
        };
      });
    return generateSpendingSummary(mappedTxs);
  },

  getBudgetHealth: () => {
    const state = get();
    const tree = state.getBudgetTree();

    let totalBudgeted = 0n;
    let totalSpent = 0n;

    const sumNodes = (nodes: CategoryNode[]) => {
      for (const n of nodes) {
        if (n.parentId === undefined) { 
          totalBudgeted += n.totalBudgetAmount;
          totalSpent += n.totalSpentAmount;
        }
      }
    };
    sumNodes(tree);

    return generateBudgetHealthSummary(totalBudgeted, totalSpent);
  }
}));
