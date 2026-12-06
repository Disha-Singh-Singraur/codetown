"use client";

import { useEffect, useMemo, useState } from "react";
import Prism from "prismjs";
import "prismjs/components/prism-markup-templating";
import "prismjs/components/prism-typescript";
import "prismjs/components/prism-jsx";
import "prismjs/components/prism-tsx";
import "prismjs/components/prism-python";
import "prismjs/components/prism-scss";
import "prismjs/components/prism-less";
import "prismjs/components/prism-json";
import "prismjs/components/prism-markdown";
import "prismjs/components/prism-yaml";
import "prismjs/components/prism-sql";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-java";
import "prismjs/components/prism-go";
import "prismjs/components/prism-rust";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-csharp";
import "prismjs/components/prism-php";
import "prismjs/components/prism-ruby";
import "prismjs/components/prism-ini";
import "prismjs/components/prism-graphql";
import { langForExt } from "@/lib/filemeta";

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Split highlighted HTML (where spans may cross newlines) into per-line HTML. */
function splitHighlightedHtml(html: string): string[] {
  const parts = html.split("\n");
  const lines: string[] = [];
  let open: string[] = [];
  const tagRe = /<\/?span[^>]*>/g;
  for (const part of parts) {
    const depth = [...open];
    let m: RegExpExecArray | null;
    tagRe.lastIndex = 0;
    while ((m = tagRe.exec(part))) {
      if (m[0].startsWith("</")) depth.pop();
      else depth.push(m[0]);
    }
    let out = open.join("") + part;
    out += "</span>".repeat(depth.length);
    lines.push(out);
    open = depth;
  }
  return lines;
}

interface Props {
  code: string;
  ext?: string;
  selection: [number, number] | null;
  onSelect: (sel: [number, number] | null) => void;
}

export default function CodeViewer({ code, ext, selection, onSelect }: Props) {
  const [copied, setCopied] = useState(false);
  const lines = useMemo(() => code.split("\n"), [code]);

  const lineHtmls = useMemo(() => {
    const lang = langForExt(ext);
    try {
      if (lang && (Prism.languages as Record<string, any>)[lang]) {
        return splitHighlightedHtml(Prism.highlight(code, (Prism.languages as Record<string, any>)[lang], lang));
      }
    } catch {
      /* fall through to plain */
    }
    return lines.map(escapeHtml);
  }, [code, ext, lines]);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(t);
  }, [copied]);

  const clickLine = (n: number, shift: boolean) => {
    if (!shift || !selection) {
      onSelect([n, n]);
      return;
    }
    onSelect([Math.min(selection[0], n), Math.max(selection[1], n)]);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0d1117]">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2">
        <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {lines.length} lines
          {ext ? ` · .${ext}` : ""}
          {selection && (
            <span className="ml-1 rounded-full bg-sky-500/25 px-2 py-0.5 text-[10px] font-bold text-sky-300">
              lines {selection[0]}–{selection[1]}
            </span>
          )}
        </div>
        <button
          onClick={() => {
            navigator.clipboard?.writeText(code).then(() => setCopied(true)).catch(() => {});
          }}
          className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:bg-white/10 hover:text-white"
        >
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>
      <div className="nice-scroll code-window flex min-h-0 flex-1 overflow-auto">
        <div className="code-gutter sticky left-0 z-10">
          {lines.map((_, i) => {
            const n = i + 1;
            const selected = selection !== null && n >= selection[0] && n <= selection[1];
            return (
              <div
                key={n}
                className={`ln ${selected ? "selected" : ""}`}
                onClick={(e) => clickLine(n, e.shiftKey)}
              >
                {n}
              </div>
            );
          })}
        </div>
        <div className="min-w-0 flex-1">
          {lineHtmls.map((html, i) => {
            const n = i + 1;
            const selected = selection !== null && n >= selection[0] && n <= selection[1];
            return (
              <div
                key={n}
                className={`code-line ${selected ? "selected" : ""}`}
                onClick={(e) => clickLine(n, e.shiftKey)}
                dangerouslySetInnerHTML={{ __html: html || "&nbsp;" }}
              />
            );
          })}
        </div>
      </div>
      <div className="border-t border-white/10 px-4 py-1.5 text-[10px] text-slate-500">
        Click a line to select · Shift-click to extend a range · then ask the AI assistant about it
      </div>
    </div>
  );
}
