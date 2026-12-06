"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ProjectMeta } from "@/lib/types";
import { colorForExt, EXT_COLORS, formatBytes, OTHER_COLOR } from "@/lib/filemeta";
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
  const [showLabels, setShowLabels] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const openTimerRef = useRef<number | null>(null);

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
          cinematic: true,
        });
      } else if (node.kind === "dir") {
        const h = node.height + 8;
        setFlyTo({
          pos: [x + dirX * (h + 4), Math.max(9, node.height * 0.9), z + dirZ * (h + 4)],
          target: [x, node.height * 0.45, z],
          key: Date.now(),
          cinematic: true,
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
    (path: string, fly = true, delayModalMs = 0) => {
      if (openTimerRef.current !== null) {
        window.clearTimeout(openTimerRef.current);
        openTimerRef.current = null;
      }
      if (fly) {
        const node = layout.byPath.get(path);
        if (node) flyToNode(node);
      }
      if (delayModalMs > 0) {
        openTimerRef.current = window.setTimeout(() => {
          openTimerRef.current = null;
          setOpenFilePath(path);
        }, delayModalMs);
      } else {
        setOpenFilePath(path);
      }
    },
    [layout, flyToNode]
  );

  const onNodeClick = useCallback(
    (node: TownNodeBase) => {
      if (node.kind === "file") {
        setFolderCardPath(null);
        openFile(node.path, true, 1400);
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

  // Ctrl/Cmd+K opens quick search; ESC closes the topmost overlay
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        setSearchQuery("");
        return;
      }
      if (e.key !== "Escape") return;
      if (helpOpen) setHelpOpen(false);
      else if (searchOpen) setSearchOpen(false);
      else if (openFilePath) setOpenFilePath(null);
      else if (extraDir) setExtraDir(null);
      else if (folderCardPath) setFolderCardPath(null);
      else if (panelOpen) setPanelOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpOpen, searchOpen, openFilePath, extraDir, folderCardPath, panelOpen]);

  useEffect(() => {
    if (window.innerWidth >= 640) {
      setHelpOpen(true);
    }
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [searchOpen]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const all = Array.from(layout.byPath.values()).filter(
      (n) => n.kind === "file" || n.kind === "dir"
    );
    if (!q) return all.slice(0, 10);
    return all
      .filter((n) => n.name.toLowerCase().includes(q) || n.path.toLowerCase().includes(q))
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return a.path.length - b.path.length;
      })
      .slice(0, 12);
  }, [layout.byPath, searchQuery]);

  const jumpToSearchResult = (node: TownNodeBase) => {
    setSearchOpen(false);
    setSearchQuery("");
    if (node.kind === "dir") {
      flyToNode(node);
      setFolderCardPath(node.path);
    } else if (node.kind === "file") {
      setFolderCardPath(null);
      openFile(node.path, true, 1400);
    }
  };

  const legend = useMemo(() => {
    const known: { ext: string; count: number; color: string }[] = [];
    let otherCount = 0;
    for (const [ext, count] of Object.entries(meta.stats.byExt)) {
      if (ext !== "other" && ext in EXT_COLORS) {
        known.push({ ext, count, color: colorForExt(ext) });
      } else {
        otherCount += count;
      }
    }
    known.sort((a, b) => b.count - a.count);
    const top = known.slice(0, otherCount > 0 ? 7 : 8);
    if (otherCount > 0) {
      top.push({ ext: "other", count: otherCount, color: OTHER_COLOR });
    }
    return top;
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
        showLabels={showLabels}
      />

      {/* top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-start justify-between gap-2 p-3 sm:gap-3 sm:p-4">
        <div className="flex w-full items-center justify-between gap-2 lg:w-auto">
          <div className="glass-chip pointer-events-auto flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl px-4 py-2.5 text-white">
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
            <span className="truncate text-sm font-semibold">{meta.name}</span>
            <span className="hidden items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/80 sm:flex">
              {meta.stats.files} files · {meta.stats.folders} folders
              {meta.source === "github" ? ` · ${meta.branch ?? ""}` : ""}
            </span>
          </div>
          <button
            onClick={() => setHelpOpen((v) => !v)}
            className={`glass-chip pointer-events-auto grid h-9 w-9 shrink-0 place-items-center rounded-2xl text-xs font-black transition lg:hidden ${
              helpOpen ? "bg-white/25 text-white" : "text-white/85 hover:bg-white/20 hover:text-white"
            }`}
            aria-label="How to use CodeTown"
            title="How to use CodeTown"
          >
            ?
          </button>
        </div>
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setSearchOpen(true);
              setSearchQuery("");
            }}
            className="glass-chip flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-white/20"
            title="Quick search (Ctrl+K)"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <circle cx="11" cy="11" r="7" />
              <path d="m21 21-4.35-4.35" strokeLinecap="round" />
            </svg>
            <span className="hidden sm:inline">Search</span>
            <kbd className="hidden rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white/80 md:inline">
              Ctrl+K
            </kbd>
          </button>
          <button
            onClick={() => setShowLabels((v) => !v)}
            className={`glass-chip rounded-2xl px-3.5 py-2.5 text-xs font-bold transition ${
              showLabels ? "text-white hover:bg-white/20" : "text-white/60 hover:bg-white/15 hover:text-white"
            }`}
          >
            {showLabels ? "Labels: On" : "Labels: Off"}
          </button>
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
          <button
            onClick={() => setHelpOpen((v) => !v)}
            className={`glass-chip hidden h-9 w-9 place-items-center rounded-2xl text-xs font-black transition lg:grid ${
              helpOpen ? "bg-white/25 text-white" : "text-white/85 hover:bg-white/20 hover:text-white"
            }`}
            aria-label="How to use CodeTown"
            title="How to use CodeTown"
          >
            ?
          </button>
        </div>
      </div>

      {/* hint */}
      {!panelOpen && (
        <div className="pointer-events-none absolute bottom-3 right-3 z-10 hidden sm:block">
          <div className="glass-chip rounded-full px-4 py-1.5 text-[11px] font-medium text-white/85">
            Drag to orbit · Right-drag to pan · Scroll to zoom · Click a building
          </div>
        </div>
      )}

      {/* legend */}
      <div className="glass-chip pointer-events-none absolute bottom-3 left-3 z-20 max-w-[190px] rounded-2xl p-2.5 sm:max-w-[240px] sm:p-3">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-white/60">
          House colors
        </p>
        <div className="flex flex-wrap gap-x-3 gap-y-1.5">
          {legend.map((l) => (
            <span key={l.ext} className="flex items-center gap-1.5 text-[11px] font-medium text-white/90">
              <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: l.color }} />
              {l.ext === "other" ? "other" : `.${l.ext}`}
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
                  onClick={() => {
                    setFolderCardPath(null);
                    openFile(c.path, true, 1400);
                  }}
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

      {/* quick help card (open by default, dismissed via cross or ?) */}
      {helpOpen && (
        <div className="pop-in glass-dark pointer-events-auto absolute right-3 top-16 z-30 w-[min(340px,calc(100vw-24px))] rounded-2xl p-4 text-xs text-slate-200 sm:right-4">
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-xs font-black uppercase tracking-wider text-sky-400">
              How to explore
            </p>
            <button
              onClick={() => setHelpOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              aria-label="Close help"
            >
              <CloseIcon />
            </button>
          </div>
          <ul className="space-y-2 leading-relaxed">
            <li>
              <span className="font-bold text-white">Center Cream Tower:</span> Project overview, tech stack, diagrams &amp; AI chat.
            </li>
            <li>
              <span className="font-bold text-white">Colored Towers:</span> Folders — click to fly over and view contents.
            </li>
            <li>
              <span className="font-bold text-white">Houses:</span> Files (colored by extension) — click to read code &amp; AI explanations.
            </li>
            <li>
              <span className="font-bold text-white">Search (Ctrl+K):</span> Browse the full file tree or jump to any building.
            </li>
            <li className="border-t border-white/10 pt-2 text-[11px] text-slate-400">
              Drag to orbit · Right-drag to pan · Scroll to zoom
            </li>
          </ul>
        </div>
      )}

      {/* quick search modal (Ctrl+K) */}
      {searchOpen && (
        <div
          className="fade-in absolute inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-20 backdrop-blur-xs"
          onClick={(e) => e.target === e.currentTarget && setSearchOpen(false)}
        >
          <div className="pop-in glass-dark w-full max-w-lg overflow-hidden rounded-2xl border border-white/15 shadow-2xl">
            <div className="flex items-center gap-2.5 border-b border-white/10 px-4 py-3">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2.2">
                <circle cx="11" cy="11" r="7" />
                <path d="m21 21-4.35-4.35" strokeLinecap="round" />
              </svg>
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && searchResults[0]) {
                    jumpToSearchResult(searchResults[0]);
                  }
                }}
                placeholder="Jump to any file or folder…"
                className="min-w-0 flex-1 bg-transparent text-sm text-white placeholder-slate-400 outline-none"
              />
              <button
                onClick={() => setSearchOpen(false)}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-400 hover:bg-white/10 hover:text-white"
              >
                Esc
              </button>
            </div>
            <div className="nice-scroll max-h-[55vh] overflow-y-auto p-2">
              {!searchQuery.trim() ? (
                <div className="space-y-0.5">
                  <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Project structure
                  </p>
                  {(meta.tree.children ?? []).map((child) => (
                    <SearchTreeBranch
                      key={child.path}
                      node={child}
                      depth={0}
                      layout={layout}
                      onJump={jumpToSearchResult}
                    />
                  ))}
                </div>
              ) : (
                <>
                  {searchResults.map((node) => (
                    <button
                      key={node.id}
                      onClick={() => jumpToSearchResult(node)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left transition hover:bg-white/10"
                    >
                      {node.kind === "dir" ? (
                        <FolderGlyph small />
                      ) : (
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]"
                          style={{ background: colorForExt(node.ext) }}
                        />
                      )}
                      <span className="truncate text-xs font-semibold text-white">{node.name}</span>
                      <span className="ml-auto truncate text-[11px] text-slate-400">{node.path}</span>
                    </button>
                  ))}
                  {searchResults.length === 0 && (
                    <p className="px-3 py-6 text-center text-xs text-slate-400">No matching files or folders.</p>
                  )}
                </>
              )}
            </div>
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
            openFile(p, true, 1400);
          }}
          onClose={() => setExtraDir(null)}
        />
      )}
      {panelOpen && (
        <ProjectPanelLazy
          projectId={meta.id}
          meta={meta}
          onOpenFile={(p) => {
            setPanelOpen(false);
            openFile(p, true, 1400);
          }}
          onOpenFolder={(p) => {
            setPanelOpen(false);
            const node = layout.byPath.get(p);
            if (node) {
              flyToNode(node);
              setFolderCardPath(p);
            }
          }}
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

function SearchTreeBranch({
  node,
  depth,
  layout,
  onJump,
}: {
  node: ProjectMeta["tree"];
  depth: number;
  layout: ReturnType<typeof computeTownLayout>;
  onJump: (target: TownNodeBase) => void;
}) {
  const [open, setOpen] = useState(depth < 1);
  const townNode = layout.byPath.get(node.path);

  if (node.type === "file") {
    return (
      <button
        onClick={() => townNode && onJump(townNode)}
        disabled={!townNode}
        style={{ paddingLeft: `${12 + depth * 16}px` }}
        className="flex w-full items-center gap-2 rounded-xl py-1.5 pr-3 text-left transition hover:bg-white/10 disabled:opacity-40"
      >
        <span
          className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]"
          style={{ background: colorForExt(node.ext) }}
        />
        <span className="truncate text-xs font-medium text-slate-200">{node.name}</span>
      </button>
    );
  }

  return (
    <div>
      <div
        style={{ paddingLeft: `${8 + depth * 16}px` }}
        className="flex items-center gap-1 rounded-xl pr-2 transition hover:bg-white/10"
      >
        <button
          onClick={() => setOpen((o) => !o)}
          className="grid h-7 w-6 shrink-0 place-items-center text-slate-400 hover:text-white"
          aria-label={open ? "Collapse folder" : "Expand folder"}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className={`transition-transform ${open ? "rotate-90" : ""}`}
          >
            <path d="m9 18 6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button
          onClick={() => (townNode ? onJump(townNode) : setOpen((o) => !o))}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
        >
          <FolderGlyph small />
          <span className="truncate text-xs font-semibold text-white">{node.name}</span>
          {townNode && (
            <span className="ml-auto text-[10px] font-medium text-slate-400">Jump</span>
          )}
        </button>
      </div>
      {open &&
        (node.children ?? []).map((child) => (
          <SearchTreeBranch
            key={child.path}
            node={child}
            depth={depth + 1}
            layout={layout}
            onJump={onJump}
          />
        ))}
    </div>
  );
}
