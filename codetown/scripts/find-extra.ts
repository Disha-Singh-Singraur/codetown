/* Find the on-screen pixel coordinates of the 'extra' house for a project. */
import { readFileSync } from "fs";
import { computeTownLayout, computeCamera } from "../src/components/town/townLayout";
import * as THREE from "three";

const id = process.argv[2];
const meta = JSON.parse(readFileSync(`.data/projects/${id}/meta.json`, "utf8"));
const layout = computeTownLayout(meta);
const cam = computeCamera(layout);

const W = 1440;
const H = 900;
const camera = new THREE.PerspectiveCamera(45, W / H, 0.5, 6000);
camera.position.set(...cam.pos);
camera.lookAt(new THREE.Vector3(...cam.target));
camera.updateMatrixWorld();

const toScreen = (x: number, y: number, z: number) => {
  const v = new THREE.Vector3(x, y, z).project(camera);
  return [Math.round(((v.x + 1) / 2) * W), Math.round(((1 - v.y) / 2) * H)];
};

const extras = layout.houses.filter((h) => h.kind === "extra");
console.log("extra houses:", extras.map((e) => ({ id: e.id, pos: e.pos })));
console.log("camera:", JSON.stringify(cam));
console.log("radius:", layout.radius, "houses:", layout.houses.length, "towers:", layout.towers.length);
for (const e of extras.slice(0, 4)) {
  const midY = e.height * e.scale * 0.5;
  console.log(`extra ${e.id} world=[${e.pos}] -> screen`, toScreen(e.pos[0], midY, e.pos[1]));
}
// also a couple of known towers for calibration
for (const t of layout.towers.filter((t) => t.kind === "dir").slice(0, 3)) {
  console.log(`tower ${t.name} world=[${t.pos}] -> screen`, toScreen(t.pos[0], t.height * 0.5, t.pos[1]));
}
