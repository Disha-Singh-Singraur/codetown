"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { TreeNode } from "@/lib/types";
import { colorForExt, formatBytes } from "@/lib/filemeta";
import CodeViewer from "./CodeViewer";
import Markdown from "./Markdown";

type Tab = "high" | "lines" | "chat";

interface HighData {
  language: string;
  summary: string;
  role: string;
  location: string;
  imports: { from: string; what: string; why: string }[];
  exports: { name: string; kind: string; description: string }[];
  ifMissing: string;
}

interface LinesData {
  groups: {
    from: number;
    to: number;
    title: string;
    summary: string;
    lines: { line: number; explain: string }[];
  }[];
}

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

interface Props {
  projectId: string;
  path: string;
  projectName: string;
  tree: TreeNode;
  onClose: () => void;
  onOpenFile: (path: string, fly?: boolean) => void;
}

async function api<T>(url: string, body?: unknown): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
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

export default function FileModal({ projectId, path, tree, onClose }: Props) {
  void tree;
  const [content, setContent] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ size: number; ext?: string; truncated?: boolean } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("high");
  const [selection, setSelection] = useState<[number, number] | null>(null);

  const [highData, setHighData] = useState<HighData | null>(null);
  const [highState, setHighState] = useState<"idle" | "loading" | "error">("idle");
  const [linesData, setLinesData] = useState<LinesData | null>(null);
  const [linesState, setLinesState] = useState<"idle" | "loading" | "error">("idle");

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const fileName = path.split("/").pop() ?? path;
  const ext = meta?.ext ?? (fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : undefined);
  const codeLines = content ? content.split("\n").length : 0;

  useEffect(() => {
    let alive = true;
    api<{ content: string | null; size: number; ext?: string; truncated?: boolean }>(
      `/api/projects/${projectId}/file?path=${encodeURIComponent(path)}`
    )
      .then((d) => {
        if (!alive) return;
        setContent(d.content);
        setMeta({ size: d.size, ext: d.ext, truncated: d.truncated });
      })
      .catch((e) => alive && setLoadError(e.message));
    return () => {
      alive = false;
    };
  }, [projectId, path]);

  const loadExplain = useCallback(
    async (mode: "high" | "lines") => {
      if (mode === "high" && (highData || highState === "loading")) return;
      if (mode === "lines" && (linesData || linesState === "loading")) return;
      const setState = mode === "high" ? setHighState : setLinesState;
      setState("loading");
      try {
        const d = await api<{ data: unknown }>(`/api/ai/explain`, {
          projectId,
          path,
          mode,
        });
        if (mode === "high") {
          setHighData(d.data as HighData);
          setHighState("idle");
        } else {
          setLinesData(d.data as LinesData);
          setLinesState("idle");
        }
      } catch {
        setState("error");
      }
    },
    [projectId, path, highData, linesData, highState, linesState]
  );

  useEffect(() => {
    if (content !== null && tab === "high") loadExplain("high");
    if (content !== null && tab === "lines") loadExplain("lines");
  }, [tab, content, loadExplain]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const send = async (question: string, withSelection: boolean) => {
    if (!question.trim() || sending) return;
    const range = withSelection && selection ? selection : undefined;
    setMessages((m) => [...m, { role: "user", content: question }]);
    setInput("");
    setSending(true);
    try {
      const d = await api<{ answer: string }>("/api/ai/chat", {
        projectId,
        path,
        question,
        history: messages.slice(-8),
        lineRange: range,
      });
      setMessages((m) => [...m, { role: "assistant", content: d.answer }]);
    } catch (e) {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: `Sorry — ${e instanceof Error ? e.message : "the AI is unreachable"}. Try again.` },
      ]);
    } finally {
      setSending(false);
    }
  };

  const hasContent = content !== null && content.length > 0;

  return (
    <div
      className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 px-3 py-5 backdrop-blur-sm sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="pop-in glass-dark flex h-[calc(100dvh-2.75rem)] w-full max-w-[1500px] flex-col overflow-hidden rounded-3xl sm:h-[96vh]">
        {/* header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-[10px] font-black text-white"
              style={{ background: colorForExt(ext) }}
            >
              {(ext ?? "?").slice(0, 4).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-white">{fileName}</p>
              <p className="truncate text-[11px] text-white/50">
                {path}
                {meta ? ` · ${formatBytes(meta.size)}` : ""}
                {codeLines ? ` · ${codeLines} lines` : ""}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {/* body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 lg:grid-cols-[1.05fr_1fr] lg:overflow-hidden">
          {/* code side */}
          <div className="min-h-[320px] min-w-0 lg:min-h-0">
            {loadError ? (
              <Center>
                <p className="text-sm text-rose-300">{loadError}</p>
              </Center>
            ) : content === null ? (
              meta ? (
                <Center>
                  <div className="max-w-sm text-center">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="1.5" className="mx-auto mb-3">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" strokeLinejoin="round" />
                      <path d="M14 2v6h6" strokeLinejoin="round" />
                    </svg>
                    <p className="text-sm font-semibold text-slate-300">No preview available</p>
                    <p className="mt-1 text-xs text-slate-500">
                      This file is too large or not plain text, so it has no code preview. The AI
                      explanation modes are disabled for it too.
                    </p>
                  </div>
                </Center>
              ) : (
                <Center>
                  <Thinking label="Opening the file…" />
                </Center>
              )
            ) : (
              <CodeViewer code={content} ext={ext} selection={selection} onSelect={setSelection} />
            )}
          </div>

          {/* explanation side */}
          <div className="flex min-h-[380px] min-w-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] lg:min-h-0">
            <div className="grid grid-cols-3 gap-1 border-b border-white/10 p-2">
              <TabBtn active={tab === "high"} onClick={() => setTab("high")}>
                High-level
              </TabBtn>
              <TabBtn active={tab === "lines"} onClick={() => setTab("lines")}>
                Line by line
              </TabBtn>
              <TabBtn active={tab === "chat"} onClick={() => setTab("chat")}>
                AI assistant
              </TabBtn>
            </div>

            <div className="nice-scroll min-h-0 flex-1 overflow-y-auto">
              {tab === "high" &&
                (highState === "loading" || (!highData && hasContent) ? (
                  <div className="p-5">
                    <Thinking label="Reading the file and its surroundings…" />
                  </div>
                ) : highState === "error" ? (
                  <ErrorBox retry={() => loadExplain("high")} />
                ) : highData ? (
                  <div className="space-y-5 p-5">
                    <div>
                      <SectionLabel>What this file is</SectionLabel>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{highData.role}</p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <span className="rounded-full bg-sky-500/15 px-2.5 py-1 text-[10px] font-bold text-sky-300">
                          {highData.language}
                        </span>
                        <span className="max-w-full rounded-full bg-white/5 px-2.5 py-1 text-[10px] font-medium text-slate-400">
                          {fileName}
                        </span>
                      </div>
                    </div>
                    <div>
                      <SectionLabel>Where it lives in the project</SectionLabel>
                      <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{highData.location}</p>
                    </div>
                    <div>
                      <SectionLabel>Imports — data coming in</SectionLabel>
                      {highData.imports?.length ? (
                        <ul className="mt-2 space-y-2">
                          {highData.imports.map((imp, i) => (
                            <li key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                              <p className="font-mono text-[12px] font-semibold text-sky-300">{imp.from}</p>
                              {imp.what && <p className="mt-0.5 font-mono text-[11px] text-slate-400">{imp.what}</p>}
                              {imp.why && <p className="mt-1 text-xs leading-relaxed text-slate-300">{imp.why}</p>}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1.5 text-xs text-slate-500">This file imports nothing.</p>
                      )}
                    </div>
                    <div>
                      <SectionLabel>Exports — data going out</SectionLabel>
                      {highData.exports?.length ? (
                        <ul className="mt-2 space-y-2">
                          {highData.exports.map((exp, i) => (
                            <li key={i} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                              <p className="text-sm font-bold text-emerald-300">
                                {exp.name}
                                {exp.kind && (
                                  <span className="ml-2 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300/90">
                                    {exp.kind}
                                  </span>
                                )}
                              </p>
                              {exp.description && (
                                <p className="mt-1 text-xs leading-relaxed text-slate-300">{exp.description}</p>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-1.5 text-xs text-slate-500">This file exports nothing.</p>
                      )}
                    </div>
                    <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4">
                      <SectionLabel amber>If this file were missing…</SectionLabel>
                      <p className="mt-1.5 text-sm leading-relaxed text-amber-100/90">{highData.ifMissing}</p>
                    </div>
                  </div>
                ) : null)}

              {tab === "lines" &&
                (linesState === "loading" || (!linesData && hasContent) ? (
                  <div className="p-5">
                    <Thinking label="Walking through every line…" />
                  </div>
                ) : linesState === "error" ? (
                  <ErrorBox retry={() => loadExplain("lines")} />
                ) : linesData ? (
                  <div className="p-4">
                    <p className="mb-3 px-1 text-[11px] text-slate-500">
                      {codeLines > 400
                        ? `Long file — first 400 lines explained.`
                        : `${linesData.groups?.length ?? 0} modules of code.`}
                    </p>
                    <div className="space-y-2">
                      {(linesData.groups ?? []).map((g, gi) => (
                        <LineGroup key={gi} group={g} defaultOpen={gi === 0} code={content ?? ""} />
                      ))}
                    </div>
                  </div>
                ) : null)}

              {tab === "chat" && (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="nice-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                    {messages.length === 0 && (
                      <div className="space-y-3 pt-4">
                        <p className="text-center text-xs text-slate-500">
                          Ask anything about this file — or select lines in the code and ask about them.
                        </p>
                        <div className="flex flex-wrap justify-center gap-2">
                          <Chip onClick={() => send("Where does this file get its data from?", false)}>
                            Where does it get its data from?
                          </Chip>
                          <Chip onClick={() => send("What does this file export and who is likely using it?", false)}>
                            What does it export &amp; who uses it?
                          </Chip>
                          <Chip onClick={() => send("Walk me through the main function defined here in depth.", false)}>
                            Explain the main function
                          </Chip>
                          {selection && (
                            <Chip onClick={() => send(`I don't understand lines ${selection[0]}–${selection[1]}. Explain them to me in depth.`, true)}>
                              I don&apos;t understand lines {selection[0]}–{selection[1]}
                            </Chip>
                          )}
                        </div>
                      </div>
                    )}
                    {messages.map((m, i) => (
                      <div
                        key={i}
                        className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm ${
                          m.role === "user"
                            ? "ml-auto bg-sky-600/90 text-white"
                            : "mr-auto border border-white/10 bg-white/[0.05]"
                        }`}
                      >
                        {m.role === "assistant" ? <Markdown>{m.content}</Markdown> : m.content}
                      </div>
                    ))}
                    {sending && (
                      <div className="mr-auto flex items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3">
                        <span className="thinking-dot" />
                        <span className="thinking-dot" style={{ animationDelay: "0.15s" }} />
                        <span className="thinking-dot" style={{ animationDelay: "0.3s" }} />
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                  <div className="border-t border-white/10 p-3">
                    {selection && (
                      <div className="mb-2 flex items-center gap-2">
                        <span className="rounded-full bg-sky-500/20 px-3 py-1 text-[11px] font-semibold text-sky-300">
                          Context: lines {selection[0]}–{selection[1]}
                        </span>
                        <button
                          className="text-[11px] text-slate-500 underline hover:text-slate-300"
                          onClick={() => setSelection(null)}
                        >
                          clear
                        </button>
                      </div>
                    )}
                    <form
                      className="flex items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        send(input, false);
                      }}
                    >
                      <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="e.g. why does it import that? what is an async function?"
                        className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.06] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-500/60"
                      />
                      <button
                        type="submit"
                        disabled={sending || !input.trim()}
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 text-white transition hover:brightness-110 disabled:opacity-40"
                        aria-label="Send"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12 3.39 13.87z" />
                        </svg>
                      </button>
                    </form>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- pieces --------------------------------- */

function TabBtn({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-xl px-3 py-2 text-xs font-bold transition ${
        active ? "bg-white/15 text-white" : "text-slate-400 hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}

function SectionLabel({ children, amber }: { children: React.ReactNode; amber?: boolean }) {
  return (
    <h3 className={`text-[11px] font-black uppercase tracking-wider ${amber ? "text-amber-300" : "text-sky-400"}`}>
      {children}
    </h3>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="grid h-full min-h-[300px] place-items-center rounded-2xl border border-white/10 bg-[#0d1117]/80">{children}</div>;
}

function Thinking({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="thinking-dot" />
      <span className="thinking-dot" style={{ animationDelay: "0.15s" }} />
      <span className="thinking-dot" style={{ animationDelay: "0.3s" }} />
      <span className="text-xs font-medium text-slate-400">{label}</span>
    </div>
  );
}

function ErrorBox({ retry }: { retry: () => void }) {
  return (
    <div className="grid place-items-center p-6">
      <p className="text-sm text-rose-300">The explanation didn&apos;t load.</p>
      <button
        onClick={retry}
        className="mt-3 rounded-xl bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20"
      >
        Try again
      </button>
    </div>
  );
}

function Chip({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="rounded-full border border-white/10 bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-300 transition hover:bg-white/15 hover:text-white"
    >
      {children}
    </button>
  );
}

function LineGroup({
  group,
  defaultOpen,
  code,
}: {
  group: LinesData["groups"][number];
  defaultOpen: boolean;
  code: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const codeLines = code.split("\n");
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.04]">
        <span className="rounded-lg bg-sky-500/20 px-2 py-1 font-mono text-[11px] font-bold text-sky-300">
          {group.from}–{group.to}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-white">{group.title}</span>
          {group.summary && <span className="mt-0.5 block text-xs leading-snug text-slate-400">{group.summary}</span>}
        </span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          className={`shrink-0 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`}
        >
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="divide-y divide-white/5 border-t border-white/10">
          {(group.lines ?? []).map((l) => (
            <div key={l.line} className="flex gap-3 px-4 py-2.5">
              <span className="w-8 shrink-0 select-none pt-0.5 text-right font-mono text-[11px] text-slate-600">
                {l.line}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[11.5px] text-slate-400" title={codeLines[l.line - 1] ?? ""}>
                  {codeLines[l.line - 1]?.trim().slice(0, 110) ?? ""}
                </p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-slate-200">{l.explain}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
