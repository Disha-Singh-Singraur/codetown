"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectMeta, TreeNode } from "@/lib/types";
import { colorForExt, formatBytes } from "@/lib/filemeta";
import Markdown from "./Markdown";

type Tab = "overview" | "tech" | "diagrams" | "files" | "chat";
type DiagramSection = "dfd" | "usecase" | "component";

interface OverviewData {
  whatItIs: string;
  purpose: string;
  howToRun: string[];
  howToUse: string[];
  structureInsight: string;
  highlights: string[];
}

interface TechData {
  items: { name: string; category: string; role: string; whyHere: string; detail: string }[];
}

interface DiagramData {
  mermaid: string;
  explanation: string;
}

const clientSectionCache = new Map<string, unknown>();

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

async function api<T>(url: string, body?: unknown): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.ok) return data as T;
    if (attempt === 0 && res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    throw new Error(data.error ?? "Request failed");
  }
  throw new Error("Request failed");
}

export default function ProjectPanel({
  projectId,
  meta,
  onOpenFile,
  onOpenFolder,
  onClose,
}: {
  projectId: string;
  meta: ProjectMeta;
  onOpenFile: (path: string) => void;
  onOpenFolder?: (path: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [mountedTabs, setMountedTabs] = useState<Record<Tab, boolean>>({
    overview: true,
    tech: false,
    diagrams: false,
    files: false,
    chat: false,
  });

  const selectTab = (t: Tab) => {
    setTab(t);
    setMountedTabs((prev) => (prev[t] ? prev : { ...prev, [t]: true }));
  };

  return (
    <div className="slide-in glass-dark absolute inset-y-0 right-0 z-40 flex w-[min(800px,92vw)] flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" strokeLinejoin="round" />
              <path d="M6 12h12M10 6h.01M14 6h.01M10 9h.01M14 9h.01M10 15h.01M14 15h.01" strokeLinecap="round" />
            </svg>
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-black text-white">{meta.name}</p>
            <p className="truncate text-[11px] text-white/50">
              {meta.source === "github" && meta.githubUrl ? (
                <a href={meta.githubUrl} target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
                  {meta.githubUrl.replace("https://", "")}
                </a>
              ) : (
                "local folder"
              )}{" "}
              · {meta.stats.files} files · {meta.stats.folders} folders
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
          aria-label="Close panel"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="nice-scroll flex gap-1 overflow-x-auto border-b border-white/10 p-2 sm:grid sm:grid-cols-5">
        {(
          [
            ["overview", "Overview"],
            ["tech", "Tech stack"],
            ["diagrams", "Diagrams"],
            ["files", "Files"],
            ["chat", "Ask AI"],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            onClick={() => selectTab(t)}
            className={`shrink-0 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold transition sm:px-2 ${
              tab === t ? "bg-white/15 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="nice-scroll min-h-0 flex-1 overflow-y-auto">
        <div className={tab === "overview" ? "" : "hidden"}>
          <OverviewTab projectId={projectId} meta={meta} />
        </div>
        {mountedTabs.tech && (
          <div className={tab === "tech" ? "" : "hidden"}>
            <TechTab projectId={projectId} meta={meta} />
          </div>
        )}
        {mountedTabs.diagrams && (
          <div className={tab === "diagrams" ? "" : "hidden"}>
            <DiagramsTab projectId={projectId} projectName={meta.name} />
          </div>
        )}
        {mountedTabs.files && (
          <div className={tab === "files" ? "" : "hidden"}>
            <FilesTab meta={meta} onOpenFile={onOpenFile} onOpenFolder={onOpenFolder} />
          </div>
        )}
        {mountedTabs.chat && (
          <div className={tab === "chat" ? "h-full" : "hidden"}>
            <ProjectChatTab projectId={projectId} meta={meta} />
          </div>
        )}
      </div>
    </div>
  );
}

/* ------------------------------ overview -------------------------------- */

function OverviewTab({ projectId, meta }: { projectId: string; meta: ProjectMeta }) {
  const key = `${projectId}:overview`;
  const [data, setData] = useState<OverviewData | null>(
    () => (clientSectionCache.get(key) as OverviewData | undefined) ?? null
  );
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  const load = useCallback(() => {
    setState("loading");
    api<{ data: OverviewData }>("/api/ai/project", { projectId, section: "overview" })
      .then((d) => {
        clientSectionCache.set(key, d.data);
        setData(d.data);
        setState("idle");
      })
      .catch(() => setState("error"));
  }, [projectId, key]);

  useEffect(() => {
    if (!data) load();
  }, [data, load]);

  if (state === "error")
    return (
      <PanelError
        retry={load}
        label="The overview didn't load."
      />
    );

  if (!data)
    return (
      <PanelLoading label="Reading your whole town… this takes a moment." />
    );

  return (
    <div className="space-y-5 p-5">
      <Card label="What this project is">
        <p>{data.whatItIs}</p>
      </Card>
      <Card label="Who it is for">
        <p>{data.purpose}</p>
      </Card>
      {data.howToRun?.length > 0 && (
        <Card label="How to run it">
          <ol className="space-y-2">
            {data.howToRun.map((s, i) => (
              <li key={i} className="flex gap-2.5 text-sm text-slate-200">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-sky-500/20 text-[10px] font-black text-sky-300">
                  {i + 1}
                </span>
                <span className="font-mono text-[12.5px] leading-relaxed">{s}</span>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {data.howToUse?.length > 0 && (
        <Card label="How to use it">
          <ul className="space-y-1.5">
            {data.howToUse.map((s, i) => (
              <li key={i} className="flex gap-2 text-[13px] leading-relaxed text-slate-200">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                {s}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card label="How the code is organized">
        <p>{data.structureInsight}</p>
      </Card>
      {data.highlights?.length > 0 && (
        <div>
          <p className="mb-2 text-[11px] font-black uppercase tracking-wider text-sky-400">Highlights</p>
          <div className="flex flex-wrap gap-1.5">
            {data.highlights.map((h, i) => (
              <span key={i} className="rounded-full border border-white/10 bg-white/[0.05] px-3 py-1.5 text-[11px] font-medium text-slate-300">
                {h}
              </span>
            ))}
          </div>
        </div>
      )}
      <button
        onClick={() => {
          const md = [
            `# ${meta.name}`,
            "",
            "## What this project is",
            data.whatItIs,
            "",
            "## Who it is for",
            data.purpose,
            ...(data.howToRun?.length
              ? ["", "## How to run it", ...data.howToRun.map((s, i) => `${i + 1}. \`${s}\``)]
              : []),
            ...(data.howToUse?.length
              ? ["", "## How to use it", ...data.howToUse.map((s) => `- ${s}`)]
              : []),
            "",
            "## How the code is organized",
            data.structureInsight,
            ...(data.highlights?.length
              ? ["", "## Highlights", ...data.highlights.map((h) => `- ${h}`)]
              : []),
            "",
          ].join("\n");
          downloadText(`${meta.name}-overview.md`, md, "text/markdown;charset=utf-8");
        }}
        className="w-full rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20"
      >
        Export overview (.md)
      </button>
    </div>
  );
}

/* ------------------------------ tech ------------------------------------ */

function TechTab({ projectId }: { projectId: string; meta: ProjectMeta }) {
  const key = `${projectId}:tech`;
  const [data, setData] = useState<TechData | null>(
    () => (clientSectionCache.get(key) as TechData | undefined) ?? null
  );
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  const load = useCallback(() => {
    setState("loading");
    api<{ data: TechData }>("/api/ai/project", { projectId, section: "tech" })
      .then((d) => {
        clientSectionCache.set(key, d.data);
        setData(d.data);
        setState("idle");
      })
      .catch(() => setState("error"));
  }, [projectId, key]);

  useEffect(() => {
    if (!data) load();
  }, [data, load]);

  if (state === "error") return <PanelError retry={load} label="The tech stack didn't load." />;
  if (!data) return <PanelLoading label="Identifying every technology…" />;

  return (
    <div className="space-y-3 p-5">
      <p className="px-1 text-[11px] text-slate-500">
        Detected from your files, then explained by AI for this exact project.
      </p>
      {data.items?.map((t, i) => (
        <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-bold text-white">{t.name}</p>
            <span className="shrink-0 rounded-full bg-indigo-500/15 px-2.5 py-1 text-[10px] font-bold text-indigo-300">
              {t.category}
            </span>
          </div>
          {t.role && <p className="mt-1 text-xs text-slate-400">{t.role}</p>}
          {t.whyHere && <p className="mt-2 text-[13px] leading-relaxed text-slate-200">{t.whyHere}</p>}
          {t.detail && <p className="mt-2 border-t border-white/5 pt-2 text-[11.5px] leading-relaxed text-slate-400">{t.detail}</p>}
        </div>
      ))}
      {(!data.items || data.items.length === 0) && (
        <p className="p-4 text-center text-xs text-slate-500">No technologies detected.</p>
      )}
    </div>
  );
}

/* ------------------------------ diagrams -------------------------------- */

function DiagramsTab({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [section, setSection] = useState<DiagramSection>("dfd");
  const sections: [DiagramSection, string, string][] = [
    ["dfd", "Data flow", "How data moves through the system"],
    ["usecase", "Use cases", "Who does what with the system"],
    ["component", "Components", "How the code is organized into modules"],
  ];
  return (
    <div className="p-4">
      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-white/[0.04] p-1">
        {sections.map(([s, label]) => (
          <button
            key={s}
            onClick={() => setSection(s)}
            className={`rounded-xl px-2 py-2 text-[11px] font-bold transition ${
              section === s ? "bg-white/15 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      <p className="mt-2 px-1 text-[11px] text-slate-500">
        {sections.find((s) => s[0] === section)?.[2]} — generated by AI from your real files.
      </p>
      <div className="mt-3">
        <DiagramView projectId={projectId} projectName={projectName} section={section} />
      </div>
    </div>
  );
}

let mermaidReady = false;

function DiagramView({
  projectId,
  projectName,
  section,
}: {
  projectId: string;
  projectName: string;
  section: DiagramSection;
}) {
  const key = `${projectId}:${section}`;
  const [data, setData] = useState<DiagramData | null>(
    () => (clientSectionCache.get(key) as DiagramData | undefined) ?? null
  );
  const [state, setState] = useState<"idle" | "loading" | "error" | "parse-error">("idle");
  const boxRef = useRef<HTMLDivElement>(null);
  const reloadKey = useRef(0);

  const load = useCallback(
    (refresh = false) => {
      if (!refresh) {
        const hit = clientSectionCache.get(key) as DiagramData | undefined;
        if (hit) {
          setData(hit);
          setState("idle");
          return;
        }
      }
      setState("loading");
      api<{ data: DiagramData }>("/api/ai/project", { projectId, section, refresh })
        .then((d) => {
          clientSectionCache.set(key, d.data);
          setData(d.data);
          setState("idle");
        })
        .catch(() => setState("error"));
    },
    [projectId, section, key]
  );

  useEffect(() => {
    reloadKey.current++;
    const hit = clientSectionCache.get(key) as DiagramData | undefined;
    if (hit) {
      setData(hit);
      setState("idle");
    } else {
      setData(null);
      load();
    }
  }, [load, key]);

  useEffect(() => {
    if (!data || state !== "idle" || !boxRef.current) return;
    let alive = true;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        if (!mermaidReady) {
          mermaid.initialize({
            startOnLoad: false,
            theme: "base",
            securityLevel: "loose",
            themeVariables: {
              background: "transparent",
              primaryColor: "#e0f2fe",
              primaryTextColor: "#0f172a",
              primaryBorderColor: "#0284c7",
              lineColor: "#475569",
              secondaryColor: "#eef2ff",
              secondaryTextColor: "#1e1b4b",
              secondaryBorderColor: "#6366f1",
              tertiaryColor: "#f1f5f9",
              tertiaryTextColor: "#334155",
              tertiaryBorderColor: "#cbd5e1",
              edgeLabelBackground: "#f8fafc",
              clusterBkg: "#f1f5f9",
              clusterBorder: "#94a3b8",
              fontFamily: "ui-sans-serif, system-ui, sans-serif",
              fontSize: "14px",
            },
            themeCSS: `
              .node rect, .node circle, .node polygon { stroke-width: 1.5px; }
              .node rect { rx: 10px; ry: 10px; }
              .cluster rect { rx: 14px; ry: 14px; stroke-dasharray: 4 3; }
              .edgeLabel rect { rx: 6px; ry: 6px; opacity: 0.95; }
              .edgeLabel span, .edgeLabel p { color: #334155 !important; font-size: 12px !important; font-weight: 500; }
            `,
            flowchart: { curve: "basis", htmlLabels: true, padding: 16, useMaxWidth: false },
          });
          mermaidReady = true;
        }
        const cleanMermaid = data.mermaid
          .replace(/\|\s*"([^"]*)"\s*\|/g, "|$1|")
          .replace(/\|\s+([^|\n]+?)\s+\|/g, "|$1|");
        reloadKey.current++;
        const { svg } = await mermaid.render(`mmd-${section}-${reloadKey.current}`, cleanMermaid);
        if (alive && boxRef.current) {
          boxRef.current.innerHTML = svg;
          const svgEl = boxRef.current.querySelector("svg");
          if (svgEl) {
            svgEl.style.removeProperty("max-height");
            svgEl.removeAttribute("height");
            svgEl.style.maxWidth = "100%";
          }
        }
      } catch {
        if (alive) setState("parse-error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [data, state, section]);

  const current = state;

  return (
    <div>
      {current === "loading" || (!data && current !== "error") ? (
        <PanelLoading label="Drawing your diagram…" big />
      ) : current === "error" ? (
        <PanelError retry={() => load()} label="The diagram didn't load." />
      ) : current === "parse-error" ? (
        <PanelError retry={() => load(true)} label="The AI drew an invalid diagram — regenerating it." refreshLabel="Regenerate" />
      ) : (
        <>
          <div ref={boxRef} className="mermaid-box nice-scroll" />
          {data?.explanation && (
            <div className="mt-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <p className="mb-1 text-[11px] font-black uppercase tracking-wider text-sky-400">Diagram explanation</p>
              <p className="text-[13px] leading-relaxed text-slate-200">{data.explanation}</p>
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                const svgEl = boxRef.current?.querySelector("svg");
                if (!svgEl) return;
                const serializer = new XMLSerializer();
                const svgStr = serializer.serializeToString(svgEl);
                downloadText(`${projectName}-${section}.svg`, svgStr, "image/svg+xml;charset=utf-8");
              }}
              className="flex-1 rounded-xl bg-sky-500/20 px-4 py-2 text-xs font-bold text-sky-200 ring-1 ring-sky-400/30 transition hover:bg-sky-500/30"
            >
              Download SVG
            </button>
            <button
              onClick={() => load(true)}
              className="flex-1 rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20"
            >
              Regenerate diagram
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------ files ----------------------------------- */

function FilesTab({
  meta,
  onOpenFile,
  onOpenFolder,
}: {
  meta: ProjectMeta;
  onOpenFile: (path: string) => void;
  onOpenFolder?: (path: string) => void;
}) {
  const [query, setQuery] = useState("");
  return (
    <div className="p-4">
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-500">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter files…"
          className="w-full bg-transparent py-2.5 text-sm text-white placeholder-slate-500 outline-none"
        />
      </div>
      <FileRows
        node={meta.tree}
        depth={0}
        query={query.trim().toLowerCase()}
        onOpenFile={onOpenFile}
        onOpenFolder={onOpenFolder}
        forceOpen={query.trim().length > 0}
      />
    </div>
  );
}

function FileRows({
  node,
  depth,
  query,
  onOpenFile,
  onOpenFolder,
  forceOpen,
}: {
  node: TreeNode;
  depth: number;
  query: string;
  onOpenFile: (path: string) => void;
  onOpenFolder?: (path: string) => void;
  forceOpen: boolean;
}) {
  const [open, setOpen] = useState(depth < 1);
  const children = useMemo(() => {
    if (!query) return node.children ?? [];
    const keep: TreeNode[] = [];
    for (const c of node.children ?? []) {
      if (c.type === "file") {
        if (c.path.toLowerCase().includes(query)) keep.push(c);
      } else {
        const has = subtreeHasMatch(c, query);
        if (has) keep.push(c);
      }
    }
    return keep;
  }, [node, query]);

  const expanded = forceOpen || open;

  return (
    <div>
      {children.map((c) =>
        c.type === "dir" ? (
          <div key={c.path}>
            <div
              className="group flex w-full items-center gap-1 rounded-lg pr-2 text-left text-[13px] font-medium text-white/85 transition hover:bg-white/[0.07]"
              style={{ paddingLeft: 8 + depth * 14 }}
            >
              <button
                onClick={() => setOpen(!open)}
                className="grid h-7 w-5 shrink-0 place-items-center text-slate-400 hover:text-white"
                aria-label="Toggle folder"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#7cc0ff"
                  strokeWidth="2.5"
                  className={`shrink-0 transition-transform ${expanded ? "rotate-90" : ""}`}
                >
                  <path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button
                onClick={() => (onOpenFolder ? onOpenFolder(c.path) : setOpen(!open))}
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#7cc0ff" strokeWidth="2" className="shrink-0">
                  <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" strokeLinejoin="round" />
                </svg>
                <span className="truncate">{c.name}</span>
                {onOpenFolder && (
                  <span className="ml-auto text-[10px] font-medium text-slate-400 opacity-0 transition group-hover:opacity-100">
                    Jump
                  </span>
                )}
              </button>
            </div>
            {expanded && (
              <FileRows
                node={c}
                depth={depth + 1}
                query={query}
                onOpenFile={onOpenFile}
                onOpenFolder={onOpenFolder}
                forceOpen={forceOpen}
              />
            )}
          </div>
        ) : (
          <button
            key={c.path}
            onClick={() => onOpenFile(c.path)}
            className="group flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[13px] transition hover:bg-white/[0.07]"
            style={{ paddingLeft: 8 + depth * 14 + 12 }}
            title={c.path}
          >
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
              style={{ background: colorForExt(c.ext) }}
            />
            <span className="truncate text-white/80 group-hover:text-white">{c.name}</span>
            <span className="ml-auto shrink-0 pl-2 font-mono text-[9.5px] text-white/30">
              {formatBytes(c.size)}
            </span>
          </button>
        )
      )}
      {children.length === 0 && depth === 0 && (
        <p className="px-2 py-6 text-center text-xs text-slate-500">No files match &quot;{query}&quot;.</p>
      )}
    </div>
  );
}

function subtreeHasMatch(node: TreeNode, query: string): boolean {
  for (const c of node.children ?? []) {
    if (c.type === "file" && c.path.toLowerCase().includes(query)) return true;
    if (c.type === "dir" && subtreeHasMatch(c, query)) return true;
  }
  return node.path.toLowerCase().includes(query);
}

/* ------------------------------ shared ---------------------------------- */

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <p className="mb-1.5 text-[11px] font-black uppercase tracking-wider text-sky-400">{label}</p>
      <div className="text-[13px] leading-relaxed text-slate-200">{children}</div>
    </div>
  );
}

function PanelLoading({ label, big }: { label: string; big?: boolean }) {
  return (
    <div className={`flex items-center justify-center gap-3 ${big ? "p-10" : "p-8"}`}>
      <span className="thinking-dot" />
      <span className="thinking-dot" style={{ animationDelay: "0.15s" }} />
      <span className="thinking-dot" style={{ animationDelay: "0.3s" }} />
      <span className="text-xs font-medium text-slate-400">{label}</span>
    </div>
  );
}

function PanelError({ retry, label, refreshLabel }: { retry: () => void; label: string; refreshLabel?: string }) {
  return (
    <div className="grid place-items-center p-8 text-center">
      <p className="text-sm text-rose-300">{label}</p>
      <button
        onClick={retry}
        className="mt-3 rounded-xl bg-white/10 px-5 py-2 text-xs font-bold text-white transition hover:bg-white/20"
      >
        {refreshLabel ?? "Try again"}
      </button>
    </div>
  );
}

/* ------------------------------ project chat ---------------------------- */

interface ProjectChatMsg {
  role: "user" | "assistant";
  content: string;
}

function ProjectChatTab({ projectId, meta }: { projectId: string; meta: ProjectMeta }) {
  const cacheKey = `${projectId}:chat`;
  const [messages, setMessages] = useState<ProjectChatMsg[]>(
    () => (clientSectionCache.get(cacheKey) as ProjectChatMsg[] | undefined) ?? []
  );
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || sending) return;
    const next: ProjectChatMsg[] = [...messages, { role: "user", content: q }];
    setMessages(next);
    clientSectionCache.set(cacheKey, next);
    setInput("");
    setSending(true);
    try {
      const d = await api<{ answer: string }>("/api/ai/chat", {
        projectId,
        question: q,
        history: messages.slice(-8),
      });
      const updated: ProjectChatMsg[] = [...next, { role: "assistant", content: d.answer }];
      setMessages(updated);
      clientSectionCache.set(cacheKey, updated);
    } catch (e) {
      const updated: ProjectChatMsg[] = [
        ...next,
        {
          role: "assistant",
          content: `Sorry — ${e instanceof Error ? e.message : "the AI is unreachable"}. Try again.`,
        },
      ];
      setMessages(updated);
      clientSectionCache.set(cacheKey, updated);
    } finally {
      setSending(false);
    }
  };

  const starters = [
    `What does ${meta.name} do?`,
    "Walk me through the folder structure",
    "Where is the main entry point?",
    "What are the key dependencies?",
  ];

  return (
    <div className="flex h-full flex-col">
      <div className="nice-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-5">
        {messages.length === 0 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
              <p className="text-xs font-bold text-white">Ask about the whole project</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Ask architecture, folder-structure, or code questions across {meta.name}.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {starters.map((s) => (
                <button
                  key={s}
                  onClick={() => send(s)}
                  className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-left text-xs font-medium text-slate-200 transition hover:bg-white/10"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div
            key={i}
            className={`rounded-2xl p-3.5 text-sm leading-relaxed ${
              m.role === "user"
                ? "ml-8 bg-sky-500/20 text-white"
                : "mr-4 border border-white/10 bg-white/[0.04] text-slate-200"
            }`}
          >
            {m.role === "assistant" ? <Markdown>{m.content}</Markdown> : m.content}
          </div>
        ))}
        {sending && <PanelLoading label="Thinking…" />}
        <div ref={endRef} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2 border-t border-white/10 p-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask anything about ${meta.name}…`}
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400/50"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-4 py-2.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </div>
  );
}
