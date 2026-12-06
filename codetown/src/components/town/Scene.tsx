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
}

interface SceneProps {
  layout: TownLayout;
  hoveredId: string | null;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
  flyTo: FlyTo | null;
}

/* ------------------------------ textures ------------------------------- */

function makeGrassTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#5cb653";
  ctx.fillRect(0, 0, 256, 256);
  const specks = ["#4ea34a", "#66c458", "#71ca62", "#57ab4e"];
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = specks[Math.floor(Math.random() * specks.length)];
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    ctx.fillRect(x, y, 2 + Math.random() * 2, 2 + Math.random() * 2);
  }
  // subtle darker patches
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = "rgba(60, 130, 55, 0.18)";
    ctx.beginPath();
    ctx.arc(Math.random() * 256, Math.random() * 256, 12 + Math.random() * 26, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const windowsTexCache = new Map<string, THREE.Texture>();

function makeWindowsTexture(bg: string, cols = 3, rows = 8): THREE.Texture {
  const cacheKey = `${bg}|${cols}|${rows}`;
  const cached = windowsTexCache.get(cacheKey);
  if (cached) return cached;
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 224;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, c.width, c.height);
  const wW = 16;
  const wH = 14;
  const gapX = (c.width - cols * wW) / (cols + 1);
  const gapY = (c.height - rows * wH) / (rows + 1);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const lit = Math.random() < 0.38;
      ctx.fillStyle = lit ? "#ffd987" : "#2a3a5c";
      ctx.fillRect(
        gapX + col * (wW + gapX),
        gapY + r * (wH + gapY),
        wW,
        wH
      );
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  windowsTexCache.set(cacheKey, tex);
  return tex;
}

function makeLabelSprite(text: string, sub?: string, big = false): THREE.Sprite {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  const font = big ? "bold 40px" : "bold 30px";
  ctx.font = `${font} system-ui, sans-serif`;
  const tW = ctx.measureText(text).width;
  const subFont = "500 21px system-ui, sans-serif";
  let sW = 0;
  if (sub) {
    ctx.font = subFont;
    sW = ctx.measureText(sub).width;
  }
  const padX = big ? 34 : 26;
  const w = Math.ceil(Math.max(tW, sW) + padX * 2);
  const h = sub ? 88 : 58;
  c.width = w;
  c.height = h;
  const ctx2 = c.getContext("2d")!;
  const r = 18;
  ctx2.fillStyle = "rgba(13, 21, 40, 0.82)";
  ctx2.strokeStyle = "rgba(255,255,255,0.28)";
  ctx2.lineWidth = 3;
  ctx2.beginPath();
  ctx2.roundRect(2, 2, w - 4, h - 4, r);
  ctx2.fill();
  ctx2.stroke();
  ctx2.textAlign = "center";
  ctx2.textBaseline = "middle";
  if (sub) {
    ctx2.fillStyle = "#ffffff";
    ctx2.font = `${font} system-ui, sans-serif`;
    ctx2.fillText(text, w / 2, 32);
    ctx2.fillStyle = "#9ecbff";
    ctx2.font = subFont;
    ctx2.fillText(sub, w / 2, 64);
  } else {
    ctx2.fillStyle = "#ffffff";
    ctx2.font = `${font} system-ui, sans-serif`;
    ctx2.fillText(text, w / 2, h / 2 + 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })
  );
  sprite.renderOrder = 999;
  const k = big ? 0.05 : 0.042;
  sprite.scale.set(w * k, h * k, 1);
  return sprite;
}

/* ------------------------------ roads ---------------------------------- */

function Roads({ layout }: { layout: TownLayout }) {
  const roadGeo = useMemo(() => {
    const geos: THREE.BufferGeometry[] = [];
    const dashes: THREE.BufferGeometry[] = [];
    for (const seg of layout.roads) {
      const dx = seg.to[0] - seg.from[0];
      const dz = seg.to[1] - seg.from[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.4) continue;
      const yaw = Math.atan2(-dz, dx);
      const mx = (seg.from[0] + seg.to[0]) / 2;
      const mz = (seg.from[1] + seg.to[1]) / 2;
      const g = new THREE.BoxGeometry(len, 0.1, seg.w);
      g.rotateY(yaw);
      g.translate(mx, 0.055, mz);
      geos.push(g);
      if (seg.major) {
        const step = 3.4;
        const n = Math.floor(len / step);
        for (let i = 1; i <= n; i++) {
          const t = (i / (n + 1)) * len;
          const px = seg.from[0] + (dx / len) * t;
          const pz = seg.from[1] + (dz / len) * t;
          const d = new THREE.BoxGeometry(Math.min(1.5, len * 0.3), 0.04, 0.22);
          d.rotateY(yaw);
          d.translate(px, 0.07, pz);
          dashes.push(d);
        }
      }
    }
    return {
      roads: mergeGeometries(geos) ?? new THREE.BufferGeometry(),
      dashes: dashes.length ? mergeGeometries(dashes) : null,
    };
  }, [layout]);

  return (
    <group>
      <mesh geometry={roadGeo.roads} receiveShadow>
        <meshStandardMaterial color="#4c5561" roughness={0.95} />
      </mesh>
      {roadGeo.dashes && (
        <mesh geometry={roadGeo.dashes}>
          <meshStandardMaterial color="#e8edf4" roughness={0.8} />
        </mesh>
      )}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[Math.max(5.5, layout.plazaRadius), 40]} />
        <meshStandardMaterial color="#454e59" roughness={0.95} />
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
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);
  const indexById = useMemo(() => {
    const m = new Map<string, number>();
    houses.forEach((h, i) => m.set(h.id, i));
    return m;
  }, [houses]);

  const bodyGeo = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  const roofGeo = useMemo(() => {
    const g = new THREE.ConeGeometry(1, 1, 4);
    g.rotateY(Math.PI / 4);
    g.translate(0, 0.5, 0);
    return g;
  }, []);

  const baseColors = useMemo(() => {
    const bodies = houses.map((h) => new THREE.Color(h.color));
    const roofs = houses.map((h) =>
      h.kind === "extra"
        ? new THREE.Color("#f59e0b")
        : new THREE.Color(h.color).multiplyScalar(0.5)
    );
    return { bodies, roofs };
  }, [houses]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    const roof = roofRef.current;
    if (!body || !roof) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    houses.forEach((h, i) => {
      const s = h.scale;
      const hgt = h.height * s;
      const dx = -h.pos[0];
      const dz = -h.pos[1];
      const yaw = Math.atan2(dx, dz); // face the town center / road side
      q.setFromAxisAngle(up, yaw);
      pos.set(h.pos[0], hgt / 2, h.pos[1]);
      scl.set(2.2 * s, hgt, 2.2 * s);
      m.compose(pos, q, scl);
      body.setMatrixAt(i, m);

      pos.set(h.pos[0], hgt + 0.02, h.pos[1]);
      scl.set(1.75 * s, 1.5 * s, 1.75 * s);
      m.compose(pos, q, scl);
      roof.setMatrixAt(i, m);
    });
    body.instanceMatrix.needsUpdate = true;
    roof.instanceMatrix.needsUpdate = true;
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
  }, [houses]);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    const roof = roofRef.current;
    if (!body || !roof) return;
    houses.forEach((h, i) => {
      body.setColorAt(i, baseColors.bodies[i]);
      roof.setColorAt(i, baseColors.roofs[i]);
    });
    if (body.instanceColor) body.instanceColor.needsUpdate = true;
    if (roof.instanceColor) roof.instanceColor.needsUpdate = true;
  }, [houses, baseColors]);

  // hover highlight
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

  return (
    <group>
      <instancedMesh
        ref={bodyRef}
        args={[bodyGeo, undefined, houses.length]}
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
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
      <instancedMesh
        ref={roofRef}
        args={[roofGeo, undefined, houses.length]}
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
        <meshStandardMaterial roughness={0.75} flatShading />
      </instancedMesh>
    </group>
  );
}

/* ------------------------------ towers --------------------------------- */

const TOWER_PALETTE = ["#5f6fd8", "#6f7de0", "#7a6fd4", "#6884d8", "#7580d9", "#6372cf"];

function towerColor(path: string): string {
  let hash = 0;
  for (let i = 0; i < path.length; i++) hash = (hash * 31 + path.charCodeAt(i)) | 0;
  return TOWER_PALETTE[Math.abs(hash) % TOWER_PALETTE.length];
}

function DirTower({
  node,
  hovered,
  onHover,
  onNodeClick,
}: {
  node: TowerNode;
  hovered: boolean;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
}) {
  const tex = useMemo(() => makeWindowsTexture(towerColor(node.path), 3, 6), [node.path]);
  const label = useMemo(
    () =>
      node.label
        ? makeLabelSprite(node.name, `${node.fileCount ?? 0} ${node.fileCount === 1 ? "file" : "files"}`)
        : null,
    [node.label, node.name, node.fileCount]
  );
  const s = node.scale;
  const w = 3.4 * s;
  const h = node.towerHeight * s;
  return (
    <group position={[node.pos[0], 0, node.pos[1]]}>
      <mesh
        position={[0, h / 2, 0]}
        castShadow
        receiveShadow
        onPointerMove={(e) => {
          e.stopPropagation();
          onHover(node, e.clientX ?? 0, e.clientY ?? 0);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          onHover(null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          onNodeClick(node);
        }}
      >
        <boxGeometry args={[w, h, w]} />
        <meshStandardMaterial
          map={tex}
          roughness={0.85}
          emissive={hovered ? "#93c5fd" : "#000000"}
          emissiveIntensity={hovered ? 0.35 : 0}
        />
      </mesh>
      <mesh position={[0, h + 0.25 * s, 0]} castShadow>
        <boxGeometry args={[w + 0.5 * s, 0.5 * s, w + 0.5 * s]} />
        <meshStandardMaterial color="#3d4a99" roughness={0.8} />
      </mesh>
      <mesh position={[0, h + 1.05 * s, 0]} castShadow>
        <coneGeometry args={[w * 0.72, 1.2 * s, 4]} />
        <meshStandardMaterial color="#2f3a7d" roughness={0.75} flatShading />
      </mesh>
      {label && <primitive object={label} position={[0, h + 3.1 * s, 0]} />}
    </group>
  );
}

function MainTower({
  node,
  hovered,
  onHover,
  onNodeClick,
}: {
  node: TowerNode;
  hovered: boolean;
  onHover: (node: TownNodeBase | null, x?: number, y?: number) => void;
  onNodeClick: (node: TownNodeBase) => void;
}) {
  const tex = useMemo(() => makeWindowsTexture("#4256b8", 4, 10), []);
  const label = useMemo(
    () => makeLabelSprite(node.name, `${node.fileCount ?? 0} ${node.fileCount === 1 ? "file" : "files"}`, true),
    [node.name, node.fileCount]
  );
  const h = node.towerHeight;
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
      <mesh position={[0, 1.5, 0]} castShadow receiveShadow {...events}>
        <boxGeometry args={[9.5, 3, 9.5]} />
        <meshStandardMaterial color="#4c5aa8" roughness={0.8} />
      </mesh>
      <mesh position={[0, 3 + h / 2, 0]} castShadow receiveShadow {...events}>
        <boxGeometry args={[6.6, h, 6.6]} />
        <meshStandardMaterial
          map={tex}
          roughness={0.8}
          emissive={hovered ? "#93c5fd" : "#000000"}
          emissiveIntensity={hovered ? 0.3 : 0}
        />
      </mesh>
      <mesh position={[0, 3 + h + 1.1, 0]} castShadow>
        <boxGeometry args={[4.6, 2.2, 4.6]} />
        <meshStandardMaterial color="#3d4a99" roughness={0.8} />
      </mesh>
      <mesh position={[0, 3 + h + 2.6, 0]} castShadow>
        <coneGeometry args={[3.4, 2, 4]} />
        <meshStandardMaterial color="#2f3a7d" roughness={0.75} flatShading />
      </mesh>
      <mesh position={[0, 3 + h + 4.6, 0]}>
        <cylinderGeometry args={[0.14, 0.14, 3.4, 6]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.5} metalness={0.4} />
      </mesh>
      <mesh position={[0, 3 + h + 6.4, 0]}>
        <sphereGeometry args={[0.45, 12, 12]} />
        <meshStandardMaterial color="#f87171" emissive="#f87171" emissiveIntensity={0.9} />
      </mesh>
      <primitive object={label} position={[0, 3 + h + 8.6, 0]} />
    </group>
  );
}

/* ------------------------------ trees ---------------------------------- */

const TREE_GREENS = ["#2f9e44", "#37b24d", "#2b8a3e", "#40a85a"];

function Trees({ layout }: { layout: TownLayout }) {
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const tier1Ref = useRef<THREE.InstancedMesh>(null);
  const tier2Ref = useRef<THREE.InstancedMesh>(null);
  const trees = layout.trees;

  const geos = useMemo(() => {
    const trunk = new THREE.CylinderGeometry(0.16, 0.24, 1, 6);
    trunk.translate(0, 0.5, 0);
    const t1 = new THREE.ConeGeometry(1.05, 1.7, 7);
    t1.translate(0, 1.75, 0);
    const t2 = new THREE.ConeGeometry(0.72, 1.2, 7);
    t2.translate(0, 2.8, 0);
    return { trunk, t1, t2 };
  }, []);

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    trees.forEach((t, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.s * 3.1);
      pos.set(t.x, 0, t.z);
      scl.set(t.s, t.s * (0.85 + (i % 5) * 0.08), t.s);
      m.compose(pos, q, scl);
      trunkRef.current?.setMatrixAt(i, m);
      tier1Ref.current?.setMatrixAt(i, m);
      tier2Ref.current?.setMatrixAt(i, m);
      col.set(TREE_GREENS[Math.abs(i * 7 + 3) % TREE_GREENS.length]);
      tier1Ref.current?.setColorAt(i, col);
      tier2Ref.current?.setColorAt(i, col);
    });
    for (const ref of [trunkRef, tier1Ref, tier2Ref]) {
      if (ref.current) {
        ref.current.instanceMatrix.needsUpdate = true;
        if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
      }
    }
  }, [trees]);

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[geos.trunk, undefined, trees.length]} castShadow>
        <meshStandardMaterial color="#8a5a33" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={tier1Ref} args={[geos.t1, undefined, trees.length]} castShadow>
        <meshStandardMaterial roughness={0.85} flatShading />
      </instancedMesh>
      <instancedMesh ref={tier2Ref} args={[geos.t2, undefined, trees.length]} castShadow>
        <meshStandardMaterial roughness={0.85} flatShading />
      </instancedMesh>
    </group>
  );
}

/* ------------------------------ clouds --------------------------------- */

function Cloud({ x, y, z, s, speed, bound }: { x: number; y: number; z: number; s: number; speed: number; bound: number }) {
  const ref = useRef<THREE.Group>(null);
  const puffs = useMemo(() => {
    const rng = (seed: number) => {
      let v = seed;
      return () => {
        v = (v * 16807) % 2147483647;
        return (v / 2147483647 + 1) % 1;
      };
    };
    const rand = rng(Math.floor(x * 1000 + z * 37 + y));
    const arr: { p: [number, number, number]; r: number }[] = [];
    const n = 4 + Math.floor(rand() * 3);
    for (let i = 0; i < n; i++) {
      arr.push({
        p: [(rand() - 0.5) * 7, (rand() - 0.5) * 1.4, (rand() - 0.5) * 3.5],
        r: 1.6 + rand() * 1.6,
      });
    }
    return arr;
  }, [x, y, z]);

  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    g.position.x += speed * dt;
    if (g.position.x > bound) g.position.x = -bound;
  });

  return (
    <group ref={ref} position={[x, y, z]} scale={[s, s, s]}>
      {puffs.map((p, i) => (
        <mesh key={i} position={p.p}>
          <sphereGeometry args={[p.r, 10, 8]} />
          <meshStandardMaterial color="#ffffff" roughness={1} flatShading />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------------ ground ---------------------------------- */

function Ground({ layout }: { layout: TownLayout }) {
  const tex = useMemo(() => {
    const t = makeGrassTexture();
    t.repeat.set(Math.ceil(layout.groundRadius / 5), Math.ceil(layout.groundRadius / 5));
    return t;
  }, [layout.groundRadius]);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[layout.groundRadius, 72]} />
        <meshStandardMaterial map={tex} roughness={0.95} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
        <circleGeometry args={[layout.groundRadius * 2.6, 48]} />
        <meshStandardMaterial color="#4d9d44" roughness={1} />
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
    anim.current = {
      from: camera.position.clone(),
      to: new THREE.Vector3(...flyTo.pos),
      fromT: controls ? controls.target.clone() : new THREE.Vector3(0, 0, 0),
      toT: new THREE.Vector3(...flyTo.target),
      t: 0,
    };
  }, [flyTo, camera, controls]);

  useFrame((_, dt) => {
    const a = anim.current;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / 1.15);
    const e = a.t < 0.5 ? 4 * a.t ** 3 : 1 - (-2 * a.t + 2) ** 3 / 2;
    camera.position.lerpVectors(a.from, a.to, e);
    if (controls) {
      controls.target.lerpVectors(a.fromT, a.toT, e);
      controls.update();
    }
    if (a.t >= 1) anim.current = null;
  });
  return null;
}

/* ------------------------------ scene ----------------------------------- */

function SceneContents({ layout, hoveredId, onHover, onNodeClick, flyTo, initialTarget }: SceneProps & { initialTarget: [number, number, number] }) {
  const sun = useMemo<[number, number, number]>(
    () => [layout.radius * 1.1, layout.radius * 1.5, layout.radius * 0.7],
    [layout.radius]
  );
  return (
    <>
      <color attach="background" args={["#8fd0f8"]} />
      <fog attach="fog" args={["#8fd0f8", layout.radius * 2.2, layout.radius * 5.2]} />
      <hemisphereLight args={["#bfe3ff", "#4a8f3c", 0.55]} />
      <ambientLight intensity={0.3} />
      <directionalLight
        position={sun}
        intensity={1.55}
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
            onHover={onHover}
            onNodeClick={onNodeClick}
          />
        ))}
      <Trees layout={layout} />
      {layout.clouds.map((c, i) => (
        <Cloud
          key={i}
          x={c.x}
          y={c.y}
          z={c.z}
          s={c.s}
          speed={c.speed}
          bound={layout.groundRadius * 1.5}
        />
      ))}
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
