/**
 * Result of a validator that can repair: the usable value (or null), the rules that rejected it,
 * and the repairs applied. Both lists are logged (rule names only, never prompt text or key).
 * Kept free of provider SDKs so pure catalog modules shared with the web lab can use it.
 */
export interface Checked<T> {
  readonly checked: true;
  value: T | null;
  rejected: string[];
  repaired: string[];
}
export const checked = <T>(value: T | null, rejected: string[] = [], repaired: string[] = []): Checked<T> => ({
  checked: true,
  value,
  rejected,
  repaired,
});
