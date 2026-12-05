import { create } from 'zustand';
import {
  buildCategoryTree,
  aggregateCategoryTree,
  recommendRecovery,
  BudgetCategory,
  CategoryNode,
  RecoverySource,
  BorrowRecord,
  RepaymentMode,
  borrowOpIds,
  moveOpIds,
  openBorrows,
  planRepayments
} from '@repo/module-budget';

import {
  computeAccountBalances,
  calculateNetWorth,
  createTransferOperations,
  createReversal,
  reversedIds,
  isReversal,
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
import { IRepository, IScopedRepository, GenericTable, GenericRecord } from '@repo/database';
import { track, deviceInfo, clearCloudUnavailable } from './telemetry';
import { requestStoragePersistence } from './storageService';
import { budgetTreeAmounts, recoverySources, categoryMoney } from '../components/categoryShares';

export type TabId = 'dashboard' | 'accounts' | 'budget' | 'transactions' | 'goals' | 'reports' | 'settings' | 'recurring' | 'borrowed';
export const TAB_IDS: TabId[] = ['dashboard', 'accounts', 'budget', 'transactions', 'goals', 'reports', 'settings', 'recurring', 'borrowed'];
export type SyncStatusType = 'offline' | 'connecting' | 'pulling' | 'pushing' | 'synced' | 'failed' | 'conflict' | 'syncing' | 'pending';

export type AppRole = 'user' | 'admin' | 'support';

export interface AlertPrefs {
  almostUsedUp: boolean;
  overspent: boolean;
  billsDue: boolean;
  repaymentDue: boolean;
}
export const DEFAULT_ALERT_PREFS: AlertPrefs = { almostUsedUp: true, overspent: true, billsDue: true, repaymentDue: true };

export interface RecoveryEvent {
  id: string;
  categoryId: string;
  deficit: bigint;
  resolution: 'borrow' | 'move';
  sourceCategoryId: string;
  amount: bigint;
  mode?: RepaymentMode;
  createdAt: string;
}

export interface BorrowRepayment {
  id: string;
  lenderCategoryId: string;
  borrowerCategoryId: string;
  amount: bigint;
  trigger: 'manual' | 'auto' | 'flexible';
  createdAt: string;
}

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
  amount: bigint; // paise
  frequency: 'ONE_TIME' | 'MONTHLY' | 'BI_WEEKLY' | 'WEEKLY';
  dayOfMonth?: number; // 1-31
  targetAccountId: string | 'GLOBAL';
  /** SPREAD = split across categories by their shares (the paycheck auto-allocation rule). */
  allocationMode: 'SPREAD' | 'DIRECT_CATEGORY';
  targetCategoryId?: string;
  isActive: boolean;
  lastProcessedDate?: string;
}

export interface ScheduledSpend {
  id: string;
  name: string;
  amount: bigint; // paise
  frequency: 'MONTHLY' | 'QUARTERLY' | 'YEARLY' | 'ONE_TIME';
  dueDay: number; // 1-31
  accountId: string;
  categoryId: string;
  status: 'ACTIVE' | 'PAID' | 'PAID_EARLY';
  /** BILL (utilities, rent), EMI (loan instalment) or SUBSCRIPTION. */
  kind?: 'BILL' | 'EMI' | 'SUBSCRIPTION';
  startDate?: string;
  lastPaidDate?: string;
  /** Legacy display string; the real next date comes from nextDueDate() in @repo/module-budget. */
  nextDueDate?: string;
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
  borrowRecords: BorrowRecord[];
  borrowRepayments: BorrowRepayment[];
  recoveryEvents: RecoveryEvent[];
  /** Synced key/value settings (alert prefs, unallocated money per account, …). */
  settings: Record<string, unknown>;
  syncError: string | null;
  pendingChanges: number;
  lastSyncedAt: string | null;
  storeReady: boolean;
  /** From richingness.profiles via touch_last_seen(); suspended accounts are read-only in the cloud. */
  accountStatus: 'active' | 'suspended';
  accountRole: AppRole;

  // Storage & Sync Controllers
  initializeStore: (userId: string) => Promise<void>;
  triggerSyncPass: () => Promise<void>;
  setSetting: (key: string, value: unknown) => Promise<void>;
  getAlertPrefs: () => AlertPrefs;
  reverseTransaction: (opId: string) => Promise<void>;
  repayBorrow: (lenderId: string, borrowerId: string, amount: bigint, trigger?: BorrowRepayment['trigger']) => Promise<void>;
  changeBorrowPlan: (lenderId: string, borrowerId: string, mode: RepaymentMode) => Promise<void>;
  runAutoRepayments: (modes: RepaymentMode[], available: (categoryId: string) => bigint) => Promise<number>;
  recordRecovery: (event: Omit<RecoveryEvent, 'id' | 'createdAt'>) => Promise<void>;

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
  addIncomeSource: (source: Omit<IncomeSource, 'id'>) => Promise<void>;
  updateIncomeSource: (id: string, updates: Partial<IncomeSource>) => Promise<void>;
  deleteIncomeSource: (id: string) => Promise<void>;
  addScheduledSpend: (spend: Omit<ScheduledSpend, 'id' | 'status'>) => Promise<void>;
  updateScheduledSpend: (id: string, updates: Partial<ScheduledSpend>) => Promise<void>;
  deleteScheduledSpend: (id: string) => Promise<void>;
  payScheduledSpendEarly: (id: string) => Promise<void>;
  /** customAmount in paise. */
  depositFromIncomeSource: (sourceId: string, customAmount?: bigint) => Promise<void>;
  borrowFromCategory: (
    fromCategoryId: string,
    toCategoryId: string,
    amountPaise: bigint,
    accountId: string,
    options?: { kind?: 'borrow' | 'repayment' | 'move'; mode?: RepaymentMode; source?: string }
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
let unsubscribeRepo: (() => void) | null = null;

let activeUserKey: string | null = null;
const GUEST_KEY = 'richingness_guest_user';
export const APP_VERSION = '1.0.0';

/**
 * Mirrors the Supabase access token into a first-party cookie so the Next.js middleware can check
 * admin rights server-side before serving /admin. The token already lives in localStorage, so this
 * adds no new exposure; it expires with the token and is cleared on sign-out.
 */
function syncAuthCookie(on: boolean) {
  if (typeof document === 'undefined') return;
  const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : '';
  if (!on || !supabase) {
    document.cookie = `rch-at=; Max-Age=0; path=/; SameSite=Lax${secure}`;
    return;
  }
  supabase.auth.getSession().then(({ data }) => {
    const token = data.session?.access_token;
    const maxAge = Math.max(60, (data.session?.expires_at ?? 0) - Math.floor(Date.now() / 1000));
    if (token) document.cookie = `rch-at=${token}; Max-Age=${maxAge}; path=/; SameSite=Lax${secure}`;
  }).catch(() => {});
}

/** Register this browser in richingness.devices (admin: devices by platform, user device count). */
async function registerDevice(repo: IScopedRepository) {
  if (!activeSyncEngine || !supabase) return;
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) return;
  const info = deviceInfo();
  const now = new Date();
  const existing = (await repo.getDevices()).find(d => d.deviceId === info.deviceId);
  const record = {
    deviceId: info.deviceId,
    userId: uid,
    platform: info.platform,
    platformVersion: info.platformVersion,
    deviceName: info.deviceName,
    appVersion: APP_VERSION,
    lastSeen: now,
    syncVersion: '2',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  await repo.saveDevice(record);
  await activeSyncEngine.enqueueOperation('devices', 'update', { ...record, lastSeen: now.toISOString(), createdAt: new Date(record.createdAt).toISOString() });
}

/**
 * Small, content-free health report for the admin Support screen: sync state, last error and
 * app version. Never includes amounts, names or any ledger content.
 */
let lastDiagnosticsAt = 0;
async function reportDiagnostics(state: string, error: string | null, pending: number) {
  if (!supabase || !activeUserKey || activeUserKey === GUEST_KEY) return;
  const nowMs = Date.now();
  if (state === 'synced' && nowMs - lastDiagnosticsAt < 5 * 60_000) return;
  lastDiagnosticsAt = nowMs;
  const { data } = await supabase.auth.getSession();
  const uid = data.session?.user?.id;
  if (!uid) return;
  const info = deviceInfo();
  await supabase.schema('richingness').from('client_diagnostics').upsert({
    user_id: uid,
    device_id: info.deviceId,
    platform: info.platform,
    app_version: APP_VERSION,
    sync_status: state,
    last_error: error ? error.slice(0, 500) : null,
    pending_count: pending,
    updated_at: new Date().toISOString()
  }, { onConflict: 'user_id,device_id' });
}

/**
 * Guest → signed-in upgrade. Everything created as a guest on this device moves to the
 * signed-in profile and is queued for upload (a full snapshot, not just the outbox), then the
 * first sync pass pulls whatever the account already has in the cloud and merges by record id.
 * Returns the number of local rows that moved.
 */
async function upgradeGuestData(toKey: string): Promise<number> {
  if (typeof window === 'undefined') return 0;
  const repo = globalRepository ?? new WebRepository();
  const guest = repo.forUser(GUEST_KEY);
  const hasGuestData =
    (await guest.getAccounts()).length > 0 ||
    (await guest.getLedger()).length > 0 ||
    (await guest.getCategories()).length > 0 ||
    (await guest.getRecords('income_sources')).length > 0 ||
    (await guest.getRecords('scheduled_spends')).length > 0;
  if (!hasGuestData) return 0;
  // Make sure localStorage-only data reaches IndexedDB before it moves.
  const prevKey = activeUserKey;
  activeUserKey = GUEST_KEY;
  await migrateLegacyLocalStorage(guest);
  activeUserKey = prevKey;
  const moved = await repo.rekeyUser(GUEST_KEY, toKey);
  const target = repo.forUser(toKey);
  await target.saveMetadata('needsFullSnapshot', '1');
  await target.saveMetadata('guestUpgradedAt', new Date().toISOString());
  return moved;
}

const STORAGE_INCOME_KEY = 'richingness_income_sources_v1';
const STORAGE_SPENDS_KEY = 'richingness_scheduled_spends_v1';
const STORAGE_UNALLOCATED_KEY = 'richingness_unallocated_by_account_v1';
export const SETTING_UNALLOCATED = 'unallocatedByAccount';
export const SETTING_ALERTS = 'alertPrefs';

function newId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Rupees (number, from old localStorage data or a text field) → paise. */
export function rupeesToPaise(r: number | string | bigint | undefined | null): bigint {
  if (typeof r === 'bigint') return r;
  const n = typeof r === 'string' ? parseFloat(r) : (r ?? 0);
  return Number.isFinite(n) ? BigInt(Math.round(n * 100)) : 0n;
}

function scopedRepo(): IScopedRepository | null {
  if (!globalRepository || !activeUserKey) return null;
  return globalRepository.forUser(activeUserKey);
}

/**
 * Save a generic record locally and queue it for the cloud, stamped with one HLC so the local copy
 * and the uploaded copy agree during conflict resolution.
 */
async function persistGeneric(table: GenericTable, record: GenericRecord, op: 'insert' | 'update' | 'delete') {
  const repo = scopedRepo();
  if (!repo) return;
  const stamp = activeSyncEngine ? await activeSyncEngine.stamp() : { hlcTimestamp: '', updatedAt: new Date().toISOString() };
  const stamped: GenericRecord = { ...record, ...stamp, ...(op === 'delete' ? { deletedAt: new Date().toISOString() } : {}) };
  await repo.saveRecord(table, stamped);
  if (activeSyncEngine) await activeSyncEngine.enqueueOperation(table, op, { ...stamped });
}

function readLegacy<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

/**
 * One-time move of data that used to live only in localStorage into IndexedDB + the outbox.
 * Rupee amounts become paise. The localStorage keys are removed afterwards.
 */
async function migrateLegacyLocalStorage(repo: IScopedRepository) {
  if (typeof window === 'undefined') return;
  if (await repo.getMetadata('legacyLocalStorageMigrated')) return;
  const incomes = readLegacy<Array<Record<string, unknown>>>(STORAGE_INCOME_KEY) || [];
  for (const raw of incomes) {
    await persistGeneric('income_sources', { ...raw, id: String(raw.id), amount: rupeesToPaise(raw.amount as number) }, 'insert');
  }
  const spends = readLegacy<Array<Record<string, unknown>>>(STORAGE_SPENDS_KEY) || [];
  for (const raw of spends) {
    await persistGeneric('scheduled_spends', { ...raw, id: String(raw.id), amount: rupeesToPaise(raw.amount as number), kind: raw.kind ?? 'BILL' }, 'insert');
  }
  const unallocated = readLegacy<Record<string, number>>(STORAGE_UNALLOCATED_KEY);
  if (unallocated) {
    await persistGeneric('user_settings', { id: SETTING_UNALLOCATED, value: unallocated }, 'insert');
  }
  try {
    localStorage.removeItem(STORAGE_INCOME_KEY);
    localStorage.removeItem(STORAGE_SPENDS_KEY);
    localStorage.removeItem(STORAGE_UNALLOCATED_KEY);
  } catch { /* ignore */ }
  await repo.saveMetadata('legacyLocalStorageMigrated', new Date().toISOString());
}

/** What each base category can spend right now, in paise (same numbers as the Home cards). */
function availableInCategory(state: { categories: BudgetCategory[]; ledger: LedgerOperation[]; accounts: Account[] }) {
  const money = categoryMoney(state.categories, state.ledger, new Set(state.accounts.map(a => a.id)));
  return (categoryId: string): bigint => {
    const m = money.byId.get(categoryId);
    if (m) return BigInt(Math.round(m.available * 100));
    return 0n;
  };
}

function settingsMap(rows: GenericRecord[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const r of rows) out[r.id] = (r as { value?: unknown }).value;
  return out;
}

export const DEFAULT_INCOME_SOURCES: Array<Omit<IncomeSource, 'amount'> & { amount: number }> = [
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

export const DEFAULT_SCHEDULED_SPENDS: Array<Omit<ScheduledSpend, 'amount'> & { amount: number }> = [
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
  incomeSources: [],
  scheduledSpends: [],
  borrowRecords: [],
  borrowRepayments: [],
  recoveryEvents: [],
  settings: {},
  syncError: null,
  pendingChanges: 0,
  lastSyncedAt: null,
  storeReady: false,
  accountStatus: 'active',
  accountRole: 'user',

  initializeStore: async (userId: string) => {
    if (typeof window === 'undefined') return;

    if (activeSyncWorker) {
      activeSyncWorker.stop();
      activeSyncWorker = null;
    }
    if (unsubscribeRepo) {
      unsubscribeRepo();
      unsubscribeRepo = null;
    }

    // 1. Initialize IndexedDB WebRepository
    const repo = new WebRepository();
    const scopedRepo = repo.forUser(userId);

    // 2. Initialize sync components
    const supabaseAdapter = new SupabaseSyncAdapter(supabase);
    const device = deviceInfo();
    const syncEng = new SyncEngine(scopedRepo, supabaseAdapter, device.deviceId);
    const worker = new BackgroundSyncWorker(syncEng, 15000);

    globalRepository = repo;
    activeSyncEngine = syncEng;
    activeSyncWorker = worker;
    activeUserKey = userId;

    const loadGeneric = async () => {
      const [incomeSources, scheduledSpends, borrowRecords, borrowRepayments, recoveryEvents, settingRows] = await Promise.all([
        scopedRepo.getRecords('income_sources'),
        scopedRepo.getRecords('scheduled_spends'),
        scopedRepo.getRecords('category_borrows'),
        scopedRepo.getRecords('borrow_repayments'),
        scopedRepo.getRecords('recovery_events'),
        scopedRepo.getRecords('user_settings')
      ]);
      set({
        incomeSources: incomeSources as unknown as IncomeSource[],
        scheduledSpends: scheduledSpends as unknown as ScheduledSpend[],
        borrowRecords: borrowRecords as unknown as BorrowRecord[],
        borrowRepayments: borrowRepayments as unknown as BorrowRepayment[],
        recoveryEvents: recoveryEvents as unknown as RecoveryEvent[],
        settings: settingsMap(settingRows)
      });
    };

    // 3. Register change observers on repository tables
    unsubscribeRepo = repo.subscribe(
      ['accounts', 'categories', 'ledger', 'goals', 'income_sources', 'scheduled_spends', 'category_borrows', 'borrow_repayments', 'recovery_events', 'user_settings'],
      async () => {
        if (activeUserKey !== userId) return;
        const accounts = await scopedRepo.getAccounts();
        const categories = await scopedRepo.getCategories();
        const ledger = await scopedRepo.getLedger();
        const goals = await scopedRepo.getGoals();
        set({ accounts, categories, ledger, goals });
        await loadGeneric();
      }
    );

    // Observe sync engine state changes
    syncEng.onStatusChange((event) => {
      set({
        syncStatus: event.state as SyncStatusType,
        syncError: event.state === 'failed' ? event.errorMessage ?? 'Sync failed' : null,
        pendingChanges: event.pendingCount ?? 0,
        lastSyncedAt: event.lastSyncedAt ? new Date(event.lastSyncedAt).toISOString() : get().lastSyncedAt
      });
      if (event.state === 'failed' || event.state === 'synced') {
        reportDiagnostics(event.state, event.errorMessage ?? null, event.pendingCount ?? 0).catch(() => {});
      }
    });

    // Data that used to live only in localStorage moves into the repo (and the outbox) once.
    await migrateLegacyLocalStorage(scopedRepo);
    await loadGeneric();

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

    set({ accounts, categories, ledger, goals, storeReady: true });

    // Flexible repayment plans settle once a month, from whatever the borrower has spare.
    const monthTag = new Date().toISOString().slice(0, 7);
    const lastFlex = get().settings.lastFlexibleRepayMonth as string | undefined;
    if (lastFlex !== monthTag) {
      if (lastFlex) await get().runAutoRepayments(['flexible'], availableInCategory(get())).catch(() => 0);
      await get().setSetting('lastFlexibleRepayMonth', monthTag);
    }

    // 6. Start background sync service only if authenticated
    if (supabase && userId !== GUEST_KEY) {
      const schemaCheck = await supabaseAdapter.verifySchema();
      if (activeUserKey !== userId) return;
      if (schemaCheck.valid) {
        clearCloudUnavailable();
        if (await scopedRepo.getMetadata('needsFullSnapshot')) {
          const queued = await syncEng.enqueueFullSnapshot();
          await scopedRepo.saveMetadata('needsFullSnapshot', '');
          track('guest_upgraded', { rows: queued });
        }
        await registerDevice(scopedRepo).catch(() => {});
        // last_seen_at for admin metrics, and learn whether an admin suspended this account.
        try {
          const { data: me } = await supabase.schema('richingness').rpc('touch_last_seen');
          const status = (me as { status?: string; role?: string } | null)?.status;
          set({ accountStatus: status === 'suspended' ? 'suspended' : 'active', accountRole: ((me as { role?: string } | null)?.role as AppRole) ?? 'user' });
        } catch { /* older schema without profiles */ }
        worker.start();
      } else {
        set({
          syncStatus: 'failed',
          syncError: schemaCheck.missingTables.includes('schema_not_exposed')
            ? 'Cloud schema not exposed yet — see docs/HANDOFF.md'
            : schemaCheck.missingTables.includes('connection_failure')
              ? 'Offline — changes are saved on this device'
              : `Cloud tables missing (${schemaCheck.missingTables.slice(0, 3).join(', ')}) — apply the migrations`
        });
      }
    } else {
      set({ syncStatus: 'offline', syncError: null });
    }
  },

  triggerSyncPass: async () => {
    clearCloudUnavailable();
    if (activeSyncWorker) {
      await activeSyncWorker.triggerSync();
    } else if (activeUserKey && activeUserKey !== GUEST_KEY) {
      await get().initializeStore(activeUserKey);
    }
  },

  setSetting: async (key, value) => {
    set(state => ({ settings: { ...state.settings, [key]: value } }));
    await persistGeneric('user_settings', { id: key, value }, 'update');
  },

  getAlertPrefs: () => ({ ...DEFAULT_ALERT_PREFS, ...((get().settings[SETTING_ALERTS] as Partial<AlertPrefs>) || {}) }),

  reverseTransaction: async (opId) => {
    const repo = scopedRepo();
    if (!repo) return;
    const ledger = get().ledger;
    const original = ledger.find(l => l.id === opId);
    if (!original || isReversal(original) || reversedIds(ledger).has(opId)) return;
    // A transfer is two rows; reverse both halves together.
    const group = original.type === 'TRANSFER_OUT' || original.type === 'TRANSFER_IN'
      ? ledger.filter(l => l.referenceId === original.referenceId && (l.type === 'TRANSFER_OUT' || l.type === 'TRANSFER_IN'))
      : [original];
    const reversals = group.map(op => createReversal(op));
    await repo.runInTransaction(async (txn) => {
      for (const op of reversals) {
        await txn.saveTransaction(op);
        if (activeSyncEngine) await activeSyncEngine.enqueueOperation('ledger', 'insert', { ...op } as unknown as Record<string, unknown>);
      }
      // Undo the goal contribution the original made.
      for (const op of group) {
        if (op.type === 'EXPENSE' && typeof op.referenceId === 'string' && op.referenceId.startsWith('goal-')) {
          const goal = get().goals.find(g => g.id === op.referenceId);
          if (goal) {
            const updatedGoal = { ...goal, currentAmount: goal.currentAmount - op.amount };
            await txn.saveGoal(updatedGoal);
            if (activeSyncEngine) await activeSyncEngine.enqueueOperation('goals', 'update', { ...updatedGoal } as unknown as Record<string, unknown>);
          }
        }
      }
    });
    set(state => ({ ledger: [...state.ledger, ...reversals.filter(r => !state.ledger.some(l => l.id === r.id))] }));
  },

  repayBorrow: async (lenderId, borrowerId, amount, trigger = 'manual') => {
    const accountId = get().accounts[0]?.id;
    if (!accountId || amount <= 0n) return;
    await get().borrowFromCategory(borrowerId, lenderId, amount, accountId, { kind: 'repayment' });
    const rec: BorrowRepayment = {
      id: newId('rpy'),
      lenderCategoryId: lenderId,
      borrowerCategoryId: borrowerId,
      amount,
      trigger,
      createdAt: new Date().toISOString()
    };
    set(state => ({ borrowRepayments: [...state.borrowRepayments, rec] }));
    await persistGeneric('borrow_repayments', rec as unknown as GenericRecord, 'insert');
  },

  changeBorrowPlan: async (lenderId, borrowerId, mode) => {
    // The plan lives on the borrow records between these two categories; update all open ones.
    const targets = get().borrowRecords.filter(r => r.kind === 'borrow' && r.fromCategoryId === lenderId && r.toCategoryId === borrowerId);
    if (targets.length === 0) {
      // Older borrows have no record yet: create one carrying the plan.
      const rec: BorrowRecord = { id: newId('plan'), fromCategoryId: lenderId, toCategoryId: borrowerId, amount: 0n, kind: 'borrow', mode, createdAt: new Date().toISOString(), source: 'plan-change' };
      set(state => ({ borrowRecords: [...state.borrowRecords, rec] }));
      await persistGeneric('category_borrows', rec as unknown as GenericRecord, 'insert');
      return;
    }
    for (const t of targets) {
      const updated = { ...t, mode };
      set(state => ({ borrowRecords: state.borrowRecords.map(r => (r.id === t.id ? updated : r)) }));
      await persistGeneric('category_borrows', updated as unknown as GenericRecord, 'update');
    }
  },

  runAutoRepayments: async (modes, available) => {
    const state = get();
    const borrows = openBorrows(state.ledger, state.borrowRecords);
    const steps = planRepayments(borrows, modes, available);
    for (const s of steps) {
      await get().repayBorrow(s.lenderId, s.borrowerId, s.amount, modes.includes('auto') ? 'auto' : 'flexible');
    }
    return steps.length;
  },

  recordRecovery: async (event) => {
    const rec: RecoveryEvent = { ...event, id: newId('rcv'), createdAt: new Date().toISOString() };
    set(state => ({ recoveryEvents: [...state.recoveryEvents, rec] }));
    await persistGeneric('recovery_events', rec as unknown as GenericRecord, 'insert');
    track('recovery_used', { resolution: event.resolution, mode: event.mode ?? 'none' });
  },

  initAuth: () => {
    if (!supabase) {
      const currentUser = DEFAULT_GUEST_SESSION;
      set({ session: currentUser });
      get().initializeStore(getUserKey(currentUser));
      return;
    }

    const enterSignedIn = async (nextSession: UserSession) => {
      set({ session: nextSession });
      const key = getUserKey(nextSession);
      try {
        const moved = await upgradeGuestData(key);
        if (moved > 0) track('guest_converted', { rows: moved });
      } catch (err) {
        console.warn('Guest upgrade failed; guest data stays on this device', err);
      }
      syncAuthCookie(true);
      await get().initializeStore(key);
    };

    if (!authSubscriptionInitialized) {
      authSubscriptionInitialized = true;
      authService.onAuthStateChange((event, sbSession) => {
        if (sbSession?.user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
          const nextSession = mapSupabaseSession(sbSession);
          const prevSession = get().session;
          syncAuthCookie(true);
          if (!prevSession || prevSession.isGuest || prevSession.id !== nextSession.id || prevSession.email !== nextSession.email || prevSession.name !== nextSession.name) {
            if (event === 'SIGNED_IN') track('signed_in', {});
            void enterSignedIn(nextSession);
          }
        } else if (event === 'SIGNED_OUT') {
          const prevSession = get().session;
          if (activeSyncWorker) {
            activeSyncWorker.stop();
          }
          syncAuthCookie(false);
          if (!prevSession || !prevSession.isGuest) {
            set({ session: DEFAULT_GUEST_SESSION, syncStatus: 'offline' });
            get().initializeStore(getUserKey(DEFAULT_GUEST_SESSION));
          }
        }
      });
    }

    supabase.auth.getSession().then(({ data: { session: sbSession } }) => {
      if (sbSession?.user) {
        void enterSignedIn(mapSupabaseSession(sbSession));
      } else {
        syncAuthCookie(false);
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
        scheduledSpends: [],
        borrowRecords: [],
        borrowRepayments: [],
        recoveryEvents: [],
        settings: {}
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
      scheduledSpends: [],
      borrowRecords: [],
      borrowRepayments: [],
      recoveryEvents: [],
      settings: {}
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
    const [incomeSources, scheduledSpends, categoryBorrows, borrowRepayments, recoveryEvents, userSettings] = await Promise.all([
      scopedRepo.getRecords('income_sources'),
      scopedRepo.getRecords('scheduled_spends'),
      scopedRepo.getRecords('category_borrows'),
      scopedRepo.getRecords('borrow_repayments'),
      scopedRepo.getRecords('recovery_events'),
      scopedRepo.getRecords('user_settings')
    ]);

    const payload = {
      app: 'Richingness',
      version: '2.0.0',
      exportedAt: new Date().toISOString(),
      userKey,
      data: {
        accounts,
        categories,
        ledger,
        goals,
        incomeSources,
        scheduledSpends,
        categoryBorrows,
        borrowRepayments,
        recoveryEvents,
        userSettings
      }
    };
    track('data_exported', {});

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

      const genericSets: Array<[GenericTable, unknown]> = [
        ['income_sources', data.incomeSources],
        ['scheduled_spends', data.scheduledSpends],
        ['category_borrows', data.categoryBorrows],
        ['borrow_repayments', data.borrowRepayments],
        ['recovery_events', data.recoveryEvents],
        ['user_settings', data.userSettings]
      ];
      const bigintFields = ['amount', 'deficit'];
      for (const [table, rows] of genericSets) {
        if (!Array.isArray(rows)) continue;
        for (const r of rows as Record<string, unknown>[]) {
          if (!r || typeof r.id !== 'string') continue;
          const rec: GenericRecord = { ...(r as GenericRecord) };
          for (const f of bigintFields) {
            if (rec[f] !== undefined && rec[f] !== null) {
              // v1 backups stored rupees for income/bills; v2 stores paise strings.
              rec[f] = parsed.version === '2.0.0' ? BigInt(String(rec[f])) : rupeesToPaise(rec[f] as number);
            }
          }
          await scopedRepo.saveRecord(table, rec);
          count++;
        }
      }

      // Imported rows are uploaded on the next sync (full snapshot, idempotent upserts).
      await scopedRepo.saveMetadata('needsFullSnapshot', '1');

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
    syncAuthCookie(false);
    set({ session: DEFAULT_GUEST_SESSION, syncStatus: 'offline', syncError: null });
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
      id: newId('acc'),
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
    const id = newId('op');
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
        if (activeSyncEngine) await activeSyncEngine.enqueueOperation('categories', 'update', { ...updated } as unknown as Record<string, unknown>);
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
        if (activeSyncEngine) await activeSyncEngine.enqueueOperation('categories', 'insert', { ...newCat } as unknown as Record<string, unknown>);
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

  addIncomeSource: async (source) => {
    const newSource: IncomeSource = { ...source, id: newId('inc') };
    set(state => ({ incomeSources: [...state.incomeSources, newSource] }));
    await persistGeneric('income_sources', newSource as unknown as GenericRecord, 'insert');
  },

  deleteIncomeSource: async (id) => {
    const target = get().incomeSources.find(s => s.id === id);
    set(state => ({ incomeSources: state.incomeSources.filter(s => s.id !== id) }));
    if (target) await persistGeneric('income_sources', target as unknown as GenericRecord, 'delete');
  },

  updateIncomeSource: async (id, updates) => {
    const target = get().incomeSources.find(s => s.id === id);
    if (!target) return;
    const updated = { ...target, ...updates };
    set(state => ({ incomeSources: state.incomeSources.map(s => (s.id === id ? updated : s)) }));
    await persistGeneric('income_sources', updated as unknown as GenericRecord, 'update');
  },

  addScheduledSpend: async (spend) => {
    const newSpend: ScheduledSpend = { kind: 'BILL', ...spend, id: newId('spend'), status: 'ACTIVE', startDate: spend.startDate ?? new Date().toISOString() };
    set(state => ({ scheduledSpends: [...state.scheduledSpends, newSpend] }));
    await persistGeneric('scheduled_spends', newSpend as unknown as GenericRecord, 'insert');
  },

  deleteScheduledSpend: async (id) => {
    const target = get().scheduledSpends.find(s => s.id === id);
    set(state => ({ scheduledSpends: state.scheduledSpends.filter(s => s.id !== id) }));
    if (target) await persistGeneric('scheduled_spends', target as unknown as GenericRecord, 'delete');
  },

  updateScheduledSpend: async (id, updates) => {
    const target = get().scheduledSpends.find(s => s.id === id);
    if (!target) return;
    const updated = { ...target, ...updates };
    set(state => ({ scheduledSpends: state.scheduledSpends.map(s => (s.id === id ? updated : s)) }));
    await persistGeneric('scheduled_spends', updated as unknown as GenericRecord, 'update');
  },

  payScheduledSpendEarly: async (id) => {
    const target = get().scheduledSpends.find(s => s.id === id);
    if (!target) return;

    const accounts = get().accounts;
    const targetAccountId = target.accountId && accounts.some(a => a.id === target.accountId)
      ? target.accountId
      : (accounts[0] ? accounts[0].id : '');
    if (!targetAccountId) return;

    await get().addTransaction(
      targetAccountId,
      'EXPENSE',
      target.amount,
      'INR',
      target.categoryId || '',
      target.name,
      null,
      target.kind === 'EMI' ? 'EMI (paid early)' : 'Bill (paid early)'
    );

    await get().updateScheduledSpend(id, {
      status: target.frequency === 'ONE_TIME' ? 'PAID' : 'PAID_EARLY',
      lastPaidDate: new Date().toISOString()
    });
    track('bill_paid_early', { kind: target.kind ?? 'BILL' });
  },

  depositFromIncomeSource: async (sourceId, customAmount) => {
    const src = get().incomeSources.find(s => s.id === sourceId);
    if (!src) return;

    const accounts = get().accounts;
    const targetAccountId = (src.targetAccountId && src.targetAccountId !== 'GLOBAL' && accounts.some(a => a.id === src.targetAccountId))
      ? src.targetAccountId
      : (accounts[0] ? accounts[0].id : '');
    if (!targetAccountId) return;

    const amountPaise = customAmount !== undefined && customAmount > 0n ? customAmount : src.amount;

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

    await get().updateIncomeSource(sourceId, { lastProcessedDate: new Date().toISOString() });
    track('income_deposited', { mode: src.allocationMode });
    // Automatic repayment plans come back from the paycheck before anything else.
    await get().runAutoRepayments(['auto'], availableInCategory(get()));
  },

  borrowFromCategory: async (fromCategoryId, toCategoryId, amountPaise, accountId, options) => {
    const repo = scopedRepo();
    if (!repo || amountPaise <= 0n) return;
    const kind = options?.kind ?? 'borrow';
    // Unique per move: "Repay all" records several moves back to back, often in the same millisecond,
    // and saving reuses the id as the key (a repeated id would overwrite the earlier move).
    // The debit and credit share the key so the pair (and its BorrowRecord) can be joined.
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ids = kind === 'move' ? moveOpIds(key) : borrowOpIds(key);
    const date = new Date();
    const debitOp: LedgerOperation = {
      id: ids.debit,
      accountId,
      type: 'ADJUSTMENT',
      amount: -amountPaise,
      currency: 'INR',
      exchangeRate: 1.0,
      date,
      referenceId: fromCategoryId
    };
    const creditOp: LedgerOperation = {
      id: ids.credit,
      accountId,
      type: 'ADJUSTMENT',
      amount: amountPaise,
      currency: 'INR',
      exchangeRate: 1.0,
      date,
      referenceId: toCategoryId
    };
    await repo.runInTransaction(async (txn) => {
      for (const op of [debitOp, creditOp]) {
        await txn.saveTransaction(op);
        if (activeSyncEngine) {
          await activeSyncEngine.enqueueOperation('ledger', 'insert', { ...op } as unknown as Record<string, unknown>);
        }
      }
    });
    set(state => {
      const existingIds = new Set(state.ledger.map(l => l.id));
      const newOps = [debitOp, creditOp].filter(op => !existingIds.has(op.id));
      return { ledger: [...state.ledger, ...newOps] };
    });

    const record: BorrowRecord = {
      id: key,
      fromCategoryId,
      toCategoryId,
      amount: amountPaise,
      kind,
      mode: kind === 'borrow' ? (options?.mode ?? 'manual') : undefined,
      createdAt: date.toISOString(),
      source: options?.source
    };
    set(state => ({ borrowRecords: [...state.borrowRecords, record] }));
    await persistGeneric('category_borrows', record as unknown as GenericRecord, 'insert');
  },

  resetMonthlyExpenses: async () => {
    // Append-only: this month's spends (and moves between categories) get compensating entries.
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const ledger = get().ledger;
    const done = reversedIds(ledger);
    const targets = ledger.filter(op =>
      (op.type === 'EXPENSE' || op.type === 'ADJUSTMENT') &&
      !isReversal(op) &&
      !done.has(op.id) &&
      new Date(op.date).getTime() >= monthStart
    );
    for (const op of targets) await get().reverseTransaction(op.id);
  },

  resetAccountLedger: async () => {
    // Append-only: every live entry gets a compensating entry, so all balances return to zero.
    const ledger = get().ledger;
    const done = reversedIds(ledger);
    const handledTransfers = new Set<string>();
    for (const op of ledger) {
      if (isReversal(op) || done.has(op.id)) continue;
      if ((op.type === 'TRANSFER_OUT' || op.type === 'TRANSFER_IN') && op.referenceId) {
        if (handledTransfers.has(op.referenceId)) continue;
        handledTransfers.add(op.referenceId);
      }
      await get().reverseTransaction(op.id);
    }
    // Money parked in Default Category was tracked per account; clear it with the ledger.
    await get().setSetting(SETTING_UNALLOCATED, {});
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

// Dev-only handle for debugging and browser-driven checks. Not present in production builds.
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  (window as unknown as { __rch?: typeof useAppStore }).__rch = useAppStore;
}
