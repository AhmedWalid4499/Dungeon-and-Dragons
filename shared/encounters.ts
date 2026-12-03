/** Encounter difficulty (2024 rules: XP budget per character). Shared by the builder and the session planner. */

/** Low / Moderate / High XP budget per character, by level 1–20. */
export const XP_BUDGET: [number, number, number][] = [
  [50, 75, 100], [100, 150, 200], [150, 225, 400], [250, 375, 500], [500, 750, 1100],
  [600, 1000, 1400], [750, 1300, 1700], [1000, 1700, 2100], [1300, 2000, 2600], [1600, 2300, 3100],
  [1900, 2900, 4100], [2200, 3700, 4700], [2600, 4200, 5400], [2900, 4900, 6200], [3300, 5400, 7800],
  [3800, 6100, 9800], [4500, 7200, 11700], [5000, 8700, 14200], [5500, 10700, 17200], [6400, 13200, 22000],
];

export function partyBudget(levels: number[]) {
  const b = { low: 0, moderate: 0, high: 0 };
  for (const l of levels) {
    const row = XP_BUDGET[Math.max(1, Math.min(20, Math.round(l))) - 1];
    b.low += row[0];
    b.moderate += row[1];
    b.high += row[2];
  }
  return b;
}

export type Difficulty = 'None' | 'Trivial' | 'Easy' | 'Medium' | 'Hard' | 'Deadly';

export function difficultyOf(xp: number, b: ReturnType<typeof partyBudget>): Difficulty {
  if (xp <= 0 || b.high <= 0) return 'None';
  if (xp > b.high * 1.5) return 'Deadly';
  if (xp >= b.high) return 'Hard';
  if (xp >= b.moderate) return 'Medium';
  if (xp >= b.low) return 'Easy';
  return 'Trivial';
}
