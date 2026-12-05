/**
 * Utility functions for Richingness Platform.
 */

/**
 * Formats a BigInt representing paise into a standard decimal string (e.g. ₹100.50).
 */
export function formatPaiseToRupees(paise: bigint): string {
  const isNegative = paise < 0n;
  const absolutePaise = isNegative ? -paise : paise;
  const rupees = absolutePaise / 100n;
  const cents = absolutePaise % 100n;
  const paddedCents = cents.toString().padStart(2, '0');
  return `${isNegative ? '-' : ''}${rupees}.${paddedCents}`;
}

/**
 * Converts a standard decimal currency string to paise BigInt.
 */
export function formatRupeesToPaise(rupees: string): bigint {
  const trimmed = rupees.trim();
  const parts = trimmed.split('.');
  
  if (parts.length > 2) {
    throw new Error('Invalid decimal format');
  }
  
  const wholePart = BigInt(parts[0] || '0');
  const decimalPartString = (parts[1] || '0').substring(0, 2).padEnd(2, '0');
  const decimalPart = BigInt(decimalPartString);
  
  return wholePart * 100n + (wholePart < 0n ? -decimalPart : decimalPart);
}

/**
 * Deep freezes an object to enforce immutability rules.
 */
export function deepFreeze<T extends object>(obj: T): Readonly<T> {
  const propNames = Reflect.ownKeys(obj);
  for (const name of propNames) {
    const value = obj[name as keyof T];
    if (value && typeof value === 'object') {
      deepFreeze(value as object);
    }
  }
  return Object.freeze(obj);
}

/** Groups digits the Indian way: 12,34,567. */
function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  return rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3;
}

/**
 * Display-only formatter for paise amounts: `₹1,23,456` (paise shown only when non-zero, or always
 * with `{ decimals: true }`). Integer math only — no floats touch the amount.
 */
export function formatINR(paise: bigint, opts: { decimals?: boolean; sign?: boolean; symbol?: boolean } = {}): string {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  const rupees = groupIndian((abs / 100n).toString());
  const p = abs % 100n;
  const frac = opts.decimals || p !== 0n ? '.' + p.toString().padStart(2, '0') : '';
  const sym = opts.symbol === false ? '' : '₹';
  const sign = neg ? '−' : opts.sign && abs > 0n ? '+' : '';
  return `${sign}${sym}${rupees}${frac}`;
}

/** Paise → plain rupee string for an input field ("1500" or "1500.50"). */
export function paiseToInput(paise: bigint): string {
  const neg = paise < 0n;
  const abs = neg ? -paise : paise;
  const p = abs % 100n;
  return `${neg ? '-' : ''}${abs / 100n}${p === 0n ? '' : '.' + p.toString().padStart(2, '0')}`;
}
