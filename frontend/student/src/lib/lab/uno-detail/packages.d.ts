import type { Group } from "three";
export type DetailKind =
  | "dip"
  | "qfp"
  | "bga"
  | "soic"
  | "qfn"
  | "cap"
  | "res"
  | "crystal"
  | "capacitor"
  | "button"
  | "usbB"
  | "usbMini"
  | "usbMicro"
  | "usbA"
  | "rj45"
  | "fpc"
  | "microSD"
  | "audioJack"
  | "barrelJack"
  | "rfModule";
export function detailPackage(
  kind: DetailKind,
  width: number,
  height: number,
  depth: number,
  options?: Record<string, unknown>,
): Group;
