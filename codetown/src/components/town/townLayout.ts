import type { ProjectMeta, TreeNode } from "@/lib/types";
import { colorForExt } from "@/lib/filemeta";

// ---------------------------------------------------------------------------
// Concentric equal-spaced radial town layout:
//   - project -> main tower at the center [0, 0]
//   - Ring 1  -> all root files & folders equally spaced in a circle around center
//   - Ring d  -> all children of Ring (d-1) towers equally spaced in a circle
//                outside Ring (d-1), connected back to their parent tower
// ---------------------------------------------------------------------------

export type NodeKind = "project" | "dir" | "file" | "extra";

export interface TownNodeBase {
  id: string;
  name: string;
  kind: NodeKind;
  path: string; // dir path / file path / dir path for extras
  ext?: string;
  angle: number;
  pos: [number, number]; // x, z
  scale: number;
  height: number;
  fileCount?: number;
  size?: number;
  hasContent?: boolean;
}

export interface HouseNode extends TownNodeBase {
  kind: "file" | "extra";
  color: string;
}

export interface TowerNode extends TownNodeBase {
  kind: "dir" | "project";
  towerHeight: number;
  label: boolean;
}

export interface RoadSeg {
  from: [number, number];
  to: [number, number];
  w: number;
  major: boolean; // tower-to-tower road
}

export interface TreePos {
  x: number;
  z: number;
  s: number;
}

export interface CloudPos {
  x: number;
  y: number;
  z: number;
  s: number;
  speed: number;
}

export interface ExtraFiles {
  dirPath: string;
  dirName: string;
  files: { name: string; path: string; hasContent: boolean; ext?: string; size: number }[];
}

export interface TownLayout {
  houses: HouseNode[];
  towers: TowerNode[];
  project: TowerNode;
  roads: RoadSeg[];
  trees: TreePos[];
  clouds: CloudPos[];
  radius: number;
  groundRadius: number;
  plazaRadius: number;
  byPath: Map<string, TownNodeBase>;
  extrasByDir: Map<string, ExtraFiles>;
}

const MAX_HOUSES = 850;
const MAX_FILES_PER_FOLDER_START = 14;
const RING_GAP = 22;

interface WorkingDir {
  node: TreeNode;
  path: string;
  files: TreeNode[];
  dirs: TreeNode[];
  shownFiles: TreeNode[];
  extraCount: number;
  fileCount: number;
}

function dirChildren(n: TreeNode) {
  const files: TreeNode[] = [];
  const dirs: TreeNode[] = [];
  for (const c of n.children ?? []) {
    if (c.type === "dir") dirs.push(c);
    else files.push(c);
  }
  files.sort((a, b) => b.size - a.size);
  dirs.sort((a, b) => a.name.localeCompare(b.name));
  return { files, dirs };
}

function subtreeFiles(n: TreeNode): number {
  let c = 0;
  for (const ch of n.children ?? []) {
    if (ch.type === "file") c++;
    else c += subtreeFiles(ch);
  }
  return c;
}

function polar(r: number, a: number): [number, number] {
  return [Math.cos(a) * r, Math.sin(a) * r];
}

export function computeTownLayout(meta: ProjectMeta): TownLayout {
  const root = meta.tree;

  // --- pick a per-folder file cap so the town stays under MAX_HOUSES ------
  let cap = MAX_FILES_PER_FOLDER_START;
  const countHouses = (n: TreeNode, c: number): number => {
    const { files, dirs } = dirChildren(n);
    let sum = Math.min(files.length, c) + (files.length > c ? 1 : 0);
    for (const d of dirs) sum += countHouses(d, c);
    return sum;
  };
  while (cap > 2 && countHouses(root, cap) > MAX_HOUSES) cap -= 2;

  // --- collect working dirs -----------------------------------------------
  const dirs = new Map<string, WorkingDir>();
  const walk = (n: TreeNode) => {
    const { files, dirs: subDirs } = dirChildren(n);
    const wd: WorkingDir = {
      node: n,
      path: n.path,
      files,
      dirs: subDirs,
      shownFiles: files.slice(0, cap),
      extraCount: files.length > cap ? files.length - cap : 0,
      fileCount: subtreeFiles(n),
    };
    dirs.set(n.path, wd);
    for (const d of subDirs) walk(d);
  };
  walk(root);

  const houses: HouseNode[] = [];
  const towers: TowerNode[] = [];
  const roads: RoadSeg[] = [];
  const byPath = new Map<string, TownNodeBase>();
  const extrasByDir = new Map<string, ExtraFiles>();

  // --- main tower at center [0, 0] ----------------------------------------
  const totalFiles = meta.stats.files;
  const mainHeight = Math.max(18, Math.min(34, 15 + Math.log2(totalFiles + 1) * 3.2));
  const project: TowerNode = {
    id: "__project__",
    name: meta.name,
    kind: "project",
    path: "",
    angle: 0,
    pos: [0, 0],
    scale: 1,
    height: mainHeight,
    towerHeight: mainHeight,
    label: true,
    fileCount: totalFiles,
  };
  towers.push(project);
  byPath.set("", project);

  const plazaRadius = 6.5;

  // --- helper to register a file or "+N more" house -----------------------
  const addFileHouse = (
    wd: WorkingDir,
    item: { node: TreeNode; isExtra: boolean },
    pos: [number, number],
    angle: number,
    scale: number,
    roadStart: [number, number]
  ) => {
    if (item.isExtra) {
      const extraFiles: ExtraFiles = {
        dirPath: wd.path,
        dirName: wd.node.name || meta.name,
        files: wd.files.map((f) => ({
          name: f.name,
          path: f.path,
          hasContent: !!f.hasContent,
          ext: f.ext,
          size: f.size,
        })),
      };
      extrasByDir.set(`extra:${wd.path}`, extraFiles);
      const hn: HouseNode = {
        id: `extra:${wd.path}`,
        name: `+${wd.extraCount} more`,
        kind: "extra",
        path: wd.path,
        angle,
        pos,
        scale: scale * 1.15,
        height: 1.9,
        color: "#94a3b8",
      };
      houses.push(hn);
      byPath.set(hn.id, hn);
      roads.push({ from: roadStart, to: pos, w: 1.05 * scale, major: false });
    } else {
      const f = item.node;
      const hn: HouseNode = {
        id: f.path,
        name: f.name,
        kind: "file",
        path: f.path,
        ext: f.ext,
        angle,
        pos,
        scale,
        height: 1.45 + Math.min(1.15, Math.log2(f.size + 1) / 6),
        color: colorForExt(f.ext),
        size: f.size,
        hasContent: !!f.hasContent,
      };
      houses.push(hn);
      byPath.set(f.path, hn);
      roads.push({ from: roadStart, to: pos, w: 1.0 * scale, major: false });
    }
  };

  // --- build rings level by level with equal 1/N sector subdivision -------
  interface RingItem {
    kind: "dir" | "file" | "extra";
    wd: WorkingDir; // for dir: its own wd; for file/extra: parent wd
    node: TreeNode;
    parentPos: [number, number];
    grandParentPos: [number, number] | null;
    localOffset: number; // angular offset from incoming road direction
    angle: number;
    sector: [number, number];
  }

  const rootWd = dirs.get("")!;
  let currentParents: {
    wd: WorkingDir;
    pos: [number, number];
    grandParentPos: [number, number] | null;
    sector: [number, number];
  }[] = [{ wd: rootWd, pos: [0, 0], grandParentPos: null, sector: [Math.PI / 6, Math.PI / 6 + 2 * Math.PI] }];

  let depth = 1;
  let prevRadius = 0;

  while (currentParents.length > 0) {
    const items: RingItem[] = [];
    let minStepAngle = Infinity;

    for (const p of currentParents) {
      const children: { kind: "dir" | "file" | "extra"; wd: WorkingDir; node: TreeNode }[] = [
        ...p.wd.dirs.map((d) => ({ kind: "dir" as const, wd: dirs.get(d.path)!, node: d })),
        ...p.wd.shownFiles.map((f) => ({ kind: "file" as const, wd: p.wd, node: f })),
      ];
      if (p.wd.extraCount > 0) {
        children.push({ kind: "extra", wd: p.wd, node: p.wd.node });
      }
      const k = children.length;
      if (k === 0) continue;

      const [a0, a1] = p.sector;
      const subSpan = (a1 - a0) / k;
      if (k > 1 && subSpan < minStepAngle) minStepAngle = subSpan;

      children.forEach((ch, j) => {
        const s0 = a0 + j * subSpan;
        const s1 = s0 + subSpan;
        items.push({
          kind: ch.kind,
          wd: ch.wd,
          node: ch.node,
          parentPos: p.pos,
          grandParentPos: p.grandParentPos,
          localOffset: (j - (k - 1) / 2) * subSpan,
          angle: (s0 + s1) / 2,
          sector: [s0, s1],
        });
      });
    }

    if (items.length === 0) break;

    const scale = Math.max(0.45, Math.pow(0.84, depth - 1));
    const minSpacing = (depth === 1 ? 8 : 2.8) * scale;
    const rawNeededR = Number.isFinite(minStepAngle)
      ? minSpacing / Math.max(0.02, minStepAngle)
      : 0;
    const neededR = depth === 1 ? rawNeededR : Math.min(prevRadius + 38, rawNeededR);
    const ringRadius = Math.max(
      depth === 1 ? 26 : prevRadius + RING_GAP,
      neededR
    );

    const nextParents: {
      wd: WorkingDir;
      pos: [number, number];
      grandParentPos: [number, number] | null;
      sector: [number, number];
    }[] = [];

    const placed = items.map((item) => {
      let a = item.angle;
      let pos = polar(ringRadius, a);

      // Align all children symmetrically around the incoming road (grandParent -> parent)
      if (depth >= 2 && item.grandParentPos) {
        const dx = item.parentPos[0] - item.grandParentPos[0];
        const dz = item.parentPos[1] - item.grandParentPos[1];
        const dLen = Math.hypot(dx, dz);
        if (dLen > 0.001) {
          const rayAngle = Math.atan2(dz, dx) + item.localOffset;
          const ux = Math.cos(rayAngle);
          const uz = Math.sin(rayAngle);
          const px = item.parentPos[0];
          const pz = item.parentPos[1];
          const b = px * ux + pz * uz;
          const disc = b * b + ringRadius * ringRadius - (px * px + pz * pz);
          if (disc >= 0) {
            const t = -b + Math.sqrt(disc);
            pos = [px + t * ux, pz + t * uz];
            a = Math.atan2(pos[1], pos[0]);
          }
        }
      }
      return { item, a, pos };
    });

    // If items on this circle are too close and there is empty space around them,
    // gently spread crowded neighbors apart along the circle.
    if (depth >= 2 && placed.length >= 2) {
      const TWO_PI = 2 * Math.PI;
      const norm = (ang: number) => ((ang % TWO_PI) + TWO_PI) % TWO_PI;
      const desiredGap = Math.min(
        (11 * scale) / ringRadius,
        (TWO_PI * 0.85) / placed.length
      );
      const order = placed
        .map((p, idx) => ({ idx, a: norm(p.a) }))
        .sort((x, y) => x.a - y.a);

      // Keep angles monotonically increasing (no wrap-around inside the loop)
      const n = order.length;
      const ang = order.map((o) => o.a);
      const getGap = (i: number) =>
        i === n - 1 ? ang[0] + TWO_PI - ang[n - 1] : ang[i + 1] - ang[i];

      for (let pass = 0; pass < 40; pass++) {
        let moved = false;
        for (let i = 0; i < n; i++) {
          const gap = getGap(i);
          if (gap < desiredGap) {
            const need = (desiredGap - gap) * 0.45;
            const prevIdx = (i - 1 + n) % n;
            const nextIdx = (i + 1) % n;
            const backRoom = Math.max(0, getGap(prevIdx) * 0.4);
            const fwdRoom = Math.max(0, getGap(nextIdx) * 0.4);
            const pushBack = Math.min(need, backRoom);
            const pushFwd = Math.min(need, fwdRoom);
            ang[i] -= pushBack;
            if (i === n - 1) {
              ang[0] += pushFwd;
            } else {
              ang[i + 1] += pushFwd;
            }
            moved = true;
          }
        }
        if (!moved) break;
      }

      for (let i = 0; i < n; i++) {
        const finalA = norm(ang[i]);
        placed[order[i].idx].a = finalA;
        placed[order[i].idx].pos = polar(ringRadius, finalA);
      }
    }

    for (const { item, a, pos } of placed) {
      const roadStart =
        depth === 1 ? polar(plazaRadius - 0.3, a) : item.parentPos;

      if (item.kind === "dir") {
        const wd = item.wd;
        const th = Math.max(
          depth === 1 ? 8.5 : 6.5,
          Math.min(depth === 1 ? 18 : 13, (depth === 1 ? 8 : 6) + Math.log2(wd.fileCount + 2) * 2.3)
        );
        const tower: TowerNode = {
          id: wd.path,
          name: wd.node.name,
          kind: "dir",
          path: wd.path,
          angle: a,
          pos,
          scale,
          height: th,
          towerHeight: th,
          label: depth <= 2,
          fileCount: wd.fileCount,
        };
        towers.push(tower);
        byPath.set(wd.path, tower);
        roads.push({ from: roadStart, to: pos, w: 1.85 * scale, major: true });
        nextParents.push({ wd, pos, grandParentPos: item.parentPos, sector: item.sector });
      } else {
        addFileHouse(
          item.wd,
          { node: item.node, isExtra: item.kind === "extra" },
          pos,
          a,
          scale * 0.95,
          roadStart
        );
      }
    }

    prevRadius = ringRadius;
    currentParents = nextParents;
    depth++;
  }

  // --- extent -------------------------------------------------------------
  let radius = Math.max(26, prevRadius + 8);
  for (const h of houses) radius = Math.max(radius, Math.hypot(h.pos[0], h.pos[1]));
  for (const t of towers) radius = Math.max(radius, Math.hypot(t.pos[0], t.pos[1]));
  radius += 8;
  const groundRadius = radius + 28;

  // --- decorative trees ---------------------------------------------------
  const trees: TreePos[] = [];
  const allPos: [number, number][] = [
    ...houses.map((h) => h.pos),
    ...towers.map((t) => t.pos),
  ];
  const distToSeg = (p: [number, number], a: [number, number], b: [number, number]) => {
    const abx = b[0] - a[0];
    const abz = b[1] - a[1];
    const apx = p[0] - a[0];
    const apz = p[1] - a[1];
    const len2 = abx * abx + abz * abz || 1;
    const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / len2));
    const cx = a[0] + abx * t;
    const cz = a[1] + abz * t;
    return Math.hypot(p[0] - cx, p[1] - cz);
  };
  let attempts = 0;
  const wantTrees = Math.min(130, 36 + Math.floor(radius));
  while (trees.length < wantTrees && attempts < wantTrees * 40) {
    attempts++;
    const r = Math.sqrt(Math.random()) * (groundRadius - 6);
    if (r < plazaRadius + 3) continue;
    const a = Math.random() * 2 * Math.PI;
    const p: [number, number] = [Math.cos(a) * r, Math.sin(a) * r];
    let ok = true;
    for (const np of allPos) {
      if (Math.hypot(p[0] - np[0], p[1] - np[1]) < 4.2) {
        ok = false;
        break;
      }
    }
    if (ok) {
      for (const seg of roads) {
        if (distToSeg(p, seg.from, seg.to) < seg.w / 2 + 1.8) {
          ok = false;
          break;
        }
      }
    }
    if (ok) {
      trees.push({ x: p[0], z: p[1], s: 0.75 + Math.random() * 0.65 });
      allPos.push(p);
    }
  }

  return {
    houses,
    towers,
    project,
    roads,
    trees,
    clouds: [],
    radius,
    groundRadius,
    plazaRadius,
    byPath,
    extrasByDir,
  };
}

/** Default camera framing that fits the main tower and the whole town. */
export function computeCamera(layout: TownLayout): {
  pos: [number, number, number];
  target: [number, number, number];
} {
  const R = layout.radius;
  const mainH = layout.project.height;
  const dist = Math.max(R * 1.45, mainH * 2.4 + 20);
  const y = Math.max(R * 0.72, mainH + 18);
  return {
    pos: [0, y, dist],
    target: [0, Math.min(mainH * 0.35, 14), 0],
  };
}
