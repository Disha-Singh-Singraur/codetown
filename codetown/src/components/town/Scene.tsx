"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { HouseNode, TownLayout, TownNodeBase, TowerNode } from "./townLayout";
import { computeCamera } from "./townLayout";

export interface FlyTo {
  pos: [number, number, number];
  target: [number, number, number];
  key: number;
  cinematic?: boolean;
}

interface SceneProps {
  layout: TownLayout;
  hoveredId: string | null;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
  flyTo: FlyTo | null;
  showLabels?: boolean;
}

/* ------------------------------ textures ------------------------------- */

function makeGrassTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#5cc746";
  ctx.fillRect(0, 0, 256, 256);
  const specks = ["#53ba3f", "#65cf4e", "#6cd656", "#4eb23b"];
  for (let i = 0; i < 2200; i++) {
    ctx.fillStyle = specks[Math.floor(Math.random() * specks.length)];
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillRect(x, y, 2 + Math.random() * 2, 2 + Math.random() * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const towerTexCache = new Map<string, THREE.Texture>();

/**
 * Generates a cylindrical tower facade texture with small neat white-framed windows
 * matching the storybook tower style.
 */
function makeTowerTexture(bg: string, cols = 4, rows = 3): THREE.Texture {
  const cacheKey = `${bg}|${cols}|${rows}`;
  const cached = towerTexCache.get(cacheKey);
  if (cached) return cached;

  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);

  const wW = 12;
  const wH = 18;
  const gapX = c.width / cols;
  const topPad = 42;
  const bottomPad = 48;
  const usableH = c.height - topPad - bottomPad;
  const stepY = rows > 1 ? usableH / (rows - 1) : 0;

  for (let r = 0; r < rows; r++) {
    const y = rows === 1 ? c.height / 2 - wH / 2 : topPad + r * stepY - wH / 2;
    for (let col = 0; col < cols; col++) {
      const x = col * gapX + gapX / 2 - wW / 2;
      // White frame
      ctx.fillStyle = "#f4f4ee";
      ctx.fillRect(x - 2, y - 2, wW + 4, wH + 4);
      // Window pane
      ctx.fillStyle = (r + col) % 3 === 0 ? "#dbeafe" : "#3a506b";
      ctx.fillRect(x, y, wW, wH);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  towerTexCache.set(cacheKey, tex);
  return tex;
}

/**
 * White-base house wall texture so instanceColor tints the walls while
 * keeping windows and doors crisp.
 */
function makeHouseWallTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 128, 128);

  // Small door
  ctx.fillStyle = "#4a3728";
  ctx.fillRect(52, 82, 24, 46);
  // Two small windows
  ctx.fillStyle = "#eef6ff";
  ctx.fillRect(20, 38, 22, 24);
  ctx.fillRect(86, 38, 22, 24);
  ctx.fillStyle = "#334155";
  ctx.fillRect(23, 41, 16, 18);
  ctx.fillRect(89, 41, 16, 18);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSignSprite(text: string, big = false): THREE.Sprite {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = big ? "700 32px system-ui, sans-serif" : "600 24px system-ui, sans-serif";
  ctx.font = font;
  const tW = ctx.measureText(text).width;
  const padX = big ? 28 : 20;
  const w = Math.ceil(tW + padX * 2);
  const h = big ? 54 : 42;
  c.width = w;
  c.height = h;
  const ctx2 = c.getContext("2d")!;
  ctx2.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx2.strokeStyle = "rgba(15, 23, 42, 0.16)";
  ctx2.lineWidth = 2.5;
  ctx2.beginPath();
  ctx2.roundRect(2, 2, w - 4, h - 4, h / 2);
  ctx2.fill();
  ctx2.stroke();
  ctx2.fillStyle = "#0f172a";
  ctx2.font = font;
  ctx2.textAlign = "center";
  ctx2.textBaseline = "middle";
  ctx2.fillText(text, w / 2, h / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
  );
  sprite.renderOrder = 999;
  const k = big ? 0.045 : 0.036;
  sprite.scale.set(w * k, h * k, 1);
  return sprite;
}

/* ------------------------------ roads & plaza --------------------------- */

function Roads({ layout }: { layout: TownLayout }) {
  const roadGeo = useMemo(() => {
    const geos: THREE.BufferGeometry[] = [];
    const lines: THREE.BufferGeometry[] = [];
    for (const seg of layout.roads) {
      const dx = seg.to[0] - seg.from[0];
      const dz = seg.to[1] - seg.from[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.4) continue;
      const yaw = Math.atan2(-dz, dx);
      const mx = (seg.from[0] + seg.to[0]) / 2;
      const mz = (seg.from[1] + seg.to[1]) / 2;
      const g = new THREE.BoxGeometry(len, 0.08, seg.w);
      g.rotateY(yaw);
      g.translate(mx, 0.04, mz);
      geos.push(g);

      if (seg.major) {
        const line = new THREE.BoxGeometry(len, 0.03, 0.14);
        line.rotateY(yaw);
        line.translate(mx, 0.075, mz);
        lines.push(line);
      }
    }
    return {
      roads: mergeGeometries(geos) ?? new THREE.BufferGeometry(),
      lines: lines.length ? mergeGeometries(lines) : null,
    };
  }, [layout]);

  const plazaR = Math.max(6.5, layout.plazaRadius);

  return (
    <group>
      <mesh geometry={roadGeo.roads} receiveShadow>
        <meshStandardMaterial color="#b4bcc2" roughness={0.92} />
      </mesh>
      {roadGeo.lines && (
        <mesh geometry={roadGeo.lines}>
          <meshStandardMaterial color="#e5e9ec" roughness={0.85} />
        </mesh>
      )}
      {/* Outer cream stone plaza */}
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <cylinderGeometry args={[plazaR, plazaR + 0.3, 0.06, 48]} />
        <meshStandardMaterial color="#e6e3d5" roughness={0.9} />
      </mesh>
      {/* Inner stepped stone plinth */}
      <mesh position={[0, 0.18, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[4.4, 4.7, 0.3, 12]} />
        <meshStandardMaterial color="#dcd8c8" roughness={0.88} />
      </mesh>
    </group>
  );
}

/* ------------------------------ houses --------------------------------- */

function HouseInstances({
  houses,
  hoveredId,
  onHover,
  onNodeClick,
}: {
  houses: HouseNode[];
  hoveredId: string | null;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
}) {
  const baseRef = useRef<THREE.InstancedMesh>(null);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);

  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    houses.forEach((h, i) => m.set(h.id, i));
    return m;
  }, [houses]);

  const wallTex = useMemo(() => makeHouseWallTexture(), []);
  const baseGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const bodyGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const roofGeo = useMemo(() => {
    const g = new THREE.ConeGeometry(1, 1, 4);
    g.rotateY(Math.PI / 4);
    g.translate(0, 0.5, 0);
    return g;
  }, []);

  const baseArgs = useMemo<[THREE.BufferGeometry, undefined, number]>(
    () => [baseGeo, undefined, houses.length],
    [baseGeo, houses.length]
  );
  const bodyArgs = useMemo<[THREE.BufferGeometry, undefined, number]>(
    () => [bodyGeo, undefined, houses.length],
    [bodyGeo, houses.length]
  );
  const roofArgs = useMemo<[THREE.BufferGeometry, undefined, number]>(
    () => [roofGeo, undefined, houses.length],
    [roofGeo, houses.length]
  );

  const baseColors = useMemo(() => {
    const bodies = houses.map((h) => new THREE.Color(h.color));
    const roofs = houses.map((h) =>
      h.kind === "extra" ? new THREE.Color("#d97706") : new THREE.Color("#8c3b2b")
    );
    return { bodies, roofs };
  }, [houses]);

  useLayoutEffect(() => {
    const base = baseRef.current;
    const body = bodyRef.current;
    const roof = roofRef.current;
    if (!base || !body || !roof) return;

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();

    houses.forEach((h, i) => {
      const s = h.scale;
      const hgt = h.height * s;
      const yaw = Math.atan2(-h.pos[0], -h.pos[1]);
      q.setFromAxisAngle(up, yaw);

      // Stone foundation
      pos.set(h.pos[0], 0.12 * s, h.pos[1]);
      scl.set(2.35 * s, 0.24 * s, 2.35 * s);
      m.compose(pos, q, scl);
      base.setMatrixAt(i, m);

      // Cottage walls
      pos.set(h.pos[0], 0.24 * s + hgt / 2, h.pos[1]);
      scl.set(2.1 * s, hgt, 2.1 * s);
      m.compose(pos, q, scl);
      body.setMatrixAt(i, m);

      // Pitched terracotta roof
      pos.set(h.pos[0], 0.24 * s + hgt, h.pos[1]);
      scl.set(1.85 * s, 1.35 * s, 1.85 * s);
      m.compose(pos, q, scl);
      roof.setMatrixAt(i, m);
    });

    base.instanceMatrix.needsUpdate = true;
    body.instanceMatrix.needsUpdate = true;
    roof.instanceMatrix.needsUpdate = true;
  }, [houses, baseArgs, bodyArgs, roofArgs]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    const roof = roofRef.current;
    if (!body || !roof) return;
    houses.forEach((_, i) => {
      body.setColorAt(i, baseColors.bodies[i]);
      roof.setColorAt(i, baseColors.roofs[i]);
    });
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
  }, [houses, baseColors, bodyArgs, roofArgs]);

  useEffect(() => {
    const body = bodyRef.current;
    const roof = roofRef.current;
    if (!body || !roof) return;
    const white = new THREE.Color("#ffffff");
    const tmp = new THREE.Color();
    const apply = (idx: number, on: boolean) => {
      if (idx < 0 || idx >= houses.length) return;
      tmp.copy(baseColors.bodies[idx]);
      if (on) tmp.lerp(white, 0.55);
      body.setColorAt(idx, tmp);
      tmp.copy(baseColors.roofs[idx]);
      if (on) tmp.lerp(white, 0.45);
      roof.setColorAt(idx, tmp);
    };
    if (hoveredId) {
      const idx = indexById.get(hoveredId);
      if (idx !== undefined) {
        apply(idx, true);
        if (body.instanceColor) body.instanceColor.needsUpdate = true;
        if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
      }
      return () => {
        const idx2 = indexById.get(hoveredId);
        if (idx2 !== undefined) apply(idx2, false);
        if (body.instanceColor) body.instanceColor.needsUpdate = true;
        if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
      };
    }
  }, [hoveredId, houses, indexById, baseColors]);

  const hoverMove = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (e.instanceId === undefined || e.instanceId === null) return;
    onHover(houses[e.instanceId], e.clientX ?? 0, e.clientY ?? 0);
  };

  if (houses.length === 0) return null;

  return (
    <group>
      <instancedMesh ref={baseRef} args={baseArgs} frustumCulled={false} receiveShadow>
        <meshStandardMaterial color="#e6e3d5" roughness={0.9} />
      </instancedMesh>
      <instancedMesh
        ref={bodyRef}
        args={bodyArgs}
        frustumCulled={false}
        castShadow
        receiveShadow
        onPointerMove={hoverMove}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHover(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.instanceId === undefined || e.instanceId === null) return;
          onNodeClick(houses[e.instanceId]);
        }}
      >
        <meshStandardMaterial map={wallTex} roughness={0.82} />
      </instancedMesh>
      <instancedMesh
        ref={roofRef}
        args={roofArgs}
        frustumCulled={false}
        castShadow
        onPointerMove={hoverMove}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHover(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (e.instanceId === undefined || e.instanceId === null) return;
          onNodeClick(houses[e.instanceId]);
        }}
      >
        <meshStandardMaterial roughness={0.78} flatShading />
      </instancedMesh>
    </group>
  );
}

/* ------------------------------ towers --------------------------------- */

const TOWER_PALETTE = [
  "#d4a838", // mustard yellow
  "#d96b43", // terracotta orange
  "#58875a", // sage green
  "#7f6eb0", // lavender purple
  "#5ea0b5", // sky blue
  "#b37591", // dusty rose
  "#2d72b2", // cobalt blue
  "#d6886c", // warm peach
];

function towerColor(path: string): string {
  let hash = 0;
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) | 0;
  return TOWER_PALETTE[Math.abs(hash) % TOWER_PALETTE.length];
}

function DirTower({
  node,
  hovered,
  showLabel,
  onHover,
  onNodeClick,
}: {
  node: TowerNode;
  hovered: boolean;
  showLabel: boolean;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
}) {
  const tex = useMemo(() => makeTowerTexture(towerColor(node.path), 4, 3), [node.path]);
  const label = useMemo(
    () => (showLabel && node.label ? makeSignSprite(node.name) : null),
    [showLabel, node.label, node.name]
  );
  const s = node.scale;
  const r = 1.65 * s;
  const h = node.towerHeight * s;

  const events = {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(node, e.clientX ?? 0, e.clientY ?? 0);
    },
    onPointerOut: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(null);
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      onNodeClick(node);
    },
  };

  return (
    <group position={[node.pos[0], 0, node.pos[1]]}>
      {/* Cream stone base plinth */}
      <mesh position={[0, 0.32 * s, 0]} castShadow receiveShadow {...events}>
        <cylinderGeometry args={[r * 1.15, r * 1.25, 0.64 * s, 20]} />
        <meshStandardMaterial color="#e6e3d5" roughness={0.88} />
      </mesh>
      {/* Cylindrical colorful tower body */}
      <mesh position={[0, 0.64 * s + h / 2, 0]} castShadow receiveShadow {...events}>
        <cylinderGeometry args={[r, r * 1.04, h, 20]} />
        <meshStandardMaterial
          map={tex}
          roughness={0.85}
          emissive={hovered ? "#ffffff" : "#000000"}
          emissiveIntensity={hovered ? 0.28 : 0}
        />
      </mesh>
      {/* Subtle dark green eaves collar */}
      <mesh position={[0, 0.64 * s + h + 0.12 * s, 0]} castShadow>
        <cylinderGeometry args={[r * 1.24, r * 1.05, 0.25 * s, 20]} />
        <meshStandardMaterial color="#2a573e" roughness={0.8} />
      </mesh>
      {/* Conical green roof */}
      <mesh position={[0, 0.64 * s + h + 1.4 * s, 0]} castShadow>
        <coneGeometry args={[r * 1.32, 2.35 * s, 20]} />
        <meshStandardMaterial color="#427355" roughness={0.78} />
      </mesh>
      {/* Roof finial spire */}
      <mesh position={[0, 0.64 * s + h + 2.85 * s, 0]} castShadow>
        <cylinderGeometry args={[0.04 * s, 0.07 * s, 0.75 * s, 8]} />
        <meshStandardMaterial color="#345c44" roughness={0.7} />
      </mesh>
      {label && <primitive object={label} position={[0, 0.64 * s + h + 4.2 * s, 0]} />}
    </group>
  );
}

function MainTower({
  node,
  hovered,
  showLabel,
  onHover,
  onNodeClick,
}: {
  node: TowerNode;
  hovered: boolean;
  showLabel: boolean;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
}) {
  const label = useMemo(() => (showLabel ? makeSignSprite(node.name, true) : null), [showLabel, node.name]);
  const h = node.towerHeight;
  const r = 3.1;

  const events = {
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(node, e.clientX ?? 0, e.clientY ?? 0);
    },
    onPointerOut: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      onHover(null);
    },
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      onNodeClick(node);
    },
  };

  return (
    <group>
      {/* Base stone collar */}
      <mesh position={[0, 0.7, 0]} castShadow receiveShadow {...events}>
        <cylinderGeometry args={[r * 1.12, r * 1.2, 0.8, 28]} />
        <meshStandardMaterial color="#dad6c5" roughness={0.88} />
      </mesh>
      {/* Main cream cylindrical shaft */}
      <mesh position={[0, 1.1 + h / 2, 0]} castShadow receiveShadow {...events}>
        <cylinderGeometry args={[r * 0.96, r * 1.04, h, 28]} />
        <meshStandardMaterial
          color="#ebe8da"
          roughness={0.85}
          emissive={hovered ? "#ffffff" : "#000000"}
          emissiveIntensity={hovered ? 0.25 : 0}
        />
      </mesh>
      {/* Decorative dark green band near top */}
      <mesh position={[0, 1.1 + h * 0.82, 0]}>
        <cylinderGeometry args={[r * 0.99, r * 0.99, 0.45, 28]} />
        <meshStandardMaterial color="#2d5e43" roughness={0.8} />
      </mesh>
      {/* Dark green eaves under roof */}
      <mesh position={[0, 1.1 + h + 0.35, 0]} castShadow>
        <cylinderGeometry args={[r * 1.32, r * 1.0, 0.75, 28]} />
        <meshStandardMaterial color="#1f4530" roughness={0.8} />
      </mesh>
      {/* Tall conical dark green roof */}
      <mesh position={[0, 1.1 + h + 3.2, 0]} castShadow>
        <coneGeometry args={[r * 1.36, 5.2, 28]} />
        <meshStandardMaterial color="#2f6b49" roughness={0.75} />
      </mesh>
      {/* Finial tip */}
      <mesh position={[0, 1.1 + h + 6.0, 0]} castShadow>
        <cylinderGeometry args={[0.06, 0.14, 0.9, 10]} />
        <meshStandardMaterial color="#245439" roughness={0.7} />
      </mesh>
      {label && <primitive object={label} position={[0, 1.1 + h + 8.0, 0]} />}
    </group>
  );
}

/* ------------------------------ trees ---------------------------------- */

const TREE_GREENS = ["#4da844", "#5cb852", "#43963b", "#64c259"];

function Trees({ layout }: { layout: TownLayout }) {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const canopyRef = useRef<THREE.InstancedMesh>(null);
  const trees = layout.trees;

  const geos = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.12, 0.18, 1.1, 7);
    trunk.translate(0, 0.55, 0);
    const canopy = new THREE.SphereGeometry(0.95, 12, 10);
    canopy.translate(0, 1.7, 0);
    return { trunk, canopy };
  }, []);

  const trunkArgs = useMemo<[THREE.BufferGeometry, undefined, number]>(
    () => [geos.trunk, undefined, trees.length],
    [geos.trunk, trees.length]
  );
  const canopyArgs = useMemo<[THREE.BufferGeometry, undefined, number]>(
    () => [geos.canopy, undefined, trees.length],
    [geos.canopy, trees.length]
  );

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();

    trees.forEach((t, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.s * 3.1);
      pos.set(t.x, 0, t.z);
      scl.set(t.s, t.s * (0.9 + (i % 4) * 0.08), t.s);
      m.compose(pos, q, scl);
      trunkRef.current?.setMatrixAt(i, m);
      canopyRef.current?.setMatrixAt(i, m);
      col.set(TREE_GREENS[Math.abs(i * 7 + 3) % TREE_GREENS.length]);
      canopyRef.current?.setColorAt(i, col);
    });

    for (const ref of [trunkRef, canopyRef]) {
      if (ref.current) {
        ref.current.instanceMatrix.needsUpdate = true;
        if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
      }
    }
  }, [trees, trunkArgs, canopyArgs]);

  if (trees.length === 0) return null;

  return (
    <group>
      <instancedMesh ref={trunkRef} args={trunkArgs} frustumCulled={false} castShadow>
        <meshStandardMaterial color="#7a5230" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={canopyRef} args={canopyArgs} frustumCulled={false} castShadow>
        <meshStandardMaterial roughness={0.85} />
      </instancedMesh>
    </group>
  );
}

/* ------------------------------ ground ---------------------------------- */

function Ground({ layout }: { layout: TownLayout }) {
  const tex = useMemo(() => {
    const t = makeGrassTexture();
    t.repeat.set(Math.ceil(layout.groundRadius / 4), Math.ceil(layout.groundRadius / 4));
    return t;
  }, [layout.groundRadius]);

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[layout.groundRadius * 1.4, 72]} />
        <meshStandardMaterial map={tex} roughness={0.95} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]}>
        <circleGeometry args={[layout.groundRadius * 6, 48]} />
        <meshStandardMaterial color="#58c242" roughness={1} />
      </mesh>
    </group>
  );
}

/* ------------------------------ camera rig ------------------------------ */

function CameraRig({ flyTo, initialTarget }: { flyTo: FlyTo | null; initialTarget: [number, number, number] }) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as
    | (THREE.EventDispatcher & { target: THREE.Vector3; update: () => void })
    | null;
  const anim = useRef<{
    from: THREE.Vector3;
    to: THREE.Vector3;
    fromT: THREE.Vector3;
    toT: THREE.Vector3;
    cinematic: boolean;
    startAngle: number;
    dAngle: number;
    startDist: number;
    endDist: number;
    arcLift: number;
    arcPullback: number;
    duration: number;
    t: number;
  } | null>(null);

  useEffect(() => {
    if (controls && initialTarget) {
      controls.target.set(...initialTarget);
      controls.update();
    }
  }, [controls, initialTarget]);

  useEffect(() => {
    if (!flyTo) return;
    const from = camera.position.clone();
    const to = new THREE.Vector3(...flyTo.pos);
    const fromT = controls ? controls.target.clone() : new THREE.Vector3(0, 0, 0);
    const toT = new THREE.Vector3(...flyTo.target);

    const startVec = from.clone().sub(fromT);
    const endVec = to.clone().sub(toT);
    const startAngle = Math.atan2(startVec.z, startVec.x);
    const endAngle = Math.atan2(endVec.z, endVec.x);
    let dAngle = Math.atan2(Math.sin(endAngle - startAngle), Math.cos(endAngle - startAngle));
    if (flyTo.cinematic && Math.abs(dAngle) < 0.45) {
      dAngle += dAngle >= 0 ? 0.5 : -0.5;
    }

    const startDist = Math.max(4, Math.hypot(startVec.x, startVec.z));
    const endDist = Math.max(4, Math.hypot(endVec.x, endVec.z));
    const travel = from.distanceTo(to);

    anim.current = {
      from,
      to,
      fromT,
      toT,
      cinematic: !!flyTo.cinematic,
      startAngle,
      dAngle,
      startDist,
      endDist,
      arcLift: flyTo.cinematic ? Math.min(18, Math.max(7, travel * 0.22)) : 0,
      arcPullback: flyTo.cinematic ? Math.min(12, Math.max(3, travel * 0.1)) : 0,
      duration: flyTo.cinematic ? 1.55 : 1.05,
      t: 0,
    };
  }, [flyTo, camera, controls]);

  useFrame((_, dt) => {
    const a = anim.current;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / a.duration);
    // Quintic ease-in-out for silky acceleration and landing
    const t = a.t;
    const e = t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2;

    if (a.cinematic) {
      const targetNow = new THREE.Vector3().lerpVectors(a.fromT, a.toT, e);
      const ang = a.startAngle + a.dAngle * e;
      const bell = Math.sin(e * Math.PI);
      const dist = THREE.MathUtils.lerp(a.startDist, a.endDist, e) + bell * a.arcPullback;
      const y = THREE.MathUtils.lerp(a.from.y, a.to.y, e) + bell * a.arcLift;

      camera.position.set(
        targetNow.x + Math.cos(ang) * dist,
        y,
        targetNow.z + Math.sin(ang) * dist
      );
      if (controls) {
        controls.target.copy(targetNow);
        controls.update();
      }
    } else {
      camera.position.lerpVectors(a.from, a.to, e);
      if (controls) {
        controls.target.lerpVectors(a.fromT, a.toT, e);
        controls.update();
      }
    }
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

/* ------------------------------ scene ----------------------------------- */

function SceneContents({
  layout,
  hoveredId,
  onHover,
  onNodeClick,
  flyTo,
  showLabels = true,
  initialTarget,
}: SceneProps & { initialTarget: [number, number, number] }) {
  const sun = useMemo<[number, number, number]>(
    () => [layout.radius * 1.1, layout.radius * 1.4, layout.radius * 0.65],
    [layout.radius]
  );

  return (
    <>
      <color attach="background" args={["#cde7f4"]} />
      <fog attach="fog" args={["#cde7f4", layout.radius * 1.35, layout.radius * 3.6]} />
      <hemisphereLight args={["#e0f4ff", "#4ca33d", 0.75]} />
      <ambientLight intensity={0.35} />
      <directionalLight
        position={sun}
        color="#fffdf5"
        intensity={1.5}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-(layout.radius + 50)}
        shadow-camera-right={layout.radius + 50}
        shadow-camera-top={layout.radius + 50}
        shadow-camera-bottom={-(layout.radius + 50)}
        shadow-camera-near={10}
        shadow-camera-far={layout.radius * 6}
        shadow-bias={-0.00035}
      />
      <Ground layout={layout} />
      <Roads layout={layout} />
      <HouseInstances
        houses={layout.houses}
        hoveredId={hoveredId}
        onHover={onHover}
        onNodeClick={onNodeClick}
      />
      {layout.towers
        .filter((t) => t.kind === "project")
        .map((t) => (
          <MainTower
            key="main"
            node={t}
            hovered={hoveredId === t.id}
            showLabel={showLabels}
            onHover={onHover}
            onNodeClick={onNodeClick}
          />
        ))}
      {layout.towers
        .filter((t) => t.kind === "dir")
        .map((t) => (
          <DirTower
            key={t.id}
            node={t}
            hovered={hoveredId === t.id}
            showLabel={showLabels}
            onHover={onHover}
            onNodeClick={onNodeClick}
          />
        ))}
      <Trees layout={layout} />
      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2 - 0.05}
        minDistance={6}
        maxDistance={layout.radius * 3.2}
      />
      <CameraRig flyTo={flyTo} initialTarget={initialTarget} />
    </>
  );
}

export default function TownScene(props: SceneProps) {
  const cam = useMemo(() => computeCamera(props.layout), [props.layout]);
  return (
    <Canvas
      shadows
      dpr={[1, 1.5]}
      camera={{ fov: 45, near: 0.5, far: 6000, position: cam.pos }}
      onCreated={({ gl }) => {
        gl.shadowMap.autoUpdate = false;
        gl.shadowMap.needsUpdate = true;
      }}
      onPointerMissed={() => props.onHover(null)}
    >
      <SceneContents {...props} initialTarget={cam.target} />
    </Canvas>
  );
}
