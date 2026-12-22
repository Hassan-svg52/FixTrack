import { loadStripe, type Stripe } from '@stripe/stripe-js';

// Stripe amounts are integers in the currency's smallest unit; these currencies have no minor unit.
const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

export const toMinorUnits = (amount: number, currency: string) => (ZERO_DECIMAL.has(currency.toUpperCase()) ? Math.round(amount) : Math.round(amount * 100));

/** Matches the server: Stripe refuses charges below about USD 0.50. */
export const MIN_ONLINE_AMOUNT = 0.5;

const loaders = new Map<string, Promise<Stripe | null>>();
/** Stripe.js is loaded once per key, and only when a checkout is actually opened. */
export function getStripe(publishableKey: string) {
  let p = loaders.get(publishableKey);
  if (!p) {
    p = loadStripe(publishableKey);
    loaders.set(publishableKey, p);
  }
  return p;
}

/** Stripe's documented test cards, shown on the checkout while test-mode keys are in use. */
export const TEST_CARDS = [
  { number: '4242 4242 4242 4242', label: 'Succeeds' },
  { number: '4000 0025 0000 3155', label: 'Asks for 3-D Secure' },
  { number: '4000 0000 0000 9995', label: 'Declined (insufficient funds)' },
];
