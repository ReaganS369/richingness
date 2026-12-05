'use client';
import { openBorrows, owedBy, BorrowLedgerOp } from '@repo/module-budget';

import React, { useState } from 'react';
import {
  ChevronDown,
  CheckCircle2,
  Plus,
  X
} from 'lucide-react';
import { useAppStore } from '../app/store';
import { categoryMoney, categoryShares, countsForMoney, isBaseCategory } from './categoryShares';
import { monthKey, monthRange, opTime } from './month';
import { CategoryNodeAllocation } from './AccountCategoriesScreen';

// ── Types ───────────────────────────────────────────────────────────────────
export interface CategoryNodeItem {
  id: string;
  name: string;
  percentage?: number;
  level: number; // 1, 2, 3, 4, 5
  displayTotal?: number;
  income: number;
  expense: number;
  badges?: string[];
  dueNotice?: {
    text: string;
    amount: number;
    buttonText: string;
  };
  children?: CategoryNodeItem[];
  /** The base (top-level) category this row belongs to. Borrowing and repaying happen on the base only. */
  baseId?: string;
}

export interface BudgetPoolPreset {
  id: string;
  name: string;
  total: number;
  income: number;
  expense: number;
  available: number;
  categories: CategoryNodeItem[];
}

// ── Presets ─────────────────────────────────────────────────────────────────

// Preset 1: Exact Figma Screen (Image 5 & Annotations - Life Budget ₹12,000)
export const FIGMA_LIFE_BUDGET_PRESET: BudgetPoolPreset = {
  id: 'figma-life-budget',
  name: 'Life Budget',
  total: 12000,
  income: 650,
  expense: 11350,
  available: 650,
  categories: [
    {
      id: 'cat-needs',
      name: 'Needs: 50%',
      percentage: 50,
      level: 1,
      displayTotal: 6000,
      income: 0,
      expense: 8000,
      children: [
        {
          id: 'cat-rent',
          name: 'Rent',
          percentage: 50,
          level: 2,
          displayTotal: 6000,
          income: 0,
          expense: 4000,
          badges: ['Due'],
          dueNotice: {
            text: 'Due taken from 2 categories',
            amount: 4000,
            buttonText: 'Pay'
          }
        },
        {
          id: 'cat-food',
          name: 'Food',
          percentage: 50,
          level: 2,
          displayTotal: 6000,
          income: 0,
          expense: 4000,
          children: [
            {
              id: 'cat-groceries',
              name: 'Groceries: 60%',
              percentage: 60,
              level: 3,
              displayTotal: 2400,
              income: 0,
              expense: 2400,
              children: [
                {
                  id: 'cat-supermarket',
                  name: 'Supermarket: 70%',
                  percentage: 70,
                  level: 4,
                  displayTotal: 1680,
                  income: 0,
                  expense: 1680,
                  children: [
                    {
                      id: 'cat-staples',
                      name: 'Organic Staples: 60%',
                      percentage: 60,
                      level: 5,
                      displayTotal: 1008,
                      income: 0,
                      expense: 1008
                    },
                    {
                      id: 'cat-dairy',
                      name: 'Dairy & Bakery: 40%',
                      percentage: 40,
                      level: 5,
                      displayTotal: 672,
                      income: 0,
                      expense: 672
                    }
                  ]
                },
                {
                  id: 'cat-produce',
                  name: 'Fresh Produce: 30%',
                  percentage: 30,
                  level: 4,
                  displayTotal: 720,
                  income: 0,
                  expense: 720
                }
              ]
            },
            {
              id: 'cat-dining',
              name: 'Dining: 40%',
              percentage: 40,
              level: 3,
              displayTotal: 1600,
              income: 0,
              expense: 1600
            }
          ]
        }
      ]
    },
    {
      id: 'cat-wants',
      name: 'Wants: 30%',
      percentage: 30,
      level: 1,
      displayTotal: 4500,
      badges: ['Repay'],
      income: 650,
      expense: 3850,
      children: [
        {
          id: 'cat-hobbies',
          name: 'Hobbies: 50%',
          percentage: 50,
          level: 2,
          displayTotal: 2250,
          income: 300,
          expense: 1900
        },
        {
          id: 'cat-lifestyle',
          name: 'Lifestyle: 50%',
          percentage: 50,
          level: 2,
          displayTotal: 2250,
          income: 350,
          expense: 1950
        }
      ]
    },
    {
      id: 'cat-savings',
      name: 'Savings: 20%',
      percentage: 20,
      level: 1,
      displayTotal: 1500,
      income: 0,
      expense: 1500,
      children: [
        {
          id: 'cat-emergency',
          name: 'Emergency Fund: 70%',
          percentage: 70,
          level: 2,
          displayTotal: 1050,
          income: 0,
          expense: 1050
        },
        {
          id: 'cat-investments',
          name: 'Investments: 30%',
          percentage: 30,
          level: 2,
          displayTotal: 450,
          income: 0,
          expense: 450
        }
      ]
    }
  ]
};

// Preset 2: User Prompt Exact Example (Pool ₹200 with 3-level percentage cascade)
export const USER_PROMPT_DEMO_PRESET: BudgetPoolPreset = {
  id: 'user-demo-200',
  name: 'User Example Budget',
  total: 200,
  income: 200,
  expense: 140,
  available: 60,
  categories: [
    {
      id: 'cat-A',
      name: 'CateA: 20%',
      percentage: 20,
      level: 1,
      income: 40,
      expense: 30,
      children: [
        {
          id: 'scat-A1',
          name: 'scateA: 25%',
          percentage: 25,
          level: 2,
          income: 10,
          expense: 7,
          children: [
            {
              id: 'sscat-A1a',
              name: 'Sub-Cat 1: 30%',
              percentage: 30,
              level: 3,
              income: 3,
              expense: 2
            },
            {
              id: 'sscat-A1b',
              name: 'Sub-Cat 2: 40%',
              percentage: 40,
              level: 3,
              income: 4,
              expense: 3
            },
            {
              id: 'sscat-A1c',
              name: 'Sub-Cat 3: 30% (Remaining)',
              percentage: 30,
              level: 3,
              income: 3,
              expense: 2
            }
          ]
        },
        {
          id: 'scat-A2',
          name: 'scateB: 75%',
          percentage: 75,
          level: 2,
          income: 30,
          expense: 23
        }
      ]
    },
    {
      id: 'cat-B',
      name: 'CateB: 80%',
      percentage: 80,
      level: 1,
      badges: ['Due'],
      income: 160,
      expense: 110,
      dueNotice: {
        text: 'Due allocated from CateB',
        amount: 50,
        buttonText: 'Pay'
      },
      children: [
        {
          id: 'scat-B1',
          name: 'Operations: 60%',
          percentage: 60,
          level: 2,
          income: 96,
          expense: 65
        },
        {
          id: 'scat-B2',
          name: 'Contingency: 40%',
          percentage: 40,
          level: 2,
          income: 64,
          expense: 45
        }
      ]
    }
  ]
};

// Preset 3: 5-Level Deep Hierarchy Test
export const FIVE_LEVEL_TEST_PRESET: BudgetPoolPreset = {
  id: 'five-level-test',
  name: '5-Level Deep Budget',
  total: 10000,
  income: 1000,
  expense: 9000,
  available: 1000,
  categories: [
    {
      id: 'l1-operations',
      name: 'L1 Operations: 50%',
      percentage: 50,
      level: 1,
      income: 500,
      expense: 4500,
      children: [
        {
          id: 'l2-tech',
          name: 'L2 Technology: 60%',
          percentage: 60,
          level: 2,
          income: 300,
          expense: 2700,
          children: [
            {
              id: 'l3-cloud',
              name: 'L3 Cloud Infra: 50%',
              percentage: 50,
              level: 3,
              income: 150,
              expense: 1350,
              children: [
                {
                  id: 'l4-cluster',
                  name: 'L4 Servers: 60%',
                  percentage: 60,
                  level: 4,
                  income: 90,
                  expense: 810,
                  children: [
                    {
                      id: 'l5-db',
                      name: 'L5 Main DB: 70%',
                      percentage: 70,
                      level: 5,
                      income: 60,
                      expense: 570
                    },
                    {
                      id: 'l5-backup',
                      name: 'L5 Backup: 30%',
                      percentage: 30,
                      level: 5,
                      income: 30,
                      expense: 240
                    }
                  ]
                },
                {
                  id: 'l4-staging',
                  name: 'L4 Staging: 40%',
                  percentage: 40,
                  level: 4,
                  income: 60,
                  expense: 540
                }
              ]
            },
            {
              id: 'l3-media',
              name: 'L3 Media & CDN: 50%',
              percentage: 50,
              level: 3,
              income: 150,
              expense: 1350
            }
          ]
        },
        {
          id: 'l2-workspace',
          name: 'L2 Workspace: 40%',
          percentage: 40,
          level: 2,
          income: 200,
          expense: 1800
        }
      ]
    },
    {
      id: 'l1-marketing',
      name: 'L1 Marketing: 30%',
      percentage: 30,
      level: 1,
      badges: ['Repay'],
      income: 300,
      expense: 2700
    },
    {
      id: 'l1-reserves',
      name: 'L1 Reserves: 20%',
      percentage: 20,
      level: 1,
      income: 200,
      expense: 1800
    }
  ]
};

// ── Refined Visual Specification (Locked for Final Production) ───────────────
// Continuous scope rails with 5.5px crisp dots, 8px rail step (2.5px gap between dots)
const REFINED_PROFILE = {
  dotDiameter: 5.5,
  lineWidth: 1.5,
  railStep: 8,       // 8px between levels -> 6.5px gap between lines, 2.5px gap between dots
  textIndent: 16,
  railX: 4
} as const;

// ── Main Component ──────────────────────────────────────────────────────────
// Convert saved allocations tree into visual CategoryNodeItem list
function convertAllocationsToItems(
  nodes: CategoryNodeAllocation[],
  parentAmount: number,
  ledgerOps: Array<{ type: string; referenceId?: string | null; description?: string; amount: bigint }>,
  level = 1,
  baseId?: string
): CategoryNodeItem[] {
  return nodes.map(node => {
    const rowBaseId = baseId ?? node.id;
    const allocated = Math.round((parentAmount * (node.percentage || 0)) / 100);
    // Only base categories borrow. A sub-category just gets its share of the base's money (borrowed money included).
    const adjustments = level === 1 ? Number(
      ledgerOps
        .filter(op => op.type === 'ADJUSTMENT' && op.referenceId === node.id)
        .reduce((sum, op) => sum + op.amount, 0n)
    ) / 100 : 0;
    const effectiveAllocated = Math.max(0, allocated + adjustments);
    const spent = Number(
      ledgerOps
        .filter(op => op.type === 'EXPENSE' && op.referenceId === node.id)
        .reduce((sum, op) => sum + op.amount, 0n)
    ) / 100;

    // Due = spent more than it had. Repay = it borrowed from another category and owes it back.
    const isDue = spent > effectiveAllocated;
    // Owes money back only for real borrows (one-off moves never create a debt).
    const isRepay = level === 1 && owedBy(node.id, openBorrows(ledgerOps as unknown as BorrowLedgerOp[])) > 0n;
    const badges: string[] = [];
    if (isDue) badges.push('Due');
    else if (isRepay) badges.push('Repay');

    const children = node.children && node.children.length > 0
      ? convertAllocationsToItems(node.children, effectiveAllocated, ledgerOps, level + 1, rowBaseId)
      : undefined;

    return {
      id: node.id,
      name: node.name,
      percentage: node.percentage,
      level,
      displayTotal: effectiveAllocated,
      income: 0,
      expense: spent,
      badges: badges.length > 0 ? badges : undefined,
      dueNotice: isDue ? {
        text: `Due: ₹${spent - effectiveAllocated}`,
        amount: spent - effectiveAllocated,
        buttonText: 'Pay'
      } : undefined,
      children,
      baseId: rowBaseId
    };
  });
}

export function ExpandableCategoriesTree({
  searchQuery = '',
  filter = 'ALL',
  onPayDue: _onPayDue,
  onNavigateToAllocations: _onNavigateToAllocations,
  onSpendCategory,
  month
}: {
  searchQuery?: string;
  filter?: 'ALL' | 'DUE' | 'REPAY';
  onPayDue?: (amount: number, categoryName: string) => void;
  onNavigateToAllocations?: (tab: 'global' | 'per-account' | 'currencies') => void;
  onSpendCategory?: (categoryId: string, categoryName: string) => void;
  realAccountBalance?: number;
  /** "YYYY-MM" — which month the cards show. Defaults to this month. */
  month?: string;
}) {
  const storeCategories = useAppStore(state => state.categories);
  const storeAccounts = useAppStore(state => state.accounts);
  const borrowFromCategory = useAppStore(state => state.borrowFromCategory);
  // Which category's Due / Repay sheet is open.
  const [moneySheet, setMoneySheet] = useState<{ kind: 'due' | 'repay'; id: string; name: string } | null>(null);
  const [sheetBusy, setSheetBusy] = useState(false);
  const storeLedger = useAppStore(state => state.ledger);


  const activeProfile = REFINED_PROFILE;

  // Custom pool override
  const [customPoolTotal] = useState<number | null>(null);

  // Expanded nodes map (default: all collapsed so user starts with a clean, unexpanded overview)
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3000);
  };

  // Saved allocations in localStorage
  const savedAllocations: CategoryNodeAllocation[] = (() => {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem('richingness_category_allocations_v2');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed.globalTree) && parsed.globalTree.length > 0) {
            return parsed.globalTree;
          }
        }
      } catch {
        // Ignored
      }
    }
    return [];
  })();


  // ── Month view ──
  // Income / Expense on a card cover the chosen month only. Available is what's left at the end of that
  // month, so money not spent in earlier months carries over. Everything is read straight from the ledger.
  const { start: monthStart, end: monthEnd } = monthRange(month ?? monthKey(new Date()));
  type Op = (typeof storeLedger)[number];
  const sumRupees = (ops: Op[]) => Number(ops.reduce((sum, op) => sum + op.amount, 0n)) / 100;
  const isDefaultRef = (ref?: string | null) =>
    !!ref && (ref === 'cat-default' || ref === 'cat-default-buffer' || ref.toLowerCase().includes('default'));
  // Ignore money from deleted accounts.
  const liveAccountIds = new Set(storeAccounts.map(acc => acc.id));
  // Borrow moves always count, even if the account they were tagged with is deleted.
  const opsUpTo = storeLedger.filter(op => opTime(op.date) < monthEnd && countsForMoney(op, liveAccountIds));
  const opsInMonth = opsUpTo.filter(op => opTime(op.date) >= monthStart);

  // Money split across categories = income that wasn't parked in Default.
  // Income aimed at one specific category goes only to it (see directIncome); the rest (not Default) is split.
  const storeCategoryIds = new Set(storeCategories.map(c => c.id));
  const isDirectIncome = (op: Op) => op.type === 'INCOME' && !!op.referenceId && storeCategoryIds.has(op.referenceId) && !isDefaultRef(op.referenceId);
  const directIncome = (catId: string, ops: Op[]) => sumRupees(ops.filter(op => op.type === 'INCOME' && op.referenceId === catId));
  const splitIncome = (ops: Op[]) => sumRupees(ops.filter(op => op.type === 'INCOME' && !isDefaultRef(op.referenceId) && !isDirectIncome(op)));
  const poolUpTo = splitIncome(opsUpTo);
  const poolInMonth = splitIncome(opsInMonth);

  const spentBy = (catId: string, ops: Op[]) => sumRupees(ops.filter(op => op.type === 'EXPENSE' && op.referenceId === catId));
  // Money a category borrowed from another (+) or lent out (−). Positive means it owes a repayment.
  const borrowedBy = (catId: string, ops: Op[] = opsUpTo) =>
    sumRupees(ops.filter(op => op.type === 'ADJUSTMENT' && op.referenceId === catId));

  // Default Category: money parked there on purpose, and what was spent from it.
  const defaultIncomeUpTo = sumRupees(opsUpTo.filter(op => op.type === 'INCOME' && isDefaultRef(op.referenceId)));
  const defaultIncomeInMonth = sumRupees(opsInMonth.filter(op => op.type === 'INCOME' && isDefaultRef(op.referenceId)));
  const defaultSpentUpTo = sumRupees(opsUpTo.filter(op => op.type === 'EXPENSE' && isDefaultRef(op.referenceId)));
  const defaultSpentInMonth = sumRupees(opsInMonth.filter(op => op.type === 'EXPENSE' && isDefaultRef(op.referenceId)));
  // Default borrows and lends like any other base category.
  const defaultBorrowedUpTo = sumRupees(opsUpTo.filter(op => op.type === 'ADJUSTMENT' && isDefaultRef(op.referenceId)));
  const defaultBorrowedInMonth = sumRupees(opsInMonth.filter(op => op.type === 'ADJUSTMENT' && isDefaultRef(op.referenceId)));

  const poolTotal = customPoolTotal !== null ? customPoolTotal : poolUpTo;
  // Debts between categories as of the chosen month (net of repayments; moves excluded).
  const openNow = openBorrows(opsUpTo as unknown as BorrowLedgerOp[]);

  // Each category's share of the pool (even split until the user sets shares).
  const shares = categoryShares(storeCategories);

  // Due / Repay always act on the base category: a sub-category row opens its base category's sheet.
  const openSheetFor = (kind: 'due' | 'repay', node: { id: string; name: string; baseId?: string }) => {
    const baseId = node.baseId ?? node.id;
    const baseName = baseId === node.id ? node.name : storeCategories.find(c => c.id === baseId)?.name ?? node.name;
    setMoneySheet({ kind, id: baseId, name: baseName });
  };


  const toggleNode = (id: string) => {
    setExpandedNodes(prev => ({ ...prev, [id]: !prev[id] }));
  };

  // Cascading math engine
  const computeAllocatedAmount = (node: CategoryNodeItem, parentAmount: number): number => {
    if (node.displayTotal !== undefined && node.percentage === undefined) {
      return node.displayTotal;
    }
    return Math.round((parentAmount * (node.percentage || 0)) / 100);
  };

  // Filter checker
  const nodeMatchesFilter = (node: CategoryNodeItem): boolean => {
    const matchesSearch = node.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesTag =
      filter === 'ALL' ||
      (filter === 'DUE' && node.badges?.includes('Due')) ||
      (filter === 'REPAY' && node.badges?.includes('Repay'));

    if (matchesSearch && matchesTag) return true;
    if (node.children) {
      return node.children.some(child => nodeMatchesFilter(child));
    }
    return false;
  };


  // ── Multi-Rail Category Item ──────────────────────────────────────────────
  const renderCategoryItem = (
    node: CategoryNodeItem,
    parentAmount: number,
    isFirstSibling: boolean,
    isLastSibling: boolean
  ) => {
    if (!nodeMatchesFilter(node)) return null;

    const allocated = computeAllocatedAmount(node, parentAmount);
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isExpanded = Boolean(expandedNodes[node.id]);

    const isLevel1 = node.level === 1;
    const isLevel2 = node.level === 2;

    const { dotDiameter, lineWidth, railStep, textIndent, railX } = activeProfile;
    const visibleChildren = (node.children || []).filter(child => nodeMatchesFilter(child));

    return (
      <div key={node.id} className="relative group/category pb-1">

        {/* ── Header Row (Dot on Line + Category Name + Badges + Chevron) ── */}
        {/* ── Entire Clickable Category Block: Parent expands; Leaf (lowest level) opens transaction ── */}
        <div
          onClick={() => {
            if (hasChildren) {
              toggleNode(node.id);
            } else if (onSpendCategory) {
              onSpendCategory(node.id, node.name);
            }
          }}
          className={`rounded-xl transition-all duration-150 relative ${
            hasChildren
              ? 'cursor-pointer hover:bg-fg/[0.035] active:bg-fg/[0.07] -mx-1 px-1 py-0.5'
              : 'cursor-pointer hover:bg-fg/[0.04] active:bg-fg/[0.08] -mx-1 px-1 py-0.5 group/leaf'
          }`}
          role="button"
          aria-expanded={hasChildren ? isExpanded : undefined}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (hasChildren) toggleNode(node.id);
              else if (onSpendCategory) onSpendCategory(node.id, node.name);
            }
          }}
        >
          {/* ── Header Row (Dot on Line + Category Name + Badges + Chevron) ── */}
          <div className="flex items-center justify-between py-1 px-1 relative min-h-[28px]">
            {/* Left: Point Dot + Name + Badges */}
            <div
              className="flex items-center gap-2 min-w-0 relative"
              style={{ paddingLeft: `${textIndent}px` }}
            >
              {/* 
                REFINED POINT DOT:
                Crisp circular point dot centered precisely on this level's scope rail.
                Z-10 puts the dot clearly in front of the continuous rail line.
              */}
              <div
                className="absolute top-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-none z-10"
                style={{
                  left: `${railX}px`,
                  width: `${lineWidth}px`
                }}
              >
                <div
                  className={`rounded-full bg-primary ring-1 ring-canvas transition-transform duration-150 shrink-0 ${
                    isExpanded ? 'scale-115' : 'group-hover/category:scale-110'
                  }`}
                  style={{
                    width: `${dotDiameter}px`,
                    height: `${dotDiameter}px`
                  }}
                />
              </div>

              {/* Category Name & Rule Percentage */}
              <div className="flex items-baseline gap-1.5 min-w-0">
                <span
                  className={`font-bold tracking-tight text-fg leading-none ${
                    isLevel1
                      ? 'text-sm sm:text-base'
                      : isLevel2
                      ? 'text-xs sm:text-sm text-fg/95'
                      : 'text-xs text-fg/90'
                  }`}
                >
                  {node.name}
                </span>
                {node.percentage !== undefined && !node.name.includes('%') && (
                  <span className="text-2xs font-semibold text-sage">
                    {node.percentage}%
                  </span>
                )}
              </div>

              {/* Badges: Due or Repay */}
              {node.badges?.map(badge => (
                <button
                  type="button"
                  key={badge}
                  onClick={(e) => {
                    e.stopPropagation();
                    openSheetFor(badge === 'Due' ? 'due' : 'repay', node);
                  }}
                  className={`relative after:absolute after:content-[''] after:-inset-x-0.5 after:-inset-y-3 px-1.5 py-0.5 rounded-full text-2xs font-bold tracking-wide shadow-sm transition-all cursor-pointer ${
                    badge === 'Due'
                      ? 'bg-accent/15 border border-accent/30 text-alert hover:border-accent'
                      : 'bg-surface-raised border border-line-strong text-brand hover:border-primary'
                  }`}
                >
                  {badge}
                </button>
              ))}
            </div>

            {/* Right: Expand/Collapse Chevron for parent, or refined "+ SPEND" micro-pill for lowest subcategory */}
            {hasChildren ? (
              <div className="p-1 text-sage group-hover/category:text-fg transition-colors shrink-0">
                <div className={`transition-transform duration-220 ease-[cubic-bezier(0.25,1,0.5,1)] ${isExpanded ? 'rotate-180' : 'rotate-0'}`}>
                  <ChevronDown className="w-3.5 h-3.5" />
                </div>
              </div>
            ) : (
              <button
                type="button"
                data-guide-target="spend"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onSpendCategory) onSpendCategory(node.id, node.name);
                }}
                className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-surface-raised hover:bg-primary border border-line-strong hover:border-primary-pressed text-brand hover:text-ink text-2xs font-bold uppercase tracking-wider transition-all cursor-pointer shrink-0 active:scale-95 shadow-sm"
                title={`Log spend for ${node.name}`}
              >
                <Plus className="w-3 h-3 stroke-[2.5]" />
                <span>Spend</span>
              </button>
            )}
          </div>

          {/* ── Metrics Row: Total | Income | Expense (3 Columns with Thin Vertical Dividers) ── */}
          <div
            className="pt-1 pb-1"
            style={{ paddingLeft: `${textIndent}px` }}
          >
            <div className="grid grid-cols-3 divide-x divide-line text-left">
              <div className="pr-3">
                <p className="text-2xs text-sage font-semibold uppercase tracking-wider">Total</p>
                <p className="font-brand text-sm font-semibold text-fg num-display mt-0.5 tracking-tight">
                  ₹{allocated.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="px-3">
                <p className="text-2xs text-sage font-semibold uppercase tracking-wider">Income</p>
                <p className="font-brand text-sm font-semibold text-brand num-display mt-0.5 tracking-tight">
                  ₹{node.income.toLocaleString('en-IN')}
                </p>
              </div>
              <div className="pl-3">
                <p className="text-2xs text-sage font-semibold uppercase tracking-wider">Expense</p>
                <p className="font-brand text-sm font-semibold text-fg/95 num-display mt-0.5 tracking-tight">
                  ₹{node.expense.toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            {/* Due Notice Olive Green Box (for Rent) */}
            {node.dueNotice && (
              <div className="bg-primary/10 border border-primary/40 rounded-lg p-3 flex items-center justify-between gap-3 my-2 transition-all">
                <div className="min-w-0 pr-2">
                  <p className="text-2xs sm:text-xs text-brand font-medium flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shrink-0" />
                    <span className="truncate">{node.dueNotice.text}</span>
                  </p>
                  <p className="font-brand text-base font-semibold text-fg num-display mt-0.5 tracking-tight">
                    ₹{node.dueNotice.amount.toLocaleString('en-IN')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openSheetFor('due', node);
                  }}
                  className="min-h-10 px-4 rounded-lg bg-accent hover:bg-accent/90 active:scale-95 text-ink font-semibold text-label transition-all cursor-pointer shrink-0"
                >
                  {node.dueNotice.buttonText}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 
          ── NESTED SUB-CATEGORIES CONTAINER WITH SMOOTH SCOPE RAIL TRANSITION ──
          GPU-accelerated CSS Grid transition (0fr -> 1fr) with zero layout thrashing or JS loops.
          Fast, buttery smooth 220ms bezier curve that feels completely native and lightweight.
        */}
        {hasChildren && visibleChildren.length > 0 && (
          <div
            className={`tree-branch-grid ${
              isExpanded ? 'is-expanded mt-1.5 mb-2' : 'pointer-events-none'
            }`}
            style={{ marginLeft: `${railStep}px` }}
          >
            <div className="tree-branch-content relative bg-surface/90 border-l border-line rounded-r-xl pl-3 pr-1 py-2 space-y-2.5 shadow-inner">
              {/* Scope Rail for this level */}
              <div
                className="absolute top-[14px] bottom-1.5 bg-primary-pressed rounded-full z-0 pointer-events-none"
                style={{
                  left: `${railX}px`,
                  width: `${lineWidth}px`
                }}
              />
              {visibleChildren.map((child, idx) =>
                renderCategoryItem(
                  child,
                  allocated,
                  idx === 0,
                  idx === visibleChildren.length - 1
                )
              )}
            </div>
          </div>
        )}

        {/* Clear section separator between Level 1 categories, and subtle divider between siblings */}
        {isLevel1 && !isLastSibling ? (
          <div className="border-b border-line my-3.5" />
        ) : !isLastSibling ? (
          <div
            className="border-b border-surface-raised my-1.5"
            style={{ marginLeft: `${textIndent}px` }}
          />
        ) : null}

      </div>
    );
  };

  // ── Construct Top-Level Category Cards ──
  const categoryCards: Array<{
    id: string;
    name: string;
    total: number;
    income: number;
    expense: number;
    available: number;
    badges?: string[];
    children?: CategoryNodeItem[];
    isDefault?: boolean;
  }> = [];

  // Cards always come from the app's categories (one money model). Rules saved in Settings only add
  // their sub-categories underneath, matched by name.
  if (storeCategories.length > 0) {
    storeCategories
      .filter(c => c.id !== 'cat-default' && c.id !== 'cat-default-buffer' && !c.name.toLowerCase().includes('default') && isBaseCategory(c))
      .forEach(c => {
        const pct = shares.get(c.id) ?? 0;
        // Up to the end of the chosen month:
        const borrowed = borrowedBy(c.id);
        const allocated = Math.max(0, Math.round(poolTotal * pct) / 100 + directIncome(c.id, opsUpTo) + borrowed);
        const spent = spentBy(c.id, opsUpTo);
        const available = Math.max(0, allocated - spent);
        // Inside the chosen month only:
        const incomeThisMonth = Math.round(poolInMonth * pct) / 100 + directIncome(c.id, opsInMonth) + borrowedBy(c.id, opsInMonth);
        const spentThisMonth = spentBy(c.id, opsInMonth);
        // Due = spent more than it had. Repay = it borrowed from another category and owes it back.
        const isDue = spent > allocated;
        const isRepay = owedBy(c.id, openNow) > 0n;
        const badges: string[] = [];
        if (isDue) badges.push('Due');
        if (isRepay) badges.push('Repay');

        const ruleNode = savedAllocations?.find(n => n.name.trim().toLowerCase() === c.name.trim().toLowerCase());
        const children = ruleNode?.children && ruleNode.children.length > 0
          ? convertAllocationsToItems(ruleNode.children, allocated, opsUpTo, 2, c.id)
          : undefined;

        categoryCards.push({
          id: c.id,
          name: c.name,
          children,
          // Total = what it had to use this month (carried over + this month's income) = Available + this month's spend.
          total: available + spentThisMonth,
          income: Math.max(0, incomeThisMonth),
          expense: spentThisMonth,
          available,
          badges: badges.length > 0 ? badges : undefined
        });
      });
  }
  // No sample categories: a new user only sees what they created.

  // AND ALWAYS:
  // "and if they have categories and also by default there will be the default one too remember??"
  // Default Category holds money not given to any category. Pin it on top, and only show it when it has money.
  const defaultHas = defaultIncomeUpTo + defaultBorrowedUpTo;
  const defaultAvailable = Math.max(0, defaultHas - defaultSpentUpTo);
  const defaultBadges = [
    ...(defaultSpentUpTo > defaultHas ? ['Due'] : []),
    ...(owedBy('cat-default-buffer', openNow) + owedBy('cat-default', openNow) > 0n ? ['Repay'] : []),
  ];
  if (defaultAvailable > 0 || defaultIncomeInMonth > 0 || defaultSpentInMonth > 0 || defaultBorrowedUpTo !== 0) categoryCards.unshift({
    id: 'cat-default-buffer',
    name: 'Default Category',
    total: defaultAvailable + defaultSpentInMonth,
    income: Math.max(0, defaultIncomeInMonth + defaultBorrowedInMonth),
    expense: defaultSpentInMonth,
    available: defaultAvailable,
    badges: defaultBadges.length > 0 ? defaultBadges : undefined,
    isDefault: true
  });

  const filteredCards = categoryCards.filter(card => {
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch = !q ||
      card.name.toLowerCase().includes(q) ||
      (card.children && card.children.some(child => nodeMatchesFilter(child)));

    const matchesFilter =
      filter === 'ALL' ||
      (filter === 'DUE' && card.badges?.includes('Due')) ||
      (filter === 'REPAY' && card.badges?.includes('Repay'));

    return Boolean(matchesSearch && matchesFilter);
  });

  return (
    <div className="w-full space-y-3 select-none animate-fade-in">

      {/* ── Toast Notification ── */}
      {toastMsg && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[10030] max-w-[calc(100vw-2.5rem)] bg-surface text-fg px-4 py-2.5 rounded-lg border border-line-strong shadow-xl flex items-center gap-2 text-label font-medium animate-fade-in">
          <CheckCircle2 className="w-4 h-4 text-brand" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* ── Categories List: Each category is an independent card matching Figma Node 554:1901 ── */}
      <div className="w-full space-y-3 sm:space-y-3.5">
        {filteredCards.length > 0 ? (
          filteredCards.map((card) => {
            const hasChildren = Boolean(card.children && card.children.length > 0);
            const isExpanded = Boolean(expandedNodes[card.id]);

            return (
              <div
                key={card.id}
                // A category without sub-categories is one big tap target: anywhere on the card opens Spend.
                role={hasChildren ? undefined : 'button'}
                tabIndex={hasChildren ? undefined : 0}
                aria-label={hasChildren ? undefined : `Spend from ${card.name}`}
                onClick={(e) => {
                  if (hasChildren || !onSpendCategory) return;
                  if ((e.target as HTMLElement).closest('button, a, input, select')) return;
                  if (card.isDefault) onSpendCategory('cat-default-buffer', 'Default Category');
                  else onSpendCategory(card.id, card.name);
                }}
                onKeyDown={(e) => {
                  if (hasChildren || !onSpendCategory) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (card.isDefault) onSpendCategory('cat-default-buffer', 'Default Category');
                    else onSpendCategory(card.id, card.name);
                  }
                }}
                className={`w-full rounded-2xl p-4 transition-all space-y-3.5 ${hasChildren ? '' : 'cursor-pointer active:scale-[0.99] hover:border-line-strong'} ${card.isDefault ? 'bg-surface-raised/60 border border-dashed border-line-strong' : 'bg-surface border border-line shadow-md'}`}
              >
                {/* Header Row: Title on Left, Badges + optional chevron on Right */}
                <div
                  onClick={() => {
                    // Parent categories expand from the header; leaf cards are handled by the whole card.
                    if (hasChildren) toggleNode(card.id);
                  }}
                  className="flex items-center justify-between cursor-pointer select-none"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="font-display text-base font-semibold text-fg truncate">
                      {card.name}
                    </h3>
                    {hasChildren && (
                      <ChevronDown
                        className={`w-4 h-4 text-sage transition-transform duration-200 shrink-0 ${
                          isExpanded ? 'rotate-180 text-fg' : ''
                        }`}
                      />
                    )}
                  </div>

                  {/* Badges on right: Due and/or Repay in caramel pill */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {card.badges?.map(badge => (
                      <button
                        key={badge}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMoneySheet({ kind: badge === 'Due' ? 'due' : 'repay', id: card.id, name: card.name });
                        }}
                        className="relative after:absolute after:content-[''] after:-inset-x-0.5 after:-inset-y-3 px-2.5 py-0.5 rounded-full bg-accent/15 text-alert text-2xs font-semibold tracking-wide transition-all hover:bg-accent/15 active:scale-95 cursor-pointer shadow-xs"
                      >
                        {badge}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 4 columns with thin dividers (Figma Home 2.0). Available turns green when there's money, orange when overspent. */}
                <div className="grid grid-cols-4 divide-x divide-line pt-0.5">
                  {[
                    { label: 'Total', value: card.total },
                    { label: 'Income', value: card.income },
                    { label: 'Expense', value: card.expense },
                    { label: 'Available', value: card.available },
                  ].map((stat, i) => (
                    <div key={stat.label} className={i === 0 ? 'pr-2' : 'px-2'}>
                      <p className="text-2xs text-sage font-medium leading-none">{stat.label}</p>
                      <p className={`font-brand text-sm sm:text-base font-semibold mt-1.5 tracking-tight truncate ${
                        stat.label === 'Available'
                          ? (card.badges?.includes('Due') ? 'text-alert' : stat.value > 0 ? 'text-brand' : 'text-fg')
                          : 'text-fg'
                      }`}>
                        ₹{stat.value.toLocaleString('en-IN')}
                      </p>
                    </div>
                  ))}
                </div>

                {/* If expanded and has children, show children cleanly inside this card */}
                {hasChildren && isExpanded && (
                  <div className="pt-3 border-t border-line space-y-2 animate-fade-in">
                    <div className="relative pt-1 pl-1">
                      <div
                        className="absolute top-[14px] bottom-1.5 bg-primary-pressed rounded-full z-0 pointer-events-none"
                        style={{
                          left: `${activeProfile.railX}px`,
                          width: `${activeProfile.lineWidth}px`
                        }}
                      />
                      {card.children?.map((child, idx) =>
                        renderCategoryItem(
                          child,
                          card.total,
                          idx === 0,
                          idx === (card.children?.length || 1) - 1
                        )
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="py-10 px-6 text-center text-label text-sage bg-surface border border-line rounded-2xl">
            No categories match your search or filter.
          </div>
        )}
      </div>

      {/* ── Due / Repay sheets (Figma "Category due payment" & "Category repay" pop-ups), driven by real numbers ── */}
      {moneySheet && (() => {
        // The Default Category borrows and lends like any other base category.
        // Moves happen now, so use today's balances — not the month being viewed (a past month would borrow on old numbers).
        const opsNow = storeLedger.filter(op => countsForMoney(op, liveAccountIds));
        const moneyNow = categoryMoney(storeCategories, storeLedger, liveAccountIds);
        const moneyOf = (catId: string) =>
          isDefaultRef(catId) ? moneyNow.defaultAvailable : (moneyNow.byId.get(catId)?.available ?? 0);
        const nameOf = (id: string) => isDefaultRef(id) ? 'Default Category' : storeCategories.find(c => c.id === id)?.name || 'Another category';
        const target = moneySheet;
        const baseCats = [
          { id: 'cat-default-buffer', name: 'Default Category' },
          ...storeCategories.filter(c => !isDefaultRef(c.id) && !c.name.toLowerCase().includes('default') && isBaseCategory(c)),
        ];
        const others = baseCats
          .filter(c => c.id !== target.id && !(isDefaultRef(c.id) && isDefaultRef(target.id)))
          .map(c => ({ id: c.id, name: c.name, available: Math.max(0, moneyOf(c.id)) }))
          .filter(c => c.available > 0)
          .sort((x, y) => y.available - x.available);
        const accountId = storeAccounts[0]?.id;
        const close = () => { if (!sheetBusy) setMoneySheet(null); };
        const fmt = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

        // Due: how far below zero this category is.
        const shortBy = Math.max(0, -moneyOf(target.id));

        // Repay: who lent to this category (borrow ops come in debit/credit pairs with the same timestamp).
        const owed = new Map<string, number>();
        for (const op of opsNow) {
          if (op.type !== 'ADJUSTMENT' || !op.id.startsWith('op-borrow-credit-')) continue;
          const debit = opsNow.find(o => o.id === op.id.replace('credit', 'debit'));
          if (!debit?.referenceId) continue;
          const amt = Number(op.amount) / 100;
          if (op.referenceId === target.id) owed.set(debit.referenceId, (owed.get(debit.referenceId) || 0) + amt);
          if (debit.referenceId === target.id && op.referenceId) owed.set(op.referenceId, (owed.get(op.referenceId) || 0) - amt);
        }
        const lenders = [...owed.entries()]
          .filter(([, v]) => v > 0.004)
          .map(([id, v]) => ({ id, name: nameOf(id), amount: v }));
        const owedTotal = lenders.reduce((sum, l) => sum + l.amount, 0);
        const canRepay = Math.min(owedTotal, Math.max(0, moneyOf(target.id)));

        const coverFrom = async (src: { id: string; name: string; available: number }) => {
          if (!accountId) return;
          const amt = Math.min(shortBy, src.available);
          setSheetBusy(true);
          await borrowFromCategory(src.id, target.id, BigInt(Math.round(amt * 100)), accountId);
          setSheetBusy(false);
          setMoneySheet(null);
          showToast(`${fmt(amt)} moved from ${src.name} to ${target.name}`);
        };

        const repayAll = async () => {
          if (!accountId || canRepay <= 0) return;
          let left = canRepay;
          setSheetBusy(true);
          for (const l of lenders) {
            const amt = Math.min(l.amount, left);
            if (amt <= 0) break;
            await borrowFromCategory(target.id, l.id, BigInt(Math.round(amt * 100)), accountId, { kind: 'repayment' });
            left -= amt;
          }
          setSheetBusy(false);
          setMoneySheet(null);
          showToast(`Paid back ${fmt(canRepay)} from ${target.name}`);
        };

        return (
          <div
            className="fixed inset-0 z-[10010] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm animate-fade-in p-0 sm:p-4"
            onClick={close}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={target.kind === 'due' ? `Due on ${target.name}` : `Repay from ${target.name}`}
              onClick={e => e.stopPropagation()}
              className="w-full sm:max-w-md bg-surface border border-line border-b-0 sm:border-b rounded-t-3xl sm:rounded-2xl px-5 pt-2.5 pb-[max(env(safe-area-inset-bottom),1.5rem)] sm:pb-5 space-y-4 shadow-2xl animate-slide-up"
            >
              <div aria-hidden="true" className="sm:hidden flex justify-center"><span className="h-1 w-10 rounded-full bg-line-strong" /></div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-heading font-semibold text-fg">
                    {target.kind === 'due' ? <>Due {fmt(shortBy)} – {target.name}</> : <>Repay {fmt(owedTotal)}</>}
                  </h3>
                  <p className="text-label text-sage mt-1">
                    {target.kind === 'due'
                      ? `${target.name} spent more than it had. Cover the gap from a category with money left.`
                      : `${target.name} borrowed from ${lenders.length === 1 ? '1 category' : `${lenders.length} categories`}. Send it back.`}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={close}
                  className="w-10 h-10 -mr-2 shrink-0 rounded-lg flex items-center justify-center text-sage hover:bg-surface-raised hover:text-fg transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {target.kind === 'due' ? (
                shortBy <= 0 ? (
                  <p className="rounded-lg bg-canvas border border-line px-4 py-3 text-sm text-sage">Nothing is due here any more.</p>
                ) : others.length === 0 ? (
                  <p className="rounded-lg bg-canvas border border-line px-4 py-3 text-sm text-sage">No other category has money left. Add money to cover it.</p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-sage">Take from</p>
                    {others.map(src => (
                      <button
                        key={src.id}
                        type="button"
                        disabled={sheetBusy}
                        onClick={() => coverFrom(src)}
                        className="w-full min-h-[56px] flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas hover:border-primary px-4 text-left transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <span>
                          <span className="block text-sm font-medium text-fg">{src.name}</span>
                          <span className="block text-xs text-sage">{fmt(src.available)} available</span>
                        </span>
                        <span className="font-brand text-sm font-semibold text-brand">Use {fmt(Math.min(shortBy, src.available))}</span>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <>
                  <dl className="divide-y divide-line rounded-xl border border-line bg-canvas">
                    {lenders.map(l => (
                      <div key={l.id} className="flex items-center justify-between px-4 py-3">
                        <dt className="text-sm text-sage">{l.name}</dt>
                        <dd className="font-brand text-sm font-semibold text-fg">{fmt(l.amount)}</dd>
                      </div>
                    ))}
                  </dl>
                  {canRepay < owedTotal && (
                    <p className="text-xs text-alert">
                      {canRepay > 0 ? `${target.name} has ${fmt(canRepay)} now — that much will be paid back.` : `${target.name} has no money left to pay back yet.`}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={sheetBusy || canRepay <= 0}
                    onClick={repayAll}
                    className="btn btn-primary w-full"
                  >
                    {canRepay > 0 ? `Confirm repay ${fmt(canRepay)}` : 'Nothing to repay yet'}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={close}
                className="btn btn-outline w-full"
              >
                Not now
              </button>
            </div>
          </div>
        );
      })()}

    </div>
  );
}
