// Dice notation parser and roller.
// Supports: 2d6+3, d20, 4d6kh3 (keep highest), 2d20kl1 (keep lowest), d%, 1d8+1d6+2, 3d6-1

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

export interface DiceTerm {
  kind: 'dice';
  sign: 1 | -1;
  count: number;
  sides: number;
  keep?: { type: 'h' | 'l'; n: number };
  rolls: number[];
  kept: boolean[];
  subtotal: number;
}
export interface ConstTerm {
  kind: 'const';
  sign: 1 | -1;
  value: number;
}
export type Term = DiceTerm | ConstTerm;

export interface RollResult {
  expr: string;
  mode: RollMode;
  terms: Term[];
  total: number;
  /** 'crit' for a natural 20 on a single d20 roll, 'fumble' for a natural 1. */
  natural?: 'crit' | 'fumble';
}

const TERM_RE = /([+-]?)\s*(?:(\d*)d(\d+|%)(?:k([hl])?(\d+))?|(\d+))/gy;

export function normalizeExpr(expr: string) {
  return expr.replace(/\s+/g, '').toLowerCase();
}

export function parseDice(input: string): Omit<DiceTerm | ConstTerm, 'rolls' | 'kept' | 'subtotal'>[] | null {
  const expr = normalizeExpr(input);
  if (!expr || expr.length > 60) return null;
  const terms: any[] = [];
  TERM_RE.lastIndex = 0;
  let pos = 0;
  while (pos < expr.length) {
    TERM_RE.lastIndex = pos;
    const m = TERM_RE.exec(expr);
    if (!m || m.index !== pos || m[0] === '') return null;
    if (terms.length > 0 && !m[1]) return null; // terms after the first need an operator
    const sign = m[1] === '-' ? -1 : 1;
    if (m[6] !== undefined) {
      terms.push({ kind: 'const', sign, value: Number(m[6]) });
    } else {
      const count = m[2] ? Number(m[2]) : 1;
      const sides = m[3] === '%' ? 100 : Number(m[3]);
      if (count < 1 || count > 100 || sides < 2 || sides > 1000) return null;
      const term: any = { kind: 'dice', sign, count, sides };
      if (m[5]) {
        const n = Number(m[5]);
        if (n < 1 || n > count) return null;
        term.keep = { type: (m[4] as 'h' | 'l') || 'h', n };
      }
      terms.push(term);
    }
    pos = TERM_RE.lastIndex;
  }
  if (terms.length === 0 || terms.length > 12) return null;
  return terms;
}

export type Rng = (sides: number) => number;
export const mathRng: Rng = (sides) => 1 + Math.floor(Math.random() * sides);

/** Roll an expression. Advantage/disadvantage applies to the first single d20 term. */
export function roll(expr: string, mode: RollMode = 'normal', rng: Rng = mathRng): RollResult | null {
  const parsed = parseDice(expr);
  if (!parsed) return null;
  let modeApplied = false;
  const terms: Term[] = parsed.map((p: any) => {
    if (p.kind === 'const') return p as ConstTerm;
    let { count, keep } = p;
    if (mode !== 'normal' && !modeApplied && p.sides === 20 && count === 1 && !keep) {
      count = 2;
      keep = { type: mode === 'advantage' ? 'h' : 'l', n: 1 };
      modeApplied = true;
    }
    const rolls = Array.from({ length: count }, () => rng(p.sides));
    let kept = rolls.map(() => true);
    if (keep) {
      const order = rolls.map((v, i) => [v, i]).sort((a, b) => (keep.type === 'h' ? b[0] - a[0] : a[0] - b[0]));
      kept = rolls.map(() => false);
      order.slice(0, keep.n).forEach(([, i]) => (kept[i] = true));
    }
    const subtotal = rolls.reduce((s, v, i) => s + (kept[i] ? v : 0), 0);
    return { kind: 'dice', sign: p.sign, count, sides: p.sides, keep, rolls, kept, subtotal } as DiceTerm;
  });
  const total = terms.reduce((s, t) => s + t.sign * (t.kind === 'const' ? t.value : t.subtotal), 0);
  const result: RollResult = { expr: normalizeExpr(expr), mode: modeApplied ? mode : 'normal', terms, total };
  const d20s = terms.filter((t): t is DiceTerm => t.kind === 'dice' && t.sides === 20);
  if (d20s.length === 1 && d20s[0].kept.filter(Boolean).length === 1) {
    const nat = d20s[0].rolls[d20s[0].kept.indexOf(true)];
    if (nat === 20) result.natural = 'crit';
    else if (nat === 1) result.natural = 'fumble';
  }
  return result;
}

/** Average value of an expression, e.g. for monster HP "2d8+2" -> 11. */
export function average(expr: string): number | null {
  const parsed = parseDice(expr);
  if (!parsed) return null;
  return Math.floor(
    parsed.reduce((s: number, p: any) => {
      if (p.kind === 'const') return s + p.sign * p.value;
      const n = p.keep ? p.keep.n : p.count;
      return s + p.sign * n * ((p.sides + 1) / 2);
    }, 0),
  );
}

export function d20Expr(bonus: number) {
  return bonus === 0 ? '1d20' : `1d20${bonus > 0 ? '+' : ''}${bonus}`;
}
