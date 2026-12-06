"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectMeta, TreeNode } from "@/lib/types";
import { colorForExt, formatBytes } from "@/lib/filemeta";

type Tab = "overview" | "tech" | "diagrams" | "files";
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

async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Request failed");
  return data as T;
}

export default function ProjectPanel({
  projectId,
  meta,
  onOpenFile,
  onClose,
}: {
  projectId: string;
  meta: ProjectMeta;
  onOpenFile: (path: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");

  return (
    <div className="slide-in glass-dark absolute inset-y-0 right-0 z-40 flex w-[min(500px,100vw)] flex-col">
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

      <div className="grid grid-cols-4 gap-1 border-b border-white/10 p-2">
        {(
          [
            ["overview", "Overview"],
            ["tech", "Tech stack"],
            ["diagrams", "Diagrams"],
            ["files", "Files"],
          ] as [Tab, string][]
        ).map(([t, label]) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-xl px-2 py-2 text-xs font-bold transition ${
              tab === t ? "bg-white/15 text-white" : "text-slate-400 hover:text-white"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="nice-scroll min-h-0 flex-1 overflow-y-auto">
        {tab === "overview" && <OverviewTab projectId={projectId} meta={meta} />}
        {tab === "tech" && <TechTab projectId={projectId} meta={meta} />}
        {tab === "diagrams" && <DiagramsTab projectId={projectId} />}
        {tab === "files" && <FilesTab meta={meta} onOpenFile={onOpenFile} />}
      </div>
    </div>
  );
}

/* ------------------------------ overview -------------------------------- */

function OverviewTab({ projectId }: { projectId: string; meta: ProjectMeta }) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  const load = useCallback(() => {
    setState("loading");
    api<{ data: OverviewData }>("/api/ai/project", { projectId, section: "overview" })
      .then((d) => {
        setData(d.data);
        setState("idle");
      })
      .catch(() => setState("error"));
  }, [projectId]);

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
    </div>
  );
}

/* ------------------------------ tech ------------------------------------ */

function TechTab({ projectId }: { projectId: string; meta: ProjectMeta }) {
  const [data, setData] = useState<TechData | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");

  const load = useCallback(() => {
    setState("loading");
    api<{ data: TechData }>("/api/ai/project", { projectId, section: "tech" })
      .then((d) => {
        setData(d.data);
        setState("idle");
      })
      .catch(() => setState("error"));
  }, [projectId]);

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

function DiagramsTab({ projectId }: { projectId: string }) {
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
        <DiagramView projectId={projectId} section={section} />
      </div>
    </div>
  );
}

let mermaidReady = false;

function DiagramView({ projectId, section }: { projectId: string; section: DiagramSection }) {
  const [data, setData] = useState<DiagramData | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error" | "parse-error">("idle");
  const boxRef = useRef<HTMLDivElement>(null);
  const reloadKey = useRef(0);

  const load = useCallback(
    (refresh = false) => {
      setState("loading");
      api<{ data: DiagramData }>("/api/ai/project", { projectId, section, refresh })
        .then((d) => {
          setData(d.data);
          setState("idle");
        })
        .catch(() => setState("error"));
    },
    [projectId, section]
  );

  useEffect(() => {
    reloadKey.current++;
    setData(null);
    load();
  }, [load]);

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
              primaryColor: "#1e3a5f",
              primaryTextColor: "#f1f5f9",
              primaryBorderColor: "#60a5fa",
              lineColor: "#93c5fd",
              secondaryColor: "#3b2f63",
              secondaryTextColor: "#e9d5ff",
              secondaryBorderColor: "#a78bfa",
              tertiaryColor: "#0f1b2d",
              tertiaryTextColor: "#cbd5e1",
              tertiaryBorderColor: "#475569",
              fontFamily: "ui-sans-serif, system-ui, sans-serif",
              fontSize: "16px",
            },
            flowchart: { curve: "basis", htmlLabels: true, padding: 14, useMaxWidth: false },
          });
          mermaidReady = true;
        }
        const { svg } = await mermaid.render(`mmd-${section}-${reloadKey.current}`, data.mermaid);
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
              <p className="mb-1 text-[11px] font-black uppercase tracking-wider text-sky-400">Reading the diagram</p>
              <p className="text-[13px] leading-relaxed text-slate-200">{data.explanation}</p>
            </div>
          )}
          <button
            onClick={() => load(true)}
            className="mt-3 w-full rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20"
          >
            Regenerate diagram
          </button>
        </>
      )}
    </div>
  );
}

/* ------------------------------ files ----------------------------------- */

function FilesTab({ meta, onOpenFile }: { meta: ProjectMeta; onOpenFile: (path: string) => void }) {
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
      <FileRows node={meta.tree} depth={0} query={query.trim().toLowerCase()} onOpenFile={onOpenFile} forceOpen={query.trim().length > 0} />
    </div>
  );
}

function FileRows({
  node,
  depth,
  query,
  onOpenFile,
  forceOpen,
}: {
  node: TreeNode;
  depth: number;
  query: string;
  onOpenFile: (path: string) => void;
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
            <button
              onClick={() => setOpen(!open)}
              className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-[13px] font-medium text-white/85 transition hover:bg-white/[0.07]"
              style={{ paddingLeft: 8 + depth * 14 }}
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
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#7cc0ff" strokeWidth="2" className="shrink-0">
                <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" strokeLinejoin="round" />
              </svg>
              <span className="truncate">{c.name}</span>
            </button>
            {expanded && (
              <FileRows node={c} depth={depth + 1} query={query} onOpenFile={onOpenFile} forceOpen={forceOpen} />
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
