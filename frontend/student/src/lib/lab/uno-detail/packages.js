// Package templates adapted from the reference sources supplied in the HAR.
// Geometry only: these helpers never define electrical pins, ratings or catalogue metadata.
import * as THREE from "three";
import { Board } from "./core/board.js";
import {
  dip,
  soic,
  qfp,
  bga,
  qfn,
  cap,
  res,
  crystalHC49,
  capElec,
  button,
} from "./core/parts-ic.js";
import {
  usbB,
  usbMini,
  usbMicro,
  usbA,
  rj45,
  fpc,
  microSD,
  audioJack,
  barrelJack,
  rfModule,
} from "./core/parts-conn.js";
const templates = {
  dip,
  soic,
  qfp,
  bga,
  qfn,
  cap,
  res,
  crystal: crystalHC49,
  capacitor: capElec,
  button,
  usbB,
  usbMini,
  usbMicro,
  usbA,
  rj45,
  fpc,
  microSD,
  audioJack,
  barrelJack,
  rfModule,
};
export function detailPackage(kind, width, height, depth, options = {}) {
  const b = new Board({ w: 0, h: 0, t: 1.6 });
  const create = templates[kind];
  if (!create) throw new Error("Unknown component package: " + kind);
  const model = create(b, { x: 0, y: 0, ...options });
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model),
    size = bounds.getSize(new THREE.Vector3()),
    centre = bounds.getCenter(new THREE.Vector3());
  const wrapper = new THREE.Group();
  model.removeFromParent();
  model.position.sub(new THREE.Vector3(centre.x, bounds.min.y, centre.z));
  wrapper.add(model);
  wrapper.scale.set(width / size.x, height / size.y, depth / size.z);
  wrapper.traverse((obj) => {
    obj.raycast = () => {};
  });
  return wrapper;
}
