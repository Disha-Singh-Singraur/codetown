"use client";

import { colorForExt, formatBytes } from "@/lib/filemeta";
import type { ExtraFiles } from "./town/townLayout";

export default function ExtraModal({
  data,
  onOpenFile,
  onClose,
}: {
  data: ExtraFiles | undefined;
  onOpenFile: (path: string) => void;
  onClose: () => void;
}) {
  if (!data) return null;
  return (
    <div
      className="fade-in absolute inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="pop-in glass-dark flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <div>
            <p className="text-sm font-bold text-white">{data.dirName}</p>
            <p className="text-[11px] text-white/50">
              {data.files.length} files · showing the biggest {Math.min(14, data.files.length)} as houses, the rest live here
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="nice-scroll min-h-0 flex-1 overflow-y-auto p-3">
          <div className="space-y-0.5">
            {data.files.map((f) => (
              <button
                key={f.path}
                onClick={() => f.hasContent && onOpenFile(f.path)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] transition ${
                  f.hasContent ? "text-white/85 hover:bg-white/10" : "cursor-default text-white/35"
                }`}
              >
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-[3px]"
                  style={{ background: f.hasContent ? colorForExt(f.ext) : "#475569" }}
                />
                <span className="truncate">{f.name}</span>
                <span className="ml-auto shrink-0 font-mono text-[10px] text-white/40">
                  {formatBytes(f.size)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
