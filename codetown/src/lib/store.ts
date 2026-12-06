import { promises as fs } from "fs";
import path from "path";
import type { ProjectMeta, ProjectSummary } from "./types";

const DATA_DIR = path.join(process.cwd(), ".data", "projects");
const MAX_PROJECTS = 12;

function projDir(id: string) {
  return path.join(DATA_DIR, id);
}
function filesDir(id: string) {
  return path.join(projDir(id), "files");
}
function metaPath(id: string) {
  return path.join(projDir(id), "meta.json");
}
function cachePath(id: string) {
  return path.join(projDir(id), "ai-cache.json");
}

export async function saveProject(meta: ProjectMeta, incoming: { path: string; content: Buffer }[]) {
  const dir = filesDir(meta.id);
  await fs.mkdir(dir, { recursive: true });
  for (const f of incoming) {
    const dest = path.join(dir, f.path);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, f.content);
  }
  await fs.writeFile(metaPath(meta.id), JSON.stringify(meta));
  await pruneOldProjects().catch(() => {});
}

export async function getMeta(id: string): Promise<ProjectMeta | null> {
  try {
    const raw = await fs.readFile(metaPath(id), "utf8");
    return JSON.parse(raw) as ProjectMeta;
  } catch {
    return null;
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  try {
    const ids = await fs.readdir(DATA_DIR);
    const metas: ProjectSummary[] = [];
    for (const id of ids) {
      const meta = await getMeta(id).catch(() => null);
      if (meta) {
        metas.push({
          id: meta.id,
          name: meta.name,
          source: meta.source,
          files: meta.stats.files,
          folders: meta.stats.folders,
          createdAt: meta.createdAt,
        });
      }
    }
    return metas.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

async function pruneOldProjects() {
  const metas = await listProjects();
  if (metas.length <= MAX_PROJECTS) return;
  for (const m of metas.slice(MAX_PROJECTS)) {
    await fs.rm(projDir(m.id), { recursive: true, force: true }).catch(() => {});
  }
}

/** Read a stored text file; returns null when missing or unreadable. */
export async function readProjectFile(id: string, relPath: string): Promise<string | null> {
  try {
    const dest = path.join(filesDir(id), relPath);
    const root = filesDir(id);
    if (!dest.startsWith(root)) return null; // safety, though path is sanitized earlier
    const buf = await fs.readFile(dest);
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

// --- AI response cache -----------------------------------------------------

type Cache = Record<string, { data: unknown; at: number }>;

async function readCache(id: string): Promise<Cache> {
  try {
    const raw = await fs.readFile(cachePath(id), "utf8");
    return JSON.parse(raw) as Cache;
  } catch {
    return {};
  }
}

export async function getCached<T>(id: string, key: string): Promise<T | null> {
  const cache = await readCache(id);
  const hit = cache[key];
  return hit ? (hit.data as T) : null;
}

export async function setCached(id: string, key: string, data: unknown) {
  const cache = await readCache(id);
  cache[key] = { data, at: Date.now() };
  await fs.mkdir(projDir(id), { recursive: true });
  await fs.writeFile(cachePath(id), JSON.stringify(cache));
}
