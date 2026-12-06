"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ProjectSummary } from "@/lib/types";

const SKIP_DIRS = new Set([
  "node_modules", ".git", ".svn", ".hg", ".next", ".nuxt", "dist", "build",
  "out", "coverage", ".turbo", ".yarn", ".cache", ".idea", ".vscode",
  "__pycache__", ".venv", "venv", "env", "target", ".gradle", ".expo",
  ".terraform", "Pods", "bower_components", ".pytest_cache", ".mypy_cache",
]);

const BINARY_EXT = new Set([
  "png","jpg","jpeg","gif","webp","bmp","ico","tiff","avif","otf","woff","woff2",
  "ttf","eot","zip","tar","gz","rar","7z","bz2","mp3","mp4","wav","ogg","mov",
  "avi","webm","pdf","psd","ai","sketch","exe","dll","so","bin","dat","jar",
  "wasm","class","db","sqlite","sqlite3","pyc","o","a","dylib","img","iso",
  "deb","rpm","apk","ipa","cur","ani","bak","tflite","onnx","pt","pkl",
]);

const LOCK_FILES = new Set([
  "package-lock.json","yarn.lock","pnpm-lock.yaml","bun.lockb","composer.lock",
  "poetry.lock","Pipfile.lock","Cargo.lock","go.sum","Gemfile.lock",
]);

function clientKeep(relPath: string, size: number): boolean {
  const segs = relPath.split("/");
  for (const s of segs) if (SKIP_DIRS.has(s)) return false;
  const name = segs[segs.length - 1];
  if (name.startsWith(".DS_Store") || name === "Thumbs.db") return false;
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (ext && BINARY_EXT.has(ext)) return false;
  if (LOCK_FILES.has(name)) return false;
  if (name.endsWith(".min.js") || name.endsWith(".min.css")) return false;
  if (size > 1024 * 1024) return false;
  return true;
}

const LOADING_LINES = [
  "Surveying the land…",
  "Zoning the districts…",
  "Pouring the foundations…",
  "Paving the roads…",
  "Raising the towers…",
  "Planting the trees…",
  "Hanging the clouds…",
];

const SAMPLE_REPO = "https://github.com/sindresorhus/slugify";

export default function Home() {
  const router = useRouter();
  const [tab, setTab] = useState<"folder" | "github">("folder");
  const [folderInfo, setFolderInfo] = useState<{ name: string; count: number; files: File[]; paths: string[]; bytes: number } | null>(null);
  const [githubUrl, setGithubUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadingLine, setLoadingLine] = useState(0);
  const [recents, setRecents] = useState<ProjectSummary[]>([]);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((d) => setRecents(d.projects ?? []))
      .catch(() => {});
  }, [busy]);

  useEffect(() => {
    const el = folderInputRef.current;
    if (el) {
      el.setAttribute("webkitdirectory", "");
      el.setAttribute("directory", "");
    }
  }, []);

  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setLoadingLine((i) => (i + 1) % LOADING_LINES.length), 1500);
    return () => clearInterval(t);
  }, [busy]);

  // Warm the 3D scene (three.js) chunk in the background so the first
  // visit to a town starts rendering immediately.
  useEffect(() => {
    const warm = () => {
      import("../town/Scene").catch(() => {});
    };
    if ("requestIdleCallback" in window) {
      const handle = requestIdleCallback(warm, { timeout: 3000 });
      return () => cancelIdleCallback(handle);
    }
    const t = setTimeout(warm, 1500);
    return () => clearTimeout(t);
  }, []);

  const onFolderChosen = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const all = Array.from(e.target.files ?? []);
    if (!all.length) return;
    const kept: File[] = [];
    const paths: string[] = [];
    let bytes = 0;
    let rootName = "my-project";
    for (const f of all) {
      const rel = (f as File).webkitRelativePath || f.name;
      const segs = rel.split("/");
      if (segs.length > 1) rootName = segs[0];
      const inner = segs.length > 1 ? segs.slice(1).join("/") : segs[0];
      if (!inner) continue;
      if (!clientKeep(inner, f.size)) continue;
      kept.push(f);
      paths.push(inner);
      bytes += f.size;
    }
    if (!kept.length) {
      setFolderInfo(null);
      setError("No code files found in that folder (binaries, build output and lock files are skipped).");
      return;
    }
    if (kept.length > 3000) {
      setFolderInfo(null);
      setError(`That folder has ${kept.length} files — CodeTown supports up to 3000. Try excluding build folders like node_modules.`);
      return;
    }
    setFolderInfo({ name: rootName, count: kept.length, files: kept, paths, bytes });
  };

  const buildFromFolder = async () => {
    if (!folderInfo) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      for (let i = 0; i < folderInfo.files.length; i++) {
        fd.append("files", folderInfo.files[i]);
      }
      fd.append("paths", JSON.stringify(folderInfo.paths));
      fd.append("name", folderInfo.name);
      const res = await fetch("/api/projects/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      router.push(`/town/${data.id}`);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  };

  const buildFromGithub = useCallback(
    async (url: string) => {
      if (!url.trim()) return;
      setBusy(true);
      setError(null);
      try {
        const res = await fetch("/api/projects/github", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Import failed");
        router.push(`/town/${data.id}`);
      } catch (e) {
        setBusy(false);
        setError(e instanceof Error ? e.message : "Something went wrong");
      }
    },
    [router]
  );

  return (
    <div className="sky-bg relative min-h-screen overflow-x-clip">
      <Scenery />

      <main className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-14">
        <div className="glass floaty w-full max-w-xl rounded-3xl p-8 sm:p-10">
          <div className="flex flex-col items-center text-center">
            <Logo />
            <h1 className="mt-4 text-4xl font-black tracking-tight text-white drop-shadow-[0_2px_10px_rgba(30,64,175,0.35)]">
              CodeTown
            </h1>
            <p className="mt-2 text-sm font-medium text-sky-950/80">
              Your code, rebuilt as a 3D town — every folder a tower, every file a house.
            </p>
          </div>

          {/* Tabs */}
          <div className="mt-7 grid grid-cols-2 gap-1 rounded-2xl bg-sky-950/10 p-1">
            <TabButton active={tab === "folder"} onClick={() => { setTab("folder"); setError(null); }}>
              Local folder
            </TabButton>
            <TabButton active={tab === "github"} onClick={() => { setTab("github"); setError(null); }}>
              GitHub link
            </TabButton>
          </div>

          {tab === "folder" ? (
            <div className="mt-5">
              <button
                onClick={() => folderInputRef.current?.click()}
                disabled={busy}
                className="group flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-sky-900/30 bg-white/25 px-6 py-8 transition hover:border-sky-900/60 hover:bg-white/40 disabled:opacity-50"
              >
                <FolderIcon />
                <span className="text-sm font-semibold text-sky-950">
                  {folderInfo ? "Choose a different folder" : "Select your project folder"}
                </span>
                <span className="text-xs text-sky-950/60">
                  node_modules, .git and build output are skipped automatically
                </span>
              </button>
              <input
                ref={folderInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={onFolderChosen}
              />
              {folderInfo && (
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-400/20 px-4 py-3 text-sm text-emerald-950">
                  <CheckIcon />
                  <span className="font-semibold">{folderInfo.name}</span>
                  <span className="opacity-80">
                    — {folderInfo.count} files · {(folderInfo.bytes / 1024).toFixed(0)} KB
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="mt-5">
              <div className="flex items-center gap-2 rounded-2xl border border-sky-900/20 bg-white/30 px-4 py-1 focus-within:border-sky-700/60">
                <GithubIcon />
                <input
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !busy && buildFromGithub(githubUrl)}
                  placeholder="https://github.com/user/repo"
                  disabled={busy}
                  className="w-full bg-transparent py-3 text-sm text-sky-950 placeholder-sky-950/40 outline-none"
                />
              </div>
              <p className="mt-2 px-1 text-xs text-sky-950/60">
                Public repositories only
              </p>
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl bg-rose-500/15 px-4 py-3 text-sm font-medium text-rose-900">
              {error}
            </div>
          )}

          <button
            onClick={() => (tab === "folder" ? buildFromFolder() : buildFromGithub(githubUrl))}
            disabled={busy || (tab === "folder" ? !folderInfo : !githubUrl.trim())}
            className="mt-6 w-full rounded-2xl bg-gradient-to-r from-sky-700 to-indigo-600 px-6 py-3.5 text-base font-bold text-white shadow-lg shadow-sky-900/25 transition hover:brightness-110 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:brightness-100"
          >
            {busy ? (
              <span className="flex items-center justify-center gap-3">
                <Spinner />
                {LOADING_LINES[loadingLine]}
              </span>
            ) : (
              "Build my town"
            )}
          </button>

          {tab === "github" && !busy && (
            <button
              onClick={() => buildFromGithub(SAMPLE_REPO)}
              className="mt-2 w-full rounded-xl px-4 py-2 text-xs font-semibold text-sky-950/70 transition hover:bg-white/30 hover:text-sky-950"
            >
              or try a demo with a tiny real repo (slugify)
            </button>
          )}
        </div>

        {/* How it works */}
        <div className="mt-8 grid w-full max-w-2xl grid-cols-1 gap-3 text-center text-xs font-semibold text-sky-950/95 sm:grid-cols-3">
          <div className="glass rounded-2xl px-4 py-3">1 · Pick a project or paste a repo</div>
          <div className="glass rounded-2xl px-4 py-3">2 · Fly over your 3D code town</div>
          <div className="glass rounded-2xl px-4 py-3">3 · Click houses to read & ask AI</div>
        </div>

        {/* Recent towns */}
        {recents.length > 0 && (
          <div className="mt-10 w-full max-w-xl">
            <h2 className="mb-3 text-center text-xs font-bold uppercase tracking-widest text-white/95">
              Recent towns
            </h2>
            <div className="flex flex-wrap justify-center gap-2">
              {recents.map((r) => (
                <button
                  key={r.id}
                  onClick={() => router.push(`/town/${r.id}`)}
                  className="glass flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold text-sky-950 transition hover:bg-white/45"
                >
                  <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
                  {r.name}
                  <span className="opacity-70">{r.files} files</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/* ---------------------------- small pieces ---------------------------- */

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
        active ? "bg-white text-sky-950 shadow" : "text-sky-950/70 hover:text-sky-950"
      }`}
    >
      {children}
    </button>
  );
}

function Logo() {
  return (
    <svg width="52" height="52" viewBox="0 0 64 64" fill="none" aria-hidden>
      <rect x="12" y="22" width="40" height="34" rx="3" fill="#1e3a8a" />
      <rect x="8" y="16" width="48" height="10" rx="2" fill="#2563eb" />
      <rect x="6" y="10" width="52" height="8" rx="2" fill="#3b82f6" />
      <rect x="18" y="28" width="6" height="8" rx="1" fill="#fde68a" />
      <rect x="30" y="28" width="6" height="8" rx="1" fill="#93c5fd" />
      <rect x="42" y="28" width="6" height="8" rx="1" fill="#fde68a" />
      <rect x="18" y="42" width="6" height="8" rx="1" fill="#93c5fd" />
      <rect x="30" y="42" width="6" height="8" rx="1" fill="#fde68a" />
      <rect x="42" y="42" width="6" height="8" rx="1" fill="#93c5fd" />
      <rect x="30" y="2" width="4" height="10" rx="1" fill="#64748b" />
      <circle cx="32" cy="2" r="2" fill="#f87171" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="text-sky-800">
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" strokeLinejoin="round" />
      <path d="M3 11h18" />
    </svg>
  );
}

function GithubIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" className="text-sky-950/70">
      <path d="M12 .5A11.5 11.5 0 0 0 .5 12a11.5 11.5 0 0 0 7.86 10.91c.58.1.79-.25.79-.55v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.09 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11 11 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 5.67.41.35.78 1.05.78 2.12v3.14c0 .3.2.66.8.55A11.5 11.5 0 0 0 23.5 12 11.5 11.5 0 0 0 12 .5z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="shrink-0">
      <path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" className="lucide-spin">
      <circle cx="12" cy="12" r="9" stroke="rgba(255,255,255,0.3)" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="white" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

const CLOUDS = [
  { top: "8%", w: 130, h: 44, dur: 70, delay: 0 },
  { top: "18%", w: 90, h: 34, dur: 95, delay: -30 },
  { top: "30%", w: 170, h: 52, dur: 80, delay: -60 },
  { top: "12%", w: 70, h: 28, dur: 110, delay: -90 },
  { top: "42%", w: 110, h: 38, dur: 88, delay: -20 },
  { top: "24%", w: 150, h: 48, dur: 120, delay: -45 },
];

function Scenery() {
  return (
    <>
      <div
        className="pointer-events-none absolute -top-10 right-[12%] h-52 w-52 rounded-full"
        style={{ background: "radial-gradient(circle, rgba(255,244,200,0.95) 0%, rgba(255,244,200,0.35) 45%, transparent 70%)" }}
      />
      {CLOUDS.map((c, i) => (
        <div
          key={i}
          className="home-cloud"
          style={{
            top: c.top,
            left: 0,
            width: c.w,
            height: c.h,
            animationDuration: `${c.dur}s`,
            animationDelay: `${c.delay}s`,
          }}
        />
      ))}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-64 overflow-hidden">
        <div className="absolute -bottom-40 -left-32 h-96 w-[70vw] rounded-[100%] bg-[#69bd54]" />
        <div className="absolute -bottom-48 right-[-10%] h-[26rem] w-[75vw] rounded-[100%] bg-[#5eae4b]" />
        <div className="absolute -bottom-56 left-[20%] h-72 w-[80vw] rounded-[100%] bg-[#79ca60]" />
      </div>
    </>
  );
}
