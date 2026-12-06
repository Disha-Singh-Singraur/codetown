"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ProjectMeta } from "@/lib/types";
import { colorForExt, formatBytes } from "@/lib/filemeta";
import { computeTownLayout, computeCamera, type TownNodeBase } from "./townLayout";
import type { FlyTo } from "./Scene";

// Heavy modals (prismjs, react-markdown, mermaid) are code-split so the 3D
// town paints first; they load on demand when actually opened.
const FileModalLazy = dynamic(() => import("@/components/FileModal"), { ssr: false });
const ProjectPanelLazy = dynamic(() => import("@/components/ProjectPanel"), { ssr: false });
const ExtraModalLazy = dynamic(() => import("@/components/ExtraModal"), { ssr: false });

const TownScene = dynamic(() => import("./Scene"), {
  ssr: false,
  loading: () => (
    <div className="absolute inset-0 grid place-items-center bg-[#a8ddf8]">
      <div className="flex flex-col items-center gap-3 text-sky-950">
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" className="lucide-spin">
          <circle cx="12" cy="12" r="9" stroke="rgba(12,74,110,0.3)" strokeWidth="3" />
          <path d="M21 12a9 9 0 0 0-9-9" stroke="#0c4a6e" strokeWidth="3" strokeLinecap="round" />
        </svg>
        <p className="text-sm font-semibold">Building your town…</p>
      </div>
    </div>
  ),
});

interface Tooltip {
  node: TownNodeBase;
  x: number;
  y: number;
}

export default function TownView({ meta }: { meta: ProjectMeta }) {
  const layout = useMemo(() => computeTownLayout(meta), [meta]);
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [openFilePath, setOpenFilePath] = useState<string | null>(null);
  const [extraDir, setExtraDir] = useState<string | null>(null);
  const [folderCardPath, setFolderCardPath] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [flyTo, setFlyTo] = useState<FlyTo | null>(null);

  const resetView = useCallback(() => {
    const cam = computeCamera(layout);
    setFlyTo({
      pos: cam.pos,
      target: cam.target,
      key: Date.now(),
    });
  }, [layout]);

  const flyToNode = useCallback(
    (node: TownNodeBase) => {
      const [x, z] = node.pos;
      const dist = Math.hypot(x, z);
      const dirX = dist > 0.001 ? x / dist : 0;
      const dirZ = dist > 0.001 ? z / dist : 1;
      if (node.kind === "file" || node.kind === "extra") {
        setFlyTo({
          pos: [x + dirX * 13, 8.5, z + dirZ * 13],
          target: [x, 1.4, z],
          key: Date.now(),
        });
      } else if (node.kind === "dir") {
        const h = node.height + 8;
        setFlyTo({
          pos: [x + dirX * (h + 4), Math.max(9, node.height * 0.9), z + dirZ * (h + 4)],
          target: [x, node.height * 0.45, z],
          key: Date.now(),
        });
      }
    },
    []
  );

  const onHover = useCallback((node: TownNodeBase | null, x?: number, y?: number) => {
    if (node) {
      setTooltip({ node, x: x ?? 0, y: y ?? 0 });
      setHoveredId(node.id);
      document.body.style.cursor = "pointer";
    } else {
      setTooltip(null);
      setHoveredId(null);
      document.body.style.cursor = "";
    }
  }, []);

  const openFile = useCallback(
    (path: string, fly = true) => {
      setOpenFilePath(path);
      if (fly) {
        const node = layout.byPath.get(path);
        if (node) flyToNode(node);
      }
    },
    [layout, flyToNode]
  );

  const onNodeClick = useCallback(
    (node: TownNodeBase) => {
      if (node.kind === "file") {
        openFile(node.path, false);
      } else if (node.kind === "extra") {
        setExtraDir(node.id);
      } else if (node.kind === "dir") {
        flyToNode(node);
        setFolderCardPath(node.path);
      } else {
        setPanelOpen(true);
      }
    },
    [flyToNode, openFile]
  );

  // ESC closes the topmost overlay
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (openFilePath) setOpenFilePath(null);
      else if (extraDir) setExtraDir(null);
      else if (folderCardPath) setFolderCardPath(null);
      else if (panelOpen) setPanelOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openFilePath, extraDir, folderCardPath, panelOpen]);

  const legend = useMemo(() => {
    const entries = Object.entries(meta.stats.byExt)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 7);
    return entries.map(([ext, count]) => ({ ext, count, color: colorForExt(ext) }));
  }, [meta.stats.byExt]);

  const folderCard = useMemo(() => {
    if (!folderCardPath) return null;
    return findDirNode(meta.tree, folderCardPath);
  }, [folderCardPath, meta.tree]);

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#a8ddf8]">
      <TownScene
        layout={layout}
        hoveredId={hoveredId}
        onHover={onHover}
        onNodeClick={onNodeClick}
        flyTo={flyTo}
      />

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-3 sm:p-4">
        <div className="glass-chip pointer-events-auto flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-4 py-2.5 text-white">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-sm font-bold text-white/90 transition hover:text-white"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M19 12H5m0 0 6 6m-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            CodeTown
          </Link>
          <span className="hidden h-4 w-px bg-white/20 sm:block" />
          <span className="text-sm font-semibold">{meta.name}</span>
          <span className="hidden items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/80 sm:flex">
            {meta.stats.files} files · {meta.stats.folders} folders
            {meta.source === "github" ? ` · ${meta.branch ?? ""}` : ""}
          </span>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            onClick={resetView}
            className="glass-chip rounded-2xl px-4 py-2.5 text-xs font-bold text-white transition hover:bg-white/20"
          >
            Reset view
          </button>
          <button
            onClick={() => setPanelOpen(true)}
            className="rounded-2xl bg-gradient-to-r from-sky-500 to-indigo-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-sky-900/30 transition hover:brightness-110"
          >
            Project info
          </button>
        </div>
      </div>

      {/* hint */}
      {!panelOpen && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10">
          <div className="glass-chip rounded-full px-4 py-1.5 text-[11px] font-medium text-white/85">
            Drag to orbit · Scroll to zoom · Click a building
          </div>
        </div>
      )}

      {/* legend */}
      <div className="glass-chip pointer-events-none absolute bottom-3 left-3 z-20 max-w-[240px] rounded-2xl p-3">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-white/60">
          House colors
        </p>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5">
          {legend.map((l) => (
            <span key={l.ext} className="flex items-center gap-1.5 text-[11px] font-medium text-white/90">
              <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} />
              .{l.ext}
            </span>
          ))}
        </div>
      </div>

      {/* hover tooltip */}
      {tooltip && (
        <div
          className="glass-dark pointer-events-none fixed z-50 max-w-[280px] rounded-xl px-3.5 py-2.5"
          style={{ left: Math.min(tooltip.x + 14, window.innerWidth - 300), top: tooltip.y + 16 }}
        >
          <p className="truncate text-sm font-bold text-white">{tooltip.node.name}</p>
          <p className="mt-0.5 text-[11px] text-sky-200/90">
            {tooltip.node.kind === "project"
              ? `${meta.name} — click for project info`
              : tooltip.node.kind === "dir"
                ? `${tooltip.node.fileCount} files in this district — click to visit`
                : tooltip.node.kind === "extra"
                  ? "More files here — click to list them"
                  : `${tooltip.node.ext ? `.${tooltip.node.ext} · ` : ""}${
                      tooltip.node.hasContent === false ? "no preview" : formatBytes(tooltip.node.size ?? 0)
                    }`}
          </p>
        </div>
      )}

      {/* folder card */}
      {folderCard && (
        <div className="pop-in glass-dark absolute bottom-4 left-1/2 z-30 max-h-[46vh] w-[min(92vw,560px)] -translate-x-1/2 overflow-hidden rounded-3xl">
          <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <FolderGlyph />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{folderCard.name}</p>
                <p className="truncate text-[11px] text-white/50">{folderCard.path || "project root"}</p>
              </div>
            </div>
            <button
              onClick={() => setFolderCardPath(null)}
              className="rounded-full p-1.5 text-white/60 transition hover:bg-white/10 hover:text-white"
              aria-label="Close"
            >
              <CloseIcon />
            </button>
          </div>
          <div className="nice-scroll grid max-h-[36vh] grid-cols-1 gap-1 overflow-y-auto p-3 sm:grid-cols-2">
            {(folderCard.children ?? []).map((c) =>
              c.type === "dir" ? (
                <button
                  key={c.path}
                  onClick={() => {
                    const node = layout.byPath.get(c.path);
                    if (node) flyToNode(node);
                    setFolderCardPath(c.path);
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-white/85 transition hover:bg-white/10"
                >
                  <FolderGlyph small />
                  <span className="truncate">{c.name}</span>
                </button>
              ) : (
                <button
                  key={c.path}
                  onClick={() => openFile(c.path)}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-medium text-white/85 transition hover:bg-white/10"
                >
                  <span
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]"
                    style={{ background: colorForExt(c.ext) }}
                  />
                  <span className="truncate">{c.name}</span>
                </button>
              )
            )}
            {(folderCard.children ?? []).length === 0 && (
              <p className="col-span-2 px-3 py-6 text-center text-xs text-white/50">
                This district has no buildings on this ring.
              </p>
            )}
          </div>
        </div>
      )}

      {/* modals */}
      {openFilePath && (
        <FileModalLazy
          key={openFilePath}
          projectId={meta.id}
          path={openFilePath}
          projectName={meta.name}
          tree={meta.tree}
          onClose={() => setOpenFilePath(null)}
          onOpenFile={openFile}
        />
      )}
      {extraDir && (
        <ExtraModalLazy
          data={layout.extrasByDir.get(extraDir)}
          onOpenFile={(p) => {
            setExtraDir(null);
            openFile(p, false);
          }}
          onClose={() => setExtraDir(null)}
        />
      )}
      {panelOpen && (
        <ProjectPanelLazy
          projectId={meta.id}
          meta={meta}
          onOpenFile={(p) => openFile(p, false)}
          onClose={() => setPanelOpen(false)}
        />
      )}
    </div>
  );
}

function findDirNode(tree: ProjectMeta["tree"], path: string): ProjectMeta["tree"] | null {
  if (path === "" || path === tree.path) return tree;
  for (const c of tree.children ?? []) {
    if (c.path === path && c.type === "dir") return c;
    if (path.startsWith(c.path + "/") && c.type === "dir") {
      const found = findDirNode(c, path);
      if (found) return found;
    }
  }
  return null;
}

function CloseIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
      <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
    </svg>
  );
}

function FolderGlyph({ small }: { small?: boolean }) {
  const s = small ? 14 : 17;
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="#7cc0ff" strokeWidth="2">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" strokeLinejoin="round" />
    </svg>
  );
}
