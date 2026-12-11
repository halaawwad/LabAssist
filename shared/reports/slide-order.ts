/** Stable, non-mutating slide move. Invalid positions preserve the original array. */
export function moveSlideTo<T>(slides: T[], from: number, to: number): T[] {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= slides.length ||
    to >= slides.length ||
    from === to
  )
    return slides;
  const next = [...slides];
  const [slide] = next.splice(from, 1);
  next.splice(to, 0, slide!);
  return next;
}
export function slideDropIndex(
  pointerX: number,
  originX: number,
  offset: number,
  count: number,
  itemWidth = 165,
) {
  return Math.max(0, Math.min(count - 1, Math.floor((pointerX - originX + offset) / itemWidth)));
}
