/** Rounds to 2 decimals without binary floating-point drift (1.005 → 1.01). */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface PricedLine {
  type: 'labor' | 'part';
  qty: number;
  unitPrice: number;
}

export function computeTotals(lines: PricedLine[], taxRate: number) {
  let subtotalLabor = 0;
  let subtotalParts = 0;
  for (const l of lines) {
    const t = round2(l.qty * l.unitPrice);
    if (l.type === 'labor') subtotalLabor += t;
    else subtotalParts += t;
  }
  subtotalLabor = round2(subtotalLabor);
  subtotalParts = round2(subtotalParts);
  const subtotal = round2(subtotalLabor + subtotalParts);
  const tax = round2((subtotal * taxRate) / 100);
  return { subtotalLabor, subtotalParts, subtotal, tax, total: round2(subtotal + tax) };
}
