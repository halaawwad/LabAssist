import { anchoredOffset } from "../../../../../backend/api/src/generated-catalog/assembly-transforms";
import type { Anchor } from "../../../../../shared/lab/buildPlan";
import type { Size3 } from "../../../../../shared/lab/generatedComponent";

/** All dimensions and returned positions are mm, relative to the parent centre. */
export function anchorPosition(
  anchor: Anchor,
  parent: Size3,
  child: Size3,
  rotation: [number, number, number],
  offset: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  return anchoredOffset(anchor, parent, child, rotation, offset);
}

/** Shared with the backend validator so both accept the same attachment points. */
export { pointOnBoard } from "../../../../../backend/api/src/generated-catalog/render-constraints";
