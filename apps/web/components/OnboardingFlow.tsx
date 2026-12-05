'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Wallet,
  FolderTree,
  ArrowRight,
  ArrowLeft,
  Loader2,
  CreditCard,
  Banknote,
  ChevronRight,
  Sprout,
  UserRoundCheck
} from 'lucide-react';
import { authService, supabase, useAppStore } from '../app/store';
import { BrandLogo } from './BrandLogo';
import { track } from '../app/telemetry';
import { HeroIllustration } from './HeroIllustration';
import { WelcomeDetails } from './WelcomeDetails';

export type OnboardingStage =
  | 'loading'
  | 'welcome'
  | 'choose_path'
  | 'login_modal'
  | 'live_guide'
  | 'completed';

interface OnboardingFlowProps {
  accountsCount?: number;
  categoriesCount?: number;
  totalBalanceRupees?: number;
  onOpenAddAccount?: () => void;
  onOpenAddFunds?: () => void;
  onOpenSpend?: () => void;
  onOpenAddCategory?: () => void;
  onComplete?: () => void;
  onOpenSettings?: () => void;
  onNavigateTab?: (tab: 'dashboard' | 'settings' | 'transactions') => void;
}

export function OnboardingFlow({
  accountsCount = 0,
  categoriesCount = 0,
  totalBalanceRupees = 0,
  onOpenAddAccount: _onOpenAddAccount,
  onOpenAddFunds: _onOpenAddFunds,
  onOpenSpend: _onOpenSpend,
  onOpenAddCategory: _onOpenAddCategory,
  onComplete,
  onOpenSettings: _onOpenSettings,
  onNavigateTab
}: OnboardingFlowProps) {
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const [stage, setStage] = useState<OnboardingStage>(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has('reset') || urlParams.has('welcome') || urlParams.has('onboarding')) {
        try {
          localStorage.removeItem('richingness_onboarding_completed');
          localStorage.removeItem('richingness_tour_step');
        } catch (err) {
          console.debug(err);
        }
        return 'welcome';
      }
      const completed = localStorage.getItem('richingness_onboarding_completed');
      if (completed === 'true') return 'completed';
      return 'welcome';
    }
    return 'welcome';
  });

  const [guideStep, setGuideStep] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('richingness_tour_step');
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (parsed >= 1 && parsed <= 4) return parsed;
      }
    }
    return accountsCount > 0 ? (categoriesCount > 0 ? (totalBalanceRupees > 0 ? 4 : 3) : 2) : 1;
  });

  // Anonymous funnel events for Admin → Overview (step reached; no content).
  useEffect(() => {
    if (stage === 'live_guide') track('tour_step_viewed', { step: guideStep });
  }, [stage, guideStep]);

  // ── Transition lock state to eliminate tap-through & visual flicker ───────
  const [isTransitioning, setIsTransitioning] = useState(false);

  const transitionTo = (action: () => void) => {
    setIsTransitioning(true);
    action();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (isMountedRef.current) {
          setIsTransitioning(false);
        }
      });
    });
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('richingness_tour_step', String(guideStep));
    }
  }, [guideStep]);

  // Auth form states
  const [authEmail, setAuthEmail] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');

  const accountsCountRef = useRef(accountsCount);
  const categoriesCountRef = useRef(categoriesCount);
  const totalBalanceRupeesRef = useRef(totalBalanceRupees);
  useEffect(() => {
    accountsCountRef.current = accountsCount;
    categoriesCountRef.current = categoriesCount;
    totalBalanceRupeesRef.current = totalBalanceRupees;
  }, [accountsCount, categoriesCount, totalBalanceRupees]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const completed = localStorage.getItem('richingness_onboarding_completed');
      if (completed === 'true') {
        setStage('completed');
      }
    }

    const handleReplay = () => {
      try {
        localStorage.removeItem('richingness_onboarding_completed');
        localStorage.removeItem('richingness_tour_step');
      } catch (err) {
        console.debug(err);
      }
      setGuideStep(1);
      transitionTo(() => setStage('welcome'));
    };

    const handleResetWelcome = () => {
      try {
        localStorage.removeItem('richingness_onboarding_completed');
        localStorage.removeItem('richingness_tour_step');
      } catch (err) {
        console.debug(err);
      }
      setGuideStep(1);
      transitionTo(() => setStage('welcome'));
    };

    window.addEventListener('richingness:replay-tour', handleReplay);
    window.addEventListener('richingness:reset-welcome', handleResetWelcome);
    return () => {
      window.removeEventListener('richingness:replay-tour', handleReplay);
      window.removeEventListener('richingness:reset-welcome', handleResetWelcome);
    };
  }, []);

  // Only advance from Step 1 if the user explicitly created an account or clicked Next
  const [initialAccountsCount, setInitialAccountsCount] = useState<number | null>(null);

  // Modal sub-step state for in-modal interactive pointer guidance
  const [modalOpen, setModalOpen] = useState(false);
  const [modalSubstep, setModalSubstep] = useState<'name' | 'currency' | 'submit'>('name');

  // Track target element rect for spotlight and arrow callout
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [tooltipHeight, setTooltipHeight] = useState(210);

  // Measure tooltip actual rendered height dynamically
  useEffect(() => {
    if (tooltipRef.current) {
      const h = tooltipRef.current.offsetHeight;
      if (h > 50 && h !== tooltipHeight) {
        setTooltipHeight(h);
      }
    }
  });

  // Visual Viewport tracking for pinning HUD card when virtual keyboard opens
  const [viewportBox, setViewportBox] = useState<{
    vpTop: number;
    vpLeft: number;
    vpHeight: number;
    vpWidth: number;
  }>(() => {
    if (typeof window !== 'undefined' && window.visualViewport) {
      return {
        vpTop: window.visualViewport.offsetTop,
        vpLeft: window.visualViewport.offsetLeft,
        vpHeight: window.visualViewport.height,
        vpWidth: window.visualViewport.width,
      };
    }
    return {
      vpTop: 0,
      vpLeft: 0,
      vpHeight: typeof window !== 'undefined' ? window.innerHeight : 800,
      vpWidth: typeof window !== 'undefined' ? window.innerWidth : 390,
    };
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateVp = () => {
      if (window.visualViewport) {
        setViewportBox({
          vpTop: window.visualViewport.offsetTop,
          vpLeft: window.visualViewport.offsetLeft,
          vpHeight: window.visualViewport.height,
          vpWidth: window.visualViewport.width,
        });
      } else {
        setViewportBox({
          vpTop: 0,
          vpLeft: 0,
          vpHeight: window.innerHeight,
          vpWidth: window.innerWidth,
        });
      }
    };

    updateVp();

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', updateVp);
      vv.addEventListener('scroll', updateVp);
    }
    window.addEventListener('resize', updateVp);
    window.addEventListener('scroll', updateVp);
    window.addEventListener('focusin', updateVp);
    window.addEventListener('focusout', updateVp);

    return () => {
      if (vv) {
        vv.removeEventListener('resize', updateVp);
        vv.removeEventListener('scroll', updateVp);
      }
      window.removeEventListener('resize', updateVp);
      window.removeEventListener('scroll', updateVp);
      window.removeEventListener('focusin', updateVp);
      window.removeEventListener('focusout', updateVp);
    };
  }, []);

  // Reset modal substep whenever modal opens/closes
  const [categoryModalSubstep, setCategoryModalSubstep] = useState<'name' | 'submit'>('name');
  const [fundsModalSubstep, setFundsModalSubstep] = useState<'amount' | 'submit'>('amount');
  const [hasTypedCategory, setHasTypedCategory] = useState(false);
  const [hasTypedFunds, setHasTypedFunds] = useState(false);

  useEffect(() => {
    if (!modalOpen) {
      setModalSubstep('name');
      setCategoryModalSubstep('name');
      setFundsModalSubstep('amount');
      setHasTypedCategory(false);
      setHasTypedFunds(false);
    }
  }, [modalOpen]);

  // Track whether user has typed anything into the account name, category, or funds input
  const [hasTypedName, setHasTypedName] = useState(false);

  useEffect(() => {
    if (!modalOpen) {
      setHasTypedName(false);
      setHasTypedCategory(false);
      setHasTypedFunds(false);
      return;
    }

    const checkInput = () => {
      const inputEl = document.querySelector('[data-guide-target="account-name-input"]') as HTMLInputElement | null;
      setHasTypedName(!!inputEl && inputEl.value.trim().length > 0);

      const catInputEl = document.querySelector('[data-guide-target="category-name-input"]') as HTMLInputElement | null;
      setHasTypedCategory(!!catInputEl && catInputEl.value.trim().length > 0);

      const fundsInputEl = document.querySelector('[data-guide-target="funds-amount-input"]') as HTMLInputElement | null;
      setHasTypedFunds(!!fundsInputEl && fundsInputEl.value.trim().length > 0 && parseFloat(fundsInputEl.value.trim()) > 0);
    };

    checkInput();
    window.addEventListener('input', checkInput);
    window.addEventListener('keyup', checkInput);
    window.addEventListener('change', checkInput);

    return () => {
      window.removeEventListener('input', checkInput);
      window.removeEventListener('keyup', checkInput);
      window.removeEventListener('change', checkInput);
    };
  }, [modalOpen, modalSubstep, categoryModalSubstep]);

  useEffect(() => {
    const handleCurrency = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      if (customEvent.detail) {
        transitionTo(() => setModalSubstep('submit'));
      }
    };
    window.addEventListener('guide:currency-selected', handleCurrency);
    return () => window.removeEventListener('guide:currency-selected', handleCurrency);
  }, []);

  // Strict scroll lock when tour is active
  useEffect(() => {
    if (stage === 'live_guide') {
      const prevOverflow = document.body.style.overflow;
      const prevTouchAction = document.body.style.touchAction;
      document.body.style.overflow = 'hidden';
      document.body.style.touchAction = 'none';
      document.body.classList.add('guide-no-scroll');

      const preventScroll = (e: TouchEvent | WheelEvent) => {
        const target = e.target as HTMLElement | null;
        if (target && (target.closest('.onboarding-guide-hud') || target.closest('[role="dialog"]') || target.closest('.modal-scrollable'))) {
          return;
        }
        e.preventDefault();
      };

      window.addEventListener('touchmove', preventScroll, { passive: false });
      window.addEventListener('wheel', preventScroll, { passive: false });

      return () => {
        document.body.style.overflow = prevOverflow;
        document.body.style.touchAction = prevTouchAction;
        document.body.classList.remove('guide-no-scroll');
        window.removeEventListener('touchmove', preventScroll);
        window.removeEventListener('wheel', preventScroll);
      };
    }
  }, [stage]);

  // Trap Escape and Tab focus strictly within target or HUD
  useEffect(() => {
    if (stage !== 'live_guide') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      if (e.key === 'Tab') {
        const hudEl = document.querySelector('.onboarding-guide-hud');
        let currentTargetSelector: string | null = null;
        if (guideStep === 1) {
          if (modalOpen) {
            if (modalSubstep === 'name') currentTargetSelector = '[data-guide-target="account-name-input"]';
            else if (modalSubstep === 'currency') currentTargetSelector = '[data-guide-target="currency-select"]';
            else currentTargetSelector = '[data-guide-target="account-submit-btn"]';
          } else {
            currentTargetSelector = '[data-guide-target="add-account"]';
          }
        } else if (guideStep === 2) {
          if (modalOpen) {
            currentTargetSelector = categoryModalSubstep === 'submit'
              ? '[data-guide-target="category-submit-btn"]'
              : '[data-guide-target="category-name-input"]';
          } else {
            currentTargetSelector = '[data-guide-target="create-category"]';
          }
        } else if (guideStep === 3) {
          if (modalOpen) {
            currentTargetSelector = fundsModalSubstep === 'submit'
              ? '[data-guide-target="funds-submit-btn"]'
              : '[data-guide-target="funds-amount-input"]';
          } else {
            currentTargetSelector = '[data-guide-target="add-funds"]';
          }
        } else if (guideStep === 4) {
          currentTargetSelector = '[data-guide-target="spend"]';
        }

        const targetEl = currentTargetSelector ? (document.querySelector(currentTargetSelector) as HTMLElement | null) : null;
        const active = document.activeElement;
        const inHud = hudEl && hudEl.contains(active);
        const inTarget = targetEl && (targetEl === active || targetEl.contains(active));

        if (!inHud && !inTarget) {
          e.preventDefault();
          if (targetEl && typeof targetEl.focus === 'function') {
            targetEl.focus();
          } else if (hudEl) {
            const focusable = hudEl.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
            if (focusable) focusable.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [stage, guideStep, modalOpen, modalSubstep, categoryModalSubstep, fundsModalSubstep]);

  // Track live modal state instantaneously via MutationObserver
  useEffect(() => {
    if (stage !== 'live_guide') return;

    const checkModal = () => {
      const isMOpen = document.body.classList.contains('modal-open');
      setModalOpen(isMOpen);
    };

    checkModal();
    const obs = new MutationObserver(checkModal);
    obs.observe(document.body, { attributes: true, subtree: true, childList: true });

    return () => obs.disconnect();
  }, [stage]);

  // Set step and substep indicators on body for CSS spotlight & interaction locks
  useEffect(() => {
    if (stage === 'live_guide') {
      document.body.setAttribute('data-guide-step', String(guideStep));
      if (modalOpen) {
        if (guideStep === 1) {
          document.body.setAttribute('data-guide-substep', modalSubstep);
        } else if (guideStep === 2) {
          document.body.setAttribute('data-guide-substep', categoryModalSubstep === 'name' ? 'cat-name' : 'cat-submit');
        } else if (guideStep === 3) {
          document.body.setAttribute('data-guide-substep', fundsModalSubstep === 'amount' ? 'funds-amount' : 'funds-submit');
        }
      } else {
        document.body.removeAttribute('data-guide-substep');
      }
    } else {
      document.body.removeAttribute('data-guide-step');
      document.body.removeAttribute('data-guide-substep');
    }
    return () => {
      document.body.removeAttribute('data-guide-step');
      document.body.removeAttribute('data-guide-substep');
    };
  }, [stage, guideStep, modalOpen, modalSubstep, categoryModalSubstep, fundsModalSubstep]);

  // Intercept Enter key inside modal inputs to cleanly advance substep without premature form submit
  useEffect(() => {
    if (stage !== 'live_guide' || !modalOpen) return;

    const handleEnterKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        if (guideStep === 1) {
          if (modalSubstep === 'name' && hasTypedName) {
            e.preventDefault();
            e.stopPropagation();
            transitionTo(() => setModalSubstep('currency'));
          } else if (modalSubstep === 'currency') {
            e.preventDefault();
            e.stopPropagation();
            transitionTo(() => setModalSubstep('submit'));
          }
        } else if (guideStep === 2) {
          if (categoryModalSubstep === 'name' && hasTypedCategory) {
            e.preventDefault();
            e.stopPropagation();
            transitionTo(() => setCategoryModalSubstep('submit'));
          }
        } else if (guideStep === 3) {
          if (fundsModalSubstep === 'amount' && hasTypedFunds) {
            e.preventDefault();
            e.stopPropagation();
            transitionTo(() => setFundsModalSubstep('submit'));
          }
        }
      }
    };

    window.addEventListener('keydown', handleEnterKey, true);
    return () => window.removeEventListener('keydown', handleEnterKey, true);
  }, [stage, modalOpen, guideStep, modalSubstep, categoryModalSubstep, fundsModalSubstep, hasTypedName, hasTypedCategory, hasTypedFunds]);

  // Automatically return to typing substep whenever the user clicks back into an input field
  useEffect(() => {
    if (stage !== 'live_guide' || !modalOpen) return;

    const handleFocusIn = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.matches('[data-guide-target="account-name-input"]')) {
        setModalSubstep('name');
      } else if (target.matches('[data-guide-target="category-name-input"]')) {
        setCategoryModalSubstep('name');
      } else if (target.matches('[data-guide-target="funds-amount-input"]')) {
        setFundsModalSubstep('amount');
      }
    };

    window.addEventListener('focusin', handleFocusIn);
    return () => window.removeEventListener('focusin', handleFocusIn);
  }, [stage, modalOpen]);

  // ZERO-DELAY target position tracker (Immediate synchronous + RAF + MutationObserver)
  useEffect(() => {
    if (stage !== 'live_guide') {
      setTargetRect(null);
      return;
    }

    const updateTargetRect = () => {
      let selector: string | null = null;
      if (guideStep === 1) {
        if (modalOpen) {
          if (modalSubstep === 'name') {
            selector = '[data-guide-target="account-name-input"]';
          } else if (modalSubstep === 'currency') {
            selector = '[data-guide-target="currency-select"]';
          } else {
            selector = '[data-guide-target="account-submit-btn"]';
          }
        } else {
          selector = '[data-guide-target="add-account"]';
        }
      } else if (guideStep === 2) {
        if (modalOpen) {
          selector = categoryModalSubstep === 'submit'
            ? '[data-guide-target="category-submit-btn"]'
            : '[data-guide-target="category-name-input"]';
        } else {
          selector = '[data-guide-target="create-category"]';
        }
      } else if (guideStep === 3) {
        if (modalOpen) {
          selector = fundsModalSubstep === 'submit'
            ? '[data-guide-target="funds-submit-btn"]'
            : '[data-guide-target="funds-amount-input"]';
        } else {
          selector = '[data-guide-target="add-funds"]';
        }
      } else if (guideStep === 4) {
        selector = '[data-guide-target="spend"]';
      }

      if (selector) {
        const el = document.querySelector(selector);
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            // Only update when the box actually moved — avoids re-rendering every 80ms.
            setTargetRect(prev =>
              prev && prev.top === rect.top && prev.left === rect.left && prev.width === rect.width && prev.height === rect.height
                ? prev
                : rect
            );
            return;
          }
        }
      }
      setTargetRect(null);
    };

    updateTargetRect();
    const rafId = requestAnimationFrame(updateTargetRect);

    // Continuous RAF loop during modal open / step changes to track CSS transitions & animations
    let animCount = 0;
    let animRafId: number | null = null;
    const animLoop = () => {
      updateTargetRect();
      if (++animCount < 40) {
        animRafId = requestAnimationFrame(animLoop);
      }
    };
    animRafId = requestAnimationFrame(animLoop);

    // ResizeObserver for tracking modal opening / resizing and layout changes
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        requestAnimationFrame(updateTargetRect);
      });
      ro.observe(document.body);
      const modalEl = document.querySelector('[role="dialog"], .modal-scrollable');
      if (modalEl) ro.observe(modalEl);
    }

    const obs = new MutationObserver(updateTargetRect);
    obs.observe(document.body, { attributes: true, subtree: true, childList: true });
    window.addEventListener('resize', updateTargetRect);
    window.addEventListener('scroll', updateTargetRect, { capture: true });

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', updateTargetRect);
      vv.addEventListener('scroll', updateTargetRect);
    }

    const fastInterval = setInterval(updateTargetRect, 80);

    return () => {
      cancelAnimationFrame(rafId);
      if (animRafId !== null) cancelAnimationFrame(animRafId);
      if (ro) ro.disconnect();
      obs.disconnect();
      clearInterval(fastInterval);
      window.removeEventListener('resize', updateTargetRect);
      window.removeEventListener('scroll', updateTargetRect, { capture: true });
      if (vv) {
        vv.removeEventListener('resize', updateTargetRect);
        vv.removeEventListener('scroll', updateTargetRect);
      }
    };
  }, [stage, guideStep, modalOpen, modalSubstep, categoryModalSubstep, fundsModalSubstep]);

  // Smooth scroll target into view immediately when it changes
  useEffect(() => {
    if (stage !== 'live_guide') return;

    let targetSelector: string | null = null;
    if (guideStep === 1) {
      if (modalOpen) {
        if (modalSubstep === 'name') {
          targetSelector = '[data-guide-target="account-name-input"]';
        } else if (modalSubstep === 'currency') {
          targetSelector = '[data-guide-target="currency-select"]';
        } else {
          targetSelector = '[data-guide-target="account-submit-btn"]';
        }
      } else {
        targetSelector = '[data-guide-target="add-account"]';
      }
    } else if (guideStep === 2) {
      if (modalOpen) {
        targetSelector = categoryModalSubstep === 'submit'
          ? '[data-guide-target="category-submit-btn"]'
          : '[data-guide-target="category-name-input"]';
      } else {
        targetSelector = '[data-guide-target="create-category"]';
      }
    } else if (guideStep === 3) {
      if (modalOpen) {
        targetSelector = fundsModalSubstep === 'submit'
          ? '[data-guide-target="funds-submit-btn"]'
          : '[data-guide-target="funds-amount-input"]';
      } else {
        targetSelector = '[data-guide-target="add-funds"]';
      }
    } else if (guideStep === 4) {
      targetSelector = '[data-guide-target="spend"]';
    }

    if (targetSelector) {
      const el = document.querySelector(targetSelector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [guideStep, modalOpen, modalSubstep, categoryModalSubstep, fundsModalSubstep, stage]);

  // Track account creation and advance
  useEffect(() => {
    if (stage === 'live_guide' && initialAccountsCount === null) {
      setInitialAccountsCount(accountsCount);
    }
  }, [stage, initialAccountsCount, accountsCount]);

  useEffect(() => {
    if (stage === 'live_guide' && guideStep === 1) {
      if (initialAccountsCount !== null && accountsCount > initialAccountsCount) {
        transitionTo(() => setGuideStep(2));
      } else if (accountsCount > 0 && initialAccountsCount === 0) {
        transitionTo(() => setGuideStep(2));
      }
    }
  }, [stage, guideStep, accountsCount, initialAccountsCount]);

  useEffect(() => {
    const handleAccountCreated = () => {
      if (guideStep === 1) transitionTo(() => setGuideStep(2));
    };
    window.addEventListener('guide:account-created', handleAccountCreated);
    return () => window.removeEventListener('guide:account-created', handleAccountCreated);
  }, [guideStep]);

  // Track category creation and advance
  const [initialCategoriesCount, setInitialCategoriesCount] = useState<number | null>(null);

  useEffect(() => {
    if (stage === 'live_guide' && initialCategoriesCount === null) {
      setInitialCategoriesCount(categoriesCount);
    }
  }, [stage, initialCategoriesCount, categoriesCount]);

  useEffect(() => {
    if (stage === 'live_guide' && guideStep === 2) {
      if (initialCategoriesCount !== null && categoriesCount > initialCategoriesCount) {
        transitionTo(() => setGuideStep(3));
      } else if (categoriesCount > 0 && initialCategoriesCount === 0) {
        transitionTo(() => setGuideStep(3));
      }
    }
  }, [stage, guideStep, categoriesCount, initialCategoriesCount]);

  useEffect(() => {
    const handleCategoryCreated = () => {
      if (guideStep === 2) transitionTo(() => setGuideStep(3));
    };
    window.addEventListener('guide:category-created', handleCategoryCreated);
    return () => window.removeEventListener('guide:category-created', handleCategoryCreated);
  }, [guideStep]);

  // Auto-advance from Step 3 when funds are deposited
  const [step3StartBalance, setStep3StartBalance] = useState<number | null>(null);
  useEffect(() => {
    if (stage === 'live_guide' && guideStep === 3) {
      if (step3StartBalance === null) {
        setStep3StartBalance(totalBalanceRupees);
      }
    } else {
      setStep3StartBalance(null);
    }
  }, [stage, guideStep, totalBalanceRupees, step3StartBalance]);

  useEffect(() => {
    if (
      stage === 'live_guide' &&
      guideStep === 3 &&
      step3StartBalance !== null &&
      totalBalanceRupees > step3StartBalance
    ) {
      transitionTo(() => setGuideStep(4));
    }
  }, [stage, guideStep, totalBalanceRupees, step3StartBalance]);

  useEffect(() => {
    const handleFundsAdded = () => {
      if (guideStep === 3) transitionTo(() => setGuideStep(4));
    };
    window.addEventListener('guide:funds-added', handleFundsAdded);
    return () => window.removeEventListener('guide:funds-added', handleFundsAdded);
  }, [guideStep]);

  const lastNavTabRef = useRef<string | null>(null);
  const onNavigateTabRef = useRef(onNavigateTab);
  useEffect(() => {
    onNavigateTabRef.current = onNavigateTab;
  }, [onNavigateTab]);

  useEffect(() => {
    if (stage === 'live_guide') {
      document.body.setAttribute('data-guide-step', String(guideStep));
      // Steps 1–3 happen in Settings (accounts, categories, money); step 4 shows spending on Home.
      const targetTab = guideStep === 4 ? 'dashboard' : 'settings';
      if (lastNavTabRef.current !== targetTab) {
        lastNavTabRef.current = targetTab;
        if (onNavigateTabRef.current) onNavigateTabRef.current(targetTab as 'dashboard' | 'settings');
      }
    } else {
      document.body.removeAttribute('data-guide-step');
      lastNavTabRef.current = null;
    }
    return () => {
      document.body.removeAttribute('data-guide-step');
    };
  }, [stage, guideStep]);

  const finishOnboarding = (skipped = false) => {
    if (!skipped) track('tour_completed', {});
    if (typeof window !== 'undefined') {
      localStorage.setItem('richingness_onboarding_completed', 'true');
      localStorage.removeItem('richingness_tour_step');
    }
    document.body.removeAttribute('data-guide-step');
    document.body.removeAttribute('data-guide-substep');
    if (onNavigateTab) onNavigateTab('dashboard');
    setStage('completed');
    if (onComplete) onComplete();
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authEmail.trim() || isTransitioning) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      if (supabase) {
        const { error } = await supabase.auth.signInWithOtp({
          email: authEmail.trim(),
          options: { shouldCreateUser: true }
        });
        if (error) throw error;
      }
      setOtpSent(true);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Failed to send one-time code');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode.trim() || isTransitioning) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      if (supabase) {
        const { error } = await supabase.auth.verifyOtp({
          email: authEmail.trim(),
          token: otpCode.trim(),
          type: 'email'
        });
        if (error) throw error;
      }
      transitionTo(() => finishOnboarding());
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setAuthLoading(false);
    }
  };

  const session = useAppStore((s) => s.session);

  // If the user just returned from Google OAuth during onboarding, complete onboarding automatically
  useEffect(() => {
    if (session && !session.isGuest && typeof window !== 'undefined') {
      const pendingOAuth = localStorage.getItem('richingness_onboarding_pending_oauth');
      if (pendingOAuth === '1' || stage === 'login_modal') {
        localStorage.removeItem('richingness_onboarding_pending_oauth');
        localStorage.setItem('richingness_onboarding_completed', 'true');
        localStorage.removeItem('richingness_tour_step');
        setStage('completed');
        if (onComplete) onComplete();
      }
    }
  }, [session, stage, onComplete]);

  const handleGoogleSignIn = async () => {
    if (isTransitioning) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      if (supabase) {
        if (typeof window !== 'undefined') {
          localStorage.setItem('richingness_onboarding_pending_oauth', '1');
        }
        const redirectTo = `${window.location.origin}/auth/callback`;
        await authService.signInWithOAuth('google', redirectTo);
      } else {
        transitionTo(() => finishOnboarding());
      }
    } catch (err: unknown) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('richingness_onboarding_pending_oauth');
      }
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed');
      setAuthLoading(false);
    }
  };

  if (stage === 'completed') {
    return null;
  }

  return (
    <div
      className={`fixed inset-0 ${stage === 'live_guide' ? 'z-[10020]' : 'z-[10000]'} overflow-hidden ${
        isTransitioning
          ? 'pointer-events-none select-none'
          : stage === 'live_guide'
          ? 'pointer-events-none'
          : 'pointer-events-auto'
      }`}
      style={{ width: '100vw', height: '100vh' }}
    >
      {/* ── 1. SINGLE PERSISTENT BACKDROP / SPOTLIGHT SCRIM ── */}
      {/* Stays mounted continuously through welcome, login_modal, and live_guide */}
      <svg
        className="fixed inset-0 z-[10000] w-full h-full pointer-events-none"
        style={{ width: '100vw', height: '100vh', pointerEvents: 'none' }}
      >
        <defs>
          <mask id="guide-spotlight-mask">
            {/* White fills entire mask (solid scrim) */}
            <rect width="100%" height="100%" fill="white" style={{ pointerEvents: 'none' }} />
            {/* Target cutout in black creates the transparent spotlight window */}
            {stage === 'live_guide' && targetRect && (
              <rect
                x={targetRect.left - 4}
                y={targetRect.top - 4}
                width={targetRect.width + 8}
                height={targetRect.height + 8}
                rx={14}
                ry={14}
                fill="black"
                style={{ pointerEvents: 'none' }}
              />
            )}
          </mask>
        </defs>
        {/* Continuous dark scrim: solid #11150F on welcome/login; during the tour a dark layer with a
            spotlight cut-out around the target — in popups too, so only the next thing to tap stays bright */}
        <rect
          width="100%"
          height="100%"
          fill={stage === 'live_guide' ? 'rgba(0, 0, 0, 0.6)' : '#11150F'}
          mask="url(#guide-spotlight-mask)"
          style={{ pointerEvents: 'none' }}
        />
        {/* Dashed green highlight ring around cutout */}
        {stage === 'live_guide' && targetRect && (
          <rect
            x={targetRect.left - 4}
            y={targetRect.top - 4}
            width={targetRect.width + 8}
            height={targetRect.height + 8}
            rx={14}
            ry={14}
            fill="none"
            stroke="#A3C559"
            strokeWidth={2}
            strokeDasharray="6,4"
            style={{ pointerEvents: 'none' }}
          />
        )}
      </svg>

      {/* ── 1.5 CLICK SHIELDS: Blocks clicks on all non-highlighted elements during live_guide ── */}
      {stage === 'live_guide' && (
        targetRect ? (
          <div className="fixed inset-0 pointer-events-none select-none" style={{ zIndex: 10015 }}>
            {/* Top shield: covers full width from top of viewport to top of spotlight */}
            <div
              style={{
                position: 'fixed',
                top: 0,
                left: 0,
                right: 0,
                height: `${Math.max(0, targetRect.top - 4)}px`,
                pointerEvents: 'auto',
                cursor: 'not-allowed'
              }}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
            />
            {/* Bottom shield: covers full width from bottom of spotlight to bottom of viewport */}
            <div
              style={{
                position: 'fixed',
                top: `${targetRect.bottom + 4}px`,
                left: 0,
                right: 0,
                bottom: 0,
                pointerEvents: 'auto',
                cursor: 'not-allowed'
              }}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
            />
            {/* Left shield: covers from left edge to left of spotlight between top and bottom */}
            <div
              style={{
                position: 'fixed',
                top: `${Math.max(0, targetRect.top - 4)}px`,
                left: 0,
                width: `${Math.max(0, targetRect.left - 4)}px`,
                height: `${Math.max(0, targetRect.bottom + 4 - Math.max(0, targetRect.top - 4))}px`,
                pointerEvents: 'auto',
                cursor: 'not-allowed'
              }}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
            />
            {/* Right shield: covers from right of spotlight to right edge between top and bottom */}
            <div
              style={{
                position: 'fixed',
                top: `${Math.max(0, targetRect.top - 4)}px`,
                left: `${targetRect.right + 4}px`,
                right: 0,
                height: `${Math.max(0, targetRect.bottom + 4 - Math.max(0, targetRect.top - 4))}px`,
                pointerEvents: 'auto',
                cursor: 'not-allowed'
              }}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
            />
          </div>
        ) : (
          /* Full screen shield when targetRect is null */
          <div
            className="fixed inset-0 pointer-events-auto"
            style={{ zIndex: 10015, cursor: 'not-allowed' }}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          />
        )
      )}

      {/* ── 2. STAGE 1: GET STARTED / WELCOME SCREEN ── */}
      {stage === 'welcome' && (
        <div className="absolute inset-x-0 top-0 h-[100dvh] z-[10001] overflow-y-auto pointer-events-auto">
          <div className="min-h-full flex flex-col md:justify-center px-5 sm:px-8 md:px-10 lg:px-16 pt-[max(env(safe-area-inset-top),2rem)] pb-[max(env(safe-area-inset-bottom),2rem)] md:py-10">
          <div className="w-full max-w-md sm:max-w-lg md:max-w-4xl lg:max-w-5xl mx-auto mb-2 md:mb-10 animate-fade-in">
            <BrandLogo size={34} slogan />
          </div>
          <div className="flex-1 md:flex-none w-full max-w-md sm:max-w-lg md:max-w-4xl lg:max-w-5xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-8 md:gap-12 lg:gap-16 relative select-none animate-fade-in">
            {/* Content Column: Text & Action (Left on Desktop, Bottom on Mobile) */}
            <div className="w-full md:w-1/2 order-2 md:order-1 space-y-8 flex flex-col justify-center">
              <div className="space-y-4">
                <h1 className="text-[34px] sm:text-[40px] md:text-5xl lg:text-[54px] font-bold text-fg tracking-tight leading-[1.1]">
                  Money, finally<br className="hidden sm:inline" /> making sense.
                </h1>
                <p className="text-base md:text-lg text-sage leading-relaxed max-w-lg">
                  Plan every rupee, set limits that stick, and stop guessing by month&apos;s end.
                </p>
              </div>

              <div>
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => {
                    transitionTo(() => {
                      setStage('choose_path');
                    });
                  }}
                  className={`w-full md:w-auto md:min-w-[220px] py-4 px-8 rounded-2xl bg-primary hover:bg-primary-hover active:scale-[0.98] text-ink font-semibold text-base shadow-lg shadow-primary/15 transition-all cursor-pointer text-center inline-flex items-center justify-center ${
                    isTransitioning ? 'pointer-events-none opacity-80' : ''
                  }`}
                >
                  Get started
                </button>
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => transitionTo(() => setStage('login_modal'))}
                  className="block w-full md:w-auto mt-3 py-2 text-sm font-semibold text-sage hover:text-fg text-center"
                >
                  I already have an account
                </button>
              </div>
            </div>

            {/* Hero Illustration Column (Right on Desktop, Top on Mobile) */}
            <div className="w-full md:w-1/2 order-1 md:order-2 flex-1 md:flex-none flex items-end md:items-center justify-center pb-4 md:pb-0">
              <div className="w-full max-w-[min(360px,40dvh)] sm:max-w-[min(400px,40dvh)] md:max-w-[460px] lg:max-w-[520px] overflow-hidden flex items-center justify-center">
                <HeroIllustration className="w-full h-auto" />
              </div>
            </div>
          </div>
          <WelcomeDetails
            onStart={() => transitionTo(() => setStage('choose_path'))}
            onSignIn={() => transitionTo(() => setStage('login_modal'))}
          />
          </div>
        </div>
      )}

      {/* ── 3. CHOOSE PATH SCREEN (SWAPPED IN ON STAGE === 'CHOOSE_PATH') ── */}
      {stage === 'choose_path' && (
        <div className="absolute inset-0 z-[10001] flex items-center justify-center overflow-y-auto pointer-events-auto px-5 sm:px-6 md:px-10 lg:px-16 py-6 md:py-10">
          <div className="w-full max-w-md sm:max-w-lg md:max-w-3xl lg:max-w-4xl mx-auto min-h-[100dvh] md:min-h-0 md:my-auto flex flex-col justify-between md:justify-center md:gap-8 relative select-none animate-fade-in">
            <div>
              {/* Top back button */}
              <button
                type="button"
                disabled={isTransitioning}
                onClick={() => {
                  transitionTo(() => setStage('welcome'));
                }}
                className={`flex items-center gap-2 text-sm text-sage hover:text-fg transition-colors cursor-pointer pt-2 pb-4 ${
                  isTransitioning ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              {/* Headline & Subtitle */}
              <div className="mt-2 md:mt-4 mb-6 md:mb-8">
                <h1 className="text-3xl sm:text-[34px] md:text-4xl lg:text-[42px] font-bold text-fg tracking-tight leading-tight">
                  How would you like to begin?
                </h1>
                <p className="text-sm md:text-base text-sage mt-2">
                  Pick the path that fits you best.
                </p>
              </div>

              {/* Stacked Options on mobile, 2-column grid on tablet/PC */}
              <div className="space-y-4 md:space-y-0 md:grid md:grid-cols-2 md:gap-6">
                {/* Option 1: New User */}
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => {
                    transitionTo(() => {
                      setGuideStep(accountsCount > 0 ? (categoriesCount > 0 ? (totalBalanceRupees > 0 ? 4 : 3) : 2) : 1);
                      setStage('live_guide');
                    });
                  }}
                  className={`w-full rounded-2xl bg-surface border border-primary p-5 md:p-6 text-left flex items-center gap-4 transition-all hover:bg-surface active:scale-[0.99] cursor-pointer group shadow-lg shadow-black/40 ${
                    isTransitioning ? 'pointer-events-none opacity-80' : ''
                  }`}
                >
                  <span aria-hidden="true" className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-primary/12 border border-primary/25 flex items-center justify-center shrink-0">
                    <Sprout className="w-7 h-7 md:w-8 md:h-8 text-brand" strokeWidth={1.75} />
                  </span>
                  <div className="flex-1 min-w-0 pr-1">
                    <h3 className="text-base sm:text-lg md:text-xl font-bold text-fg group-hover:text-brand transition-colors leading-snug">
                      I&apos;m new to Richingness
                    </h3>
                    <p className="text-xs sm:text-sm text-sage mt-1 md:mt-2 leading-snug">
                      Follow a quick 4-step tour to set up your first account, categories, and budget.
                    </p>
                  </div>
                  <ChevronRight className="w-6 h-6 text-alert shrink-0 transition-transform group-hover:translate-x-1" />
                </button>

                {/* Option 2: Existing User */}
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => {
                    transitionTo(() => {
                      setOtpSent(false);
                      setAuthError(null);
                      setStage('login_modal');
                    });
                  }}
                  className={`w-full rounded-2xl bg-surface border border-line p-5 md:p-6 text-left flex items-center gap-4 transition-all hover:bg-surface active:scale-[0.99] cursor-pointer group shadow-lg shadow-black/40 ${
                    isTransitioning ? 'pointer-events-none opacity-80' : ''
                  }`}
                >
                  <span aria-hidden="true" className="w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-surface-raised border border-line-strong flex items-center justify-center shrink-0">
                    <UserRoundCheck className="w-7 h-7 md:w-8 md:h-8 text-sage" strokeWidth={1.75} />
                  </span>
                  <div className="flex-1 min-w-0 pr-1">
                    <h3 className="text-base sm:text-lg md:text-xl font-bold text-fg group-hover:text-fg transition-colors leading-snug">
                      I&apos;ve used Richingness before
                    </h3>
                    <p className="text-xs sm:text-sm text-sage mt-1 md:mt-2 leading-snug">
                      Sign in to restore your synced vault, or continue offline as a guest.
                    </p>
                  </div>
                  <ChevronRight className="w-6 h-6 text-sage-dim shrink-0 transition-transform group-hover:translate-x-1" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. SIGN IN SCREEN (SWAPPED IN ON STAGE === 'LOGIN_MODAL') ── */}
      {stage === 'login_modal' && (
        <div className="absolute inset-0 z-[10001] flex items-center justify-center overflow-y-auto pointer-events-auto px-5 sm:px-6 md:px-10 py-6 md:py-10">
          <div className="w-full max-w-md sm:max-w-lg mx-auto md:px-8 pt-6 pb-[max(2rem,env(safe-area-inset-bottom))] md:py-8 min-h-[100dvh] md:min-h-0 md:my-auto flex flex-col justify-between md:justify-center md:rounded-3xl md:bg-surface md:border md:border-line md:shadow-2xl relative select-none animate-fade-in">
            <div>
              {/* Top back button */}
              <button
                type="button"
                disabled={isTransitioning}
                onClick={() => {
                  transitionTo(() => setStage('choose_path'));
                }}
                className={`flex items-center gap-2 text-sm text-sage hover:text-fg transition-colors cursor-pointer pt-2 pb-4 ${
                  isTransitioning ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>

              {/* Headline & Subtitle */}
              <div className="mt-4 mb-8">
                <h1 className="text-3xl sm:text-[34px] font-bold text-fg tracking-tight leading-tight">
                  Let&apos;s get you in
                </h1>
                <p className="text-sm text-sage mt-2">
                  {otpSent
                    ? `Enter the 6-digit code sent to ${authEmail}`
                    : "Enter your email and we'll send a one-time code to sign you in."}
                </p>
              </div>

              {authError && (
                <div className="mb-4 p-3 rounded-xl bg-danger/40 border border-danger/40 text-danger text-xs">
                  {authError}
                </div>
              )}

              {/* Email Form / OTP Form */}
              {!otpSent ? (
                <form onSubmit={handleSendOtp} className="space-y-4">
                  <div>
                    <label className="field-label mb-2">
                      Email address
                    </label>
                    <input
                      type="email"
                      required
                      disabled={authLoading || isTransitioning}
                      value={authEmail}
                      onChange={e => setAuthEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="field disabled:opacity-50"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading || isTransitioning || !authEmail.trim()}
                    className="btn btn-primary w-full"
                  >
                    {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>Continue</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <div>
                    <label className="field-label mb-2">
                      One-time code
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      disabled={authLoading || isTransitioning}
                      value={otpCode}
                      onChange={e => setOtpCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="123456"
                      className="field font-brand text-lg font-semibold tracking-[0.25em] text-center disabled:opacity-50"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading || isTransitioning || otpCode.length < 6}
                    className="btn btn-primary w-full"
                  >
                    {authLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>Verify &amp; Sign In</span>
                  </button>

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      disabled={authLoading || isTransitioning}
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode('');
                        setAuthError(null);
                      }}
                      className="text-xs text-sage hover:text-fg cursor-pointer underline underline-offset-4"
                    >
                      Change email
                    </button>
                  </div>
                </form>
              )}

              {/* Guest link */}
              <div className="text-center mt-5">
                <span className="text-xs text-sage">Not ready yet? </span>
                <button
                  type="button"
                  disabled={isTransitioning}
                  onClick={() => {
                    transitionTo(finishOnboarding);
                  }}
                  className="text-xs text-fg underline underline-offset-4 font-semibold hover:text-alert transition-colors cursor-pointer"
                >
                  Continue as guest
                </button>
              </div>

              {/* Divider */}
              <div className="flex items-center gap-3 my-7">
                <div className="flex-1 h-px bg-fg/10" />
                <span className="text-xs text-sage">or continue with</span>
                <div className="flex-1 h-px bg-fg/10" />
              </div>

              {/* Google Sign In Button */}
              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={authLoading || isTransitioning}
                  onClick={handleGoogleSignIn}
                  aria-label="Continue with Google"
                  className="w-12 h-12 rounded-full bg-cream hover:bg-cream/85 active:scale-95 flex items-center justify-center shadow-lg transition-all cursor-pointer disabled:opacity-50"
                >
                  <svg className="w-5 h-5" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                </button>
              </div>
            </div>

            {/* Terms & Privacy footer */}
            <div className="pt-6 pb-2 text-center">
              <p className="text-2xs text-sage-dim leading-relaxed">
                By continuing, you agree to our{' '}
                <a href="/terms" target="_blank" rel="noopener" className="text-sage underline cursor-pointer hover:text-fg">
                  Terms
                </a>{' '}
                and{' '}
                <a href="/privacy" target="_blank" rel="noopener" className="text-sage underline cursor-pointer hover:text-fg">
                  Privacy Policy
                </a>
                .
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ── 4. LIVE GUIDED TOUR OVERLAY (SWAPPED IN ON STAGE === 'LIVE_GUIDE') ── */}
      {stage === 'live_guide' && (
        <>
          {/* Coachmark Tooltip Bubble */}
          {(() => {
            const vv = typeof window !== 'undefined' ? window.visualViewport : null;
            const vpTop = vv ? vv.offsetTop : viewportBox.vpTop;
            const vpLeft = vv ? vv.offsetLeft : viewportBox.vpLeft;
            const vpHeight = vv ? vv.height : viewportBox.vpHeight;
            const vpWidth = vv ? vv.width : viewportBox.vpWidth;
            const hudHeight = tooltipHeight || 190;

            const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
            const isInputFocused = !!activeEl && (
              activeEl.tagName === 'INPUT' ||
              activeEl.tagName === 'TEXTAREA' ||
              activeEl.getAttribute('contenteditable') === 'true'
            );

            // Active input modal substep check
            const isInputTarget = modalOpen && (
              (guideStep === 1 && modalSubstep === 'name') ||
              (guideStep === 2 && categoryModalSubstep === 'name') ||
              (guideStep === 3 && fundsModalSubstep === 'amount')
            );

            // Docking logic inside window.visualViewport:
            // When an input is focused or in an active input substep, or when target is in the upper half of the visible viewport:
            // Dock HUD card above the soft keyboard: vpTop + vpHeight - hudHeight - 16.
            // Otherwise, dock it near the top of the visible screen: vpTop + 16.
            const isTargetInUpperHalf = targetRect
              ? (targetRect.top - vpTop < vpHeight * 0.45)
              : false;

            const dockTop = (isInputFocused || isInputTarget || isTargetInUpperHalf)
              ? (vpTop + vpHeight - hudHeight - 16)
              : (vpTop + 16);

            // Clamp top so the HUD card always stays completely visible inside the active viewport above the soft keyboard
            const minTop = vpTop + 8;
            const maxTop = Math.max(minTop, vpTop + vpHeight - hudHeight - 8);
            let clampedTop = Math.max(minTop, Math.min(dockTop, maxTop));

            // Never let the card cover the thing the user has to tap or type into:
            // move it just below the target, or just above it, whichever fits.
            if (targetRect) {
              const gap = 20;
              const overlaps = clampedTop < targetRect.bottom + gap && clampedTop + hudHeight > targetRect.top - gap;
              if (overlaps) {
                const below = targetRect.bottom + gap;
                const above = targetRect.top - gap - hudHeight;
                if (below + hudHeight <= vpTop + vpHeight - 8) clampedTop = below;
                else if (above >= minTop) clampedTop = above;
              }
            }

            const isCompact = vpHeight < 540;

            // Left / Right adaptive coachmark placement (avoids blocking target while staying inside active area)
            const containerWidth = modalOpen
              ? Math.min(vpWidth - 32, 448)
              : Math.min(vpWidth - 32, 680);
            const containerLeft = vpLeft + Math.max(16, (vpWidth - containerWidth) / 2);
            const containerRight = containerLeft + containerWidth;

            // A compact card docked to the side away from the target.
            const cardWidth = Math.min(300, vpWidth - 32);
            const targetCenterX = targetRect ? targetRect.left + targetRect.width / 2 : vpWidth / 2;

            // If target is in left half of container, dock HUD to the right; if in right half, dock HUD to the left
            const isTargetOnLeft = targetRect
              ? (targetCenterX < (containerLeft + containerRight) / 2)
              : false;

            const cardLeft = isTargetOnLeft
              ? Math.max(vpLeft + 16, containerRight - cardWidth)
              : containerLeft;

            // Curved arrow geometry connecting card edge to target
            const isHudAboveTarget = targetRect ? (clampedTop + hudHeight < targetRect.top) : false;
            // Start the curved arrow from the card corner nearest the target.
            const arrowStartX = isTargetOnLeft
              ? cardLeft + 36
              : cardLeft + cardWidth - 36;
            const arrowStartY = isHudAboveTarget ? clampedTop + hudHeight : clampedTop;
            const arrowEndX = targetCenterX;
            const arrowEndY = isHudAboveTarget
              ? (targetRect ? targetRect.top - 8 : arrowStartY + 40)
              : (targetRect ? targetRect.bottom + 8 : clampedTop - 30);

            const deltaX = arrowEndX - arrowStartX;
            const deltaY = arrowEndY - arrowStartY;

            const cp1X = arrowStartX + deltaX * 0.05;
            const cp1Y = isHudAboveTarget ? arrowStartY + Math.abs(deltaY) * 0.55 : arrowStartY - Math.abs(deltaY) * 0.55;
            const cp2X = arrowEndX - deltaX * 0.15;
            const cp2Y = isHudAboveTarget ? arrowEndY - Math.abs(deltaY) * 0.35 : arrowEndY + Math.abs(deltaY) * 0.35;

            const curvePath = `M ${arrowStartX} ${arrowStartY} C ${cp1X} ${cp1Y}, ${cp2X} ${cp2Y}, ${arrowEndX} ${arrowEndY}`;

            // Step badge text calculation: STEP X OF 4 on outer steps, STEP X OF 4 · Y/Z on modal substeps
            const getStepBadgeText = () => `Step ${guideStep} of 4`;

            // The page is dimmed around the target (popups included), so the arrow is shown on every step.
            const showArrow = !!targetRect;

            return (
              <>
                {/* Full-screen SVG for elegant curved arrow */}
                {showArrow && (
                  <svg
                    className="fixed inset-0 pointer-events-none"
                    style={{ width: '100vw', height: '100vh', zIndex: 10001, pointerEvents: 'none' }}
                  >
                    <defs>
                      <marker
                        id="guide-curved-arrowhead"
                        markerWidth="9"
                        markerHeight="9"
                        refX="5"
                        refY="4.5"
                        orient="auto"
                      >
                        <path d="M1,1.5 L7.5,4.5 L1,7.5 Z" fill="#A3C559" style={{ pointerEvents: 'none' }} />
                      </marker>
                    </defs>
                    <path
                      d={curvePath}
                      fill="none"
                      stroke="#A3C559"
                      strokeWidth={2.5}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      markerEnd="url(#guide-curved-arrowhead)"
                      style={{ pointerEvents: 'none' }}
                    />
                  </svg>
                )}

                {/* Left/Right Docked Coachmark HUD Card */}
                <div
                  ref={tooltipRef}
                  style={{
                    left: `${cardLeft}px`,
                    top: `${clampedTop}px`,
                    width: `${cardWidth}px`,
                    zIndex: 10002
                  }}
                  className={`fixed p-4 rounded-2xl bg-surface border border-primary-pressed shadow-2xl text-fg onboarding-guide-hud onboarding-guide-card animate-fade-in select-none pointer-events-auto z-[10002] ${
                    isCompact ? 'space-y-2' : 'space-y-3'
                  }`}
                >
                  {/* Header: Step counter + Skip All */}
                  <div className={`flex items-center justify-between border-b border-fg/[0.08] ${
                    isCompact ? 'pb-1.5' : 'pb-2'
                  }`}>
                    <span className={`font-brand font-semibold text-brand bg-primary/15 rounded-full border border-line-strong ${
                      isCompact ? 'text-2xs px-2 py-0' : 'text-2xs px-2.5 py-0.5'
                    }`}>
                      {getStepBadgeText()}
                    </span>
                    <button
                      type="button"
                      disabled={isTransitioning}
                      onClick={() => {
                        track('tour_skipped', { step: guideStep });
                        transitionTo(() => finishOnboarding(true));
                      }}
                      className={`font-semibold text-sage hover:text-fg rounded-md hover:bg-fg/10 transition-colors cursor-pointer ${
                        isCompact ? 'text-2xs px-1.5 py-0' : 'text-xs px-2 py-0.5'
                      } ${
                        isTransitioning ? 'pointer-events-none opacity-60' : ''
                      }`}
                    >
                      Skip tour
                    </button>
                  </div>

                  {/* Step 1 Outside Modal */}
                  {guideStep === 1 && !modalOpen && (
                    <div className={isCompact ? 'space-y-1' : 'space-y-1.5'}>
                      <h3 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                        <Wallet className="w-4 h-4 text-brand" />
                        <span>Add your first account</span>
                      </h3>
                      <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                        Where does your money sit? A bank, cash or a wallet.
                      </p>
                      <p className={`text-brand font-medium ${isCompact ? 'text-2xs' : 'text-2xs pt-0.5'}`}>
                        Tap + Add Account.
                      </p>
                    </div>
                  )}

                  {/* Step 1 Inside Modal */}
                  {guideStep === 1 && modalOpen && (
                    <div className={isCompact ? 'space-y-1.5' : 'space-y-2'}>
                      {modalSubstep === 'name' && (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <Wallet className="w-4 h-4 text-brand" />
                            <span>Name it</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Something like HDFC, Cash or Paytm.
                          </p>
                          <p className={`text-brand font-medium ${isCompact ? 'text-2xs' : 'text-2xs'}`}>
                            Then tap Next.
                          </p>
                          <div className="pt-1 flex gap-2">
                            <button
                              type="button"
                              disabled={!hasTypedName || isTransitioning}
                              onClick={() => {
                                transitionTo(() => setModalSubstep('currency'));
                              }}
                              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all text-center flex items-center justify-center gap-1 shadow-md shadow-primary/30 ${
                                hasTypedName && !isTransitioning
                                  ? 'bg-primary hover:bg-primary-hover text-ink cursor-pointer active:scale-98'
                                  : 'bg-surface-raised text-sage-dim cursor-not-allowed opacity-50'
                              }`}
                            >
                              <span>Next</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}

                      {modalSubstep === 'currency' && (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <Wallet className="w-4 h-4 text-brand" />
                            <span>Pick ₹ INR</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Open the list and tap INR.
                          </p>
                        </>
                      )}

                      {modalSubstep === 'submit' && (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <Wallet className="w-4 h-4 text-brand" />
                            <span>Save it</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Tap Create Account.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {/* Step 2 Outside Modal */}
                  {guideStep === 2 && !modalOpen && (
                    <div className={isCompact ? 'space-y-1' : 'space-y-1.5'}>
                      <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                        <FolderTree className="w-4 h-4 text-brand" />
                        <span>Make a category</span>
                      </h4>
                      <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                        Categories are what you spend on, like Rent or Food. Tap + Add next to Accounts &amp; Categories.
                      </p>
                    </div>
                  )}

                  {/* Step 2 Inside Modal */}
                  {guideStep === 2 && modalOpen && (
                    <div className={isCompact ? 'space-y-1.5' : 'space-y-2'}>
                      {categoryModalSubstep === 'name' ? (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <FolderTree className="w-4 h-4 text-brand" />
                            <span>Name it</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Like Rent, Groceries or Fuel.
                          </p>
                          <p className={`text-brand font-medium ${isCompact ? 'text-2xs' : 'text-2xs'}`}>
                            Then tap Next.
                          </p>
                          <div className="pt-1 flex gap-2">
                            <button
                              type="button"
                              disabled={!hasTypedCategory || isTransitioning}
                              onClick={() => {
                                transitionTo(() => setCategoryModalSubstep('submit'));
                              }}
                              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all text-center flex items-center justify-center gap-1 shadow-md shadow-primary/30 ${
                                hasTypedCategory && !isTransitioning
                                  ? 'bg-primary hover:bg-primary-hover text-ink cursor-pointer active:scale-98'
                                  : 'bg-surface-raised text-sage-dim cursor-not-allowed opacity-50'
                              }`}
                            >
                              <span>Next</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <FolderTree className="w-4 h-4 text-brand" />
                            <span>Save it</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Tap Create Category.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {/* Step 3 Outside Modal */}
                  {guideStep === 3 && !modalOpen && (
                    <div className={isCompact ? 'space-y-1' : 'space-y-1.5'}>
                      <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                        <Banknote className="w-4 h-4 text-brand" />
                        <span>Add your money</span>
                      </h4>
                      <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                        Add the money you have right now. You can set up your salary later. Tap + Add Funds.
                      </p>
                    </div>
                  )}

                  {/* Step 3 Inside Modal */}
                  {guideStep === 3 && modalOpen && (
                    <div className={isCompact ? 'space-y-1.5' : 'space-y-2'}>
                      {fundsModalSubstep === 'amount' ? (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <Banknote className="w-4 h-4 text-brand" />
                            <span>How much?</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Type the amount in rupees.
                          </p>
                          <p className={`text-brand font-medium ${isCompact ? 'text-2xs' : 'text-2xs'}`}>
                            Then tap Next.
                          </p>
                          <div className="pt-1 flex gap-2">
                            <button
                              type="button"
                              disabled={!hasTypedFunds || isTransitioning}
                              onClick={() => {
                                transitionTo(() => setFundsModalSubstep('submit'));
                              }}
                              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all text-center flex items-center justify-center gap-1 shadow-md shadow-primary/30 ${
                                hasTypedFunds && !isTransitioning
                                  ? 'bg-primary hover:bg-primary-hover text-ink cursor-pointer active:scale-98'
                                  : 'bg-surface-raised text-sage-dim cursor-not-allowed opacity-50'
                              }`}
                            >
                              <span>Next</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                            <Banknote className="w-4 h-4 text-brand" />
                            <span>Add it</span>
                          </h4>
                          <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                            Tap Deposit &amp; Distribute Funds.
                          </p>
                        </>
                      )}
                    </div>
                  )}

                  {/* Step 4 Outside Modal */}
                  {guideStep === 4 && (
                    <div className={isCompact ? 'space-y-1.5' : 'space-y-2'}>
                      <h4 className={`font-bold text-fg flex items-center gap-1.5 ${isCompact ? 'text-xs' : 'text-sm'}`}>
                        <CreditCard className="w-4 h-4 text-brand" />
                        <span>You&apos;re all set</span>
                      </h4>
                      <p className={`text-sage leading-relaxed ${isCompact ? 'text-2xs' : 'text-xs'}`}>
                        Bought something? Tap Spend on its category. Run short, and we&apos;ll help you cover it from another.
                      </p>
                      <div className={isCompact ? 'pt-0.5' : 'pt-1'}>
                        <button
                          type="button"
                          disabled={isTransitioning}
                          onClick={() => {
                            transitionTo(() => finishOnboarding());
                          }}
                          className={`w-full rounded-lg bg-primary hover:bg-primary-hover text-ink font-semibold transition-all shadow-md cursor-pointer text-center ${
                            isCompact ? 'py-1.5 text-2xs' : 'py-2.5 text-xs'
                          } ${
                            isTransitioning ? 'pointer-events-none opacity-60' : ''
                          }`}
                        >
                          Start budgeting
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            );
          })()}
        </>
      )}
    </div>
  );
}
