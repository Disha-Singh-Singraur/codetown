import type { ProjectMeta, TreeNode } from "@/lib/types";
import { colorForExt } from "@/lib/filemeta";

// ---------------------------------------------------------------------------
// Radial "fractal town" layout:
//   - project  -> main tower at the center
//   - folders  -> towers on rings around their parent tower
//   - files    -> houses on a band between their parent's ring and the next
// Every child sits inside the angular sector of its parent, so rings of
// different subtrees never overlap.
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

const GAP = 16;
const MAX_HOUSES = 850;
const MAX_FILES_PER_FOLDER_START = 14;

interface WorkingDir {
  node: TreeNode;
  path: string;
  files: TreeNode[];
  dirs: TreeNode[];
  shownFiles: TreeNode[];
  extraCount: number;
  weight: number;
  fileCount: number; // all files in subtree
}

function dirChildren(n: TreeNode) {
  const files: TreeNode[] = [];
  const dirs: TreeNode[] = [];
  for (const c of n.children ?? []) {
    if (c.type === "dir") dirs.push(c);
    else files.push(c);
  }
  files.sort((a, b) => b.size - a.size);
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
      weight: 0,
      fileCount: subtreeFiles(n),
    };
    dirs.set(n.path, wd);
    for (const d of subDirs) walk(d);
  };
  walk(root);

  // --- weights: displayed leaves + 1 per dir ------------------------------
  const computeWeight = (wd: WorkingDir): number => {
    let w = Math.min(wd.files.length, cap) + (wd.extraCount > 0 ? 1 : 0) + 1;
    for (const d of wd.dirs) w += computeWeight(dirs.get(d.path)!);
    wd.weight = w;
    return w;
  };
  const rootWd = dirs.get("")!;
  const W1 = rootWd.dirs.reduce((s, d) => s + computeWeight(dirs.get(d.path)!), 0);

  // --- radii ---------------------------------------------------------------
  const rootShown = Math.min(rootWd.files.length, cap) + (rootWd.extraCount > 0 ? 1 : 0);
  const Rf = Math.min(36, Math.max(13, (rootShown * 2.9) / (2 * Math.PI)));
  const plazaRadius = Math.max(5, Math.min(8.5, Rf - 4.5));
  const n1 = rootWd.dirs.length;
  const R1 = Math.max(
    26,
    Rf + 10,
    (6.4 * n1) / (2 * Math.PI),
    (1.15 * W1) / (2 * Math.PI) - GAP * 0.45
  );
  const ringOf = (depth: number) => R1 + (depth - 1) * GAP;
  const fileRingOf = (depth: number) => ringOf(depth) + GAP * 0.45;

  const arcUnit = (r: number) => (W1 > 0 ? (r * 2 * Math.PI) / W1 : 99);
  const houseScaleAt = (r: number) => Math.max(0.4, Math.min(1, arcUnit(r) / 2.7));
  const towerScaleAt = (r: number) => Math.max(0.45, Math.min(1, arcUnit(r) / 6.4));

  const houses: HouseNode[] = [];
  const towers: TowerNode[] = [];
  const roads: RoadSeg[] = [];
  const byPath = new Map<string, TownNodeBase>();
  const extrasByDir = new Map<string, ExtraFiles>();
  let towerTotal = 0;

  const polar = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];

  // --- main tower ----------------------------------------------------------
  const totalFiles = meta.stats.files;
  const mainHeight = Math.max(26, Math.min(60, 24 + Math.log2(totalFiles + 1) * 5.5));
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

  // --- spread helper: place n items inside free intervals of [a0, a1] ------
  const spread = (
    n: number,
    a0: number,
    a1: number,
    reserved: [number, number][],
    radius: number
  ): number[] => {
    if (n === 0) return [];
    const span = a1 - a0;
    if (span <= 0.0001) {
      return Array.from({ length: n }, (_, i) => a0 + (span * (i + 1)) / (n + 1));
    }
    const free: [number, number][] = [];
    let cur = a0;
    const sorted = [...reserved].sort((x, y) => x[0] - y[0]);
    for (const [r0, r1] of sorted) {
      if (r1 <= cur) continue;
      if (r0 > cur) free.push([cur, Math.min(r0, a1)]);
      cur = Math.max(cur, r1);
      if (cur >= a1) break;
    }
    if (cur < a1) free.push([cur, a1]);
    const totalFree = free.reduce((s, [f0, f1]) => s + (f1 - f0), 0);
    const minArc = (n > 1 ? 0.9 : 0.55) / Math.max(radius, 6);
    if (totalFree < n * minArc) {
      return Array.from({ length: n }, (_, i) => a0 + (span * (i + 1)) / (n + 1));
    }
    const angles: number[] = [];
    let idx = 0;
    for (const [f0, f1] of free) {
      const len = f1 - f0;
      const share = Math.max(0, Math.round((len / totalFree) * n));
      for (let i = 0; i < share && idx < n; i++, idx++) {
        const t = (i + 1) / (share + 1);
        angles.push(f0 + len * t);
      }
    }
    while (idx < n) {
      angles.push(a0 + (span * (idx + 1)) / (n + 1));
      idx++;
    }
    return angles;
  };

  // --- file houses ---------------------------------------------------------
  const placeFiles = (
    wd: WorkingDir,
    depth: number,
    sector: [number, number],
    parentPos: [number, number],
    childAngles: number[]
  ) => {
    const radius = depth === 0 ? Rf : fileRingOf(depth);
    const scale = depth === 0 ? 1 : houseScaleAt(radius);
    const items: { node: TreeNode; isExtra: boolean }[] = wd.shownFiles.map((node) => ({
      node,
      isExtra: false,
    }));
    if (wd.extraCount > 0) items.push({ node: wd.node, isExtra: true });

    const [a0, a1] = sector;
    const reserved: [number, number][] = childAngles.map((a) => {
      const pad = Math.min(0.14, 1.7 / Math.max(radius, 6));
      return [a - pad, a + pad];
    });
    const angles = spread(items.length, a0, a1, reserved, radius);

    items.forEach((item, i) => {
      const angle = angles[i] ?? (a0 + a1) / 2;
      const pos = polar(radius, angle);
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
          scale: scale * 1.25,
          height: 2.0,
          color: "#94a3b8",
        };
        houses.push(hn);
        byPath.set(hn.id, hn);
        const roadStart: [number, number] =
          depth === 0 ? polar(plazaRadius + 0.4, angle) : parentPos;
        roads.push({ from: roadStart, to: pos, w: 1.15 * scale, major: false });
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
          height: 1.45 + Math.min(1.25, Math.log2(f.size + 1) / 6),
          color: colorForExt(f.ext),
          size: f.size,
          hasContent: !!f.hasContent,
        };
        houses.push(hn);
        byPath.set(f.path, hn);
        const roadStart: [number, number] =
          depth === 0 ? polar(plazaRadius + 0.4, angle) : parentPos;
        roads.push({ from: roadStart, to: pos, w: 1.05 * scale, major: false });
      }
    });
  };

  // --- folder towers (recursive) -------------------------------------------
  const placeDir = (wd: WorkingDir, depth: number, sector: [number, number], parentPos: [number, number]) => {
    const radius = ringOf(depth);
    const scale = towerScaleAt(radius);
    const angle = (sector[0] + sector[1]) / 2;
    const pos = polar(radius, angle);
    const th = Math.max(8, Math.min(22, 7 + Math.log2(wd.fileCount + 2) * 4));
    const tower: TowerNode = {
      id: wd.path,
      name: wd.node.name,
      kind: "dir",
      path: wd.path,
      angle,
      pos,
      scale,
      height: th,
      towerHeight: th,
      label: depth <= 2,
      fileCount: wd.fileCount,
    };
    towers.push(tower);
    byPath.set(wd.path, tower);
    towerTotal++;
    roads.push({ from: parentPos, to: pos, w: 2.1 * scale, major: true });

    const subDirs = [...wd.dirs].sort(
      (a, b) => (dirs.get(b.path)?.weight ?? 1) - (dirs.get(a.path)?.weight ?? 1)
    );
    const totalW = subDirs.reduce((s, d) => s + (dirs.get(d.path)?.weight ?? 1), 0);
    const childAngles: number[] = [];
    let cursor = sector[0];
    for (const d of subDirs) {
      const w = (dirs.get(d.path)?.weight ?? 1) / (totalW || 1);
      const subSpan = (sector[1] - sector[0]) * w;
      childAngles.push(cursor + subSpan / 2);
      cursor += subSpan;
    }

    placeFiles(wd, depth, sector, pos, childAngles);

    cursor = sector[0];
    for (const d of subDirs) {
      const w = (dirs.get(d.path)?.weight ?? 1) / (totalW || 1);
      const sub: [number, number] = [cursor, cursor + (sector[1] - sector[0]) * w];
      placeDir(dirs.get(d.path)!, depth + 1, sub, pos);
      cursor = sub[1];
    }
  };

  // --- root ---------------------------------------------------------------
  const rootDirs = [...rootWd.dirs].sort(
    (a, b) => (dirs.get(b.path)?.weight ?? 1) - (dirs.get(a.path)?.weight ?? 1)
  );
  const rootChildAngles: number[] = [];
  {
    let cursor = 0;
    for (const d of rootDirs) {
      const w = (dirs.get(d.path)?.weight ?? 1) / (W1 || 1);
      const span = w * 2 * Math.PI;
      rootChildAngles.push(cursor + span / 2);
      cursor += span;
    }
  }
  placeFiles(rootWd, 0, [0, 2 * Math.PI], [0, 0], rootChildAngles);
  {
    let cursor = 0;
    for (const d of rootDirs) {
      const w = (dirs.get(d.path)?.weight ?? 1) / (W1 || 1);
      placeDir(dirs.get(d.path)!, 1, [cursor, cursor + w * 2 * Math.PI], [0, 0]);
      cursor += w * 2 * Math.PI;
    }
  }

  // --- de-clutter labels when the town is dense ---------------------------
  if (towers.length > 36) {
    for (const t of towers) {
      const depth = t.path ? t.path.split("/").length : 0;
      if (depth >= 2) t.label = false;
    }
  }
  if (towers.length > 160) {
    for (const t of towers) if (t.kind === "dir") t.label = false;
  }

  // --- extent -------------------------------------------------------------
  let radius = R1;
  for (const h of houses) radius = Math.max(radius, Math.hypot(h.pos[0], h.pos[1]));
  for (const t of towers) radius = Math.max(radius, Math.hypot(t.pos[0], t.pos[1]));
  radius += 6;
  const groundRadius = radius + 26;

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
  const wantTrees = Math.min(140, 40 + Math.floor(radius));
  while (trees.length < wantTrees && attempts < wantTrees * 40) {
    attempts++;
    const r = Math.sqrt(Math.random()) * (groundRadius - 8);
    if (r < Math.min(Rf * 0.55, 9)) continue;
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
        if (distToSeg(p, seg.from, seg.to) < seg.w / 2 + 1.6) {
          ok = false;
          break;
        }
      }
    }
    if (ok) {
      trees.push({ x: p[0], z: p[1], s: 0.8 + Math.random() * 0.7 });
      allPos.push(p);
    }
  }

  // --- clouds ---------------------------------------------------------------
  const clouds: CloudPos[] = [];
  for (let i = 0; i < 6; i++) {
    const a = Math.random() * 2 * Math.PI;
    const r = (0.35 + Math.random() * 0.7) * radius;
    clouds.push({
      x: Math.cos(a) * r,
      y: 52 + Math.random() * 26,
      z: Math.sin(a) * r,
      s: 0.8 + Math.random() * 1.1,
      speed: 0.5 + Math.random() * 1.1,
    });
  }

  return {
    houses,
    towers,
    project,
    roads,
    trees,
    clouds,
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
  const dist = Math.max(R * 1.45, mainH * 2.6 + 18);
  const y = Math.max(R * 0.75, mainH + 20);
  return {
    pos: [0, y, dist],
    target: [0, Math.min(mainH * 0.4, 16), 0],
  };
}
