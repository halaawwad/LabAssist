/** Keep progress labels and arcs bounded, finite, and readable on small screens. */
export function displayPercent(value: number): number {
  return Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : 0;
}

/** Signed progress changes retain decreases without floating point tails. */
export function displayPercentChange(value: number): number {
  return Number.isFinite(value) ? Math.round(value) : 0;
}
