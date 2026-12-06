import { NextRequest } from "next/server";
import AdmZip from "adm-zip";
import { randomUUID } from "crypto";
import {
  classifyFile,
  sanitizeRelPath,
  shouldSkipDirSegments,
  buildTree,
  computeStats,
  detectTech,
  LIMITS,
  type IncomingFile,
} from "@/lib/parse";
import { saveProject } from "@/lib/store";
import type { ProjectMeta, TreeNode } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ParsedRepo {
  owner: string;
  repo: string;
  branch?: string;
}

function parseGithubUrl(raw: string): ParsedRepo | null {
  let url = raw.trim();
  if (!url) return null;
  url = url.replace(/^git@github\.com:/i, "https://github.com/");
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  try {
    const u = new URL(url);
    if (!/github\.com$/i.test(u.hostname)) return null;
    const parts = u.pathname.split("/").filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, "");
    let branch: string | undefined;
    if (parts[2] === "tree" && parts[3]) branch = parts[3];
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
    return { owner, repo, branch };
  } catch {
    return null;
  }
}

async function fetchZip(
  owner: string,
  repo: string,
  branch: string
): Promise<Buffer | null> {
  const url = `https://codeload.github.com/${owner}/${repo}/zip/refs/heads/${branch}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "codetown" },
    redirect: "follow",
  });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0 || buf.length > LIMITS.maxZipBytes) return null;
  return buf;
}

async function defaultBranch(owner: string, repo: string): Promise<string | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { "User-Agent": "codetown", Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.default_branch ?? null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  let owner = "", repo = "", requestedBranch: string | undefined;
  try {
    const body = await req.json();
    const parsed = parseGithubUrl(String(body?.url ?? ""));
    if (!parsed) {
      return Response.json(
        { error: "That doesn't look like a GitHub repo URL. Try https://github.com/owner/repo" },
        { status: 400 }
      );
    }
    owner = parsed.owner;
    repo = parsed.repo;
    requestedBranch = parsed.branch;

    let zipBuf: Buffer | null = null;
    let branch = requestedBranch ?? "";
    if (branch) {
      zipBuf = await fetchZip(owner, repo, branch);
      if (!zipBuf) {
        return Response.json({ error: `Branch "${branch}" not found (or repo is private).` }, { status: 404 });
      }
    } else {
      for (const candidate of ["main", "master"]) {
        zipBuf = await fetchZip(owner, repo, candidate);
        if (zipBuf) {
          branch = candidate;
          break;
        }
      }
      if (!zipBuf) {
        const def = await defaultBranch(owner, repo);
        if (!def) {
          return Response.json(
            { error: "Could not download that repo. Make sure it exists and is public." },
            { status: 404 }
          );
        }
        branch = def;
        zipBuf = await fetchZip(owner, repo, def);
        if (!zipBuf) {
          return Response.json({ error: "Could not download that repo's default branch." }, { status: 404 });
        }
      }
    }

    const zip = new AdmZip(zipBuf);
    const entries = zip.getEntries();
    if (!entries.length) {
      return Response.json({ error: "That repo looks empty." }, { status: 400 });
    }

    // Determine the root folder prefix (e.g. "repo-main/")
    let prefix = "";
    for (const e of entries) {
      const name = e.entryName.replace(/\\/g, "/");
      if (name.includes("/")) {
        prefix = name.split("/")[0] + "/";
        break;
      }
    }

    const incoming: IncomingFile[] = [];
    const toStore: { path: string; content: Buffer }[] = [];
    let seenFiles = 0;

    for (const e of entries) {
      if (e.isDirectory) continue;
      let name = e.entryName.replace(/\\/g, "/");
      if (prefix && name.startsWith(prefix)) name = name.slice(prefix.length);
      if (!name) continue;
      const rel = sanitizeRelPath(name);
      if (!rel || shouldSkipDirSegments(rel)) continue;
      seenFiles++;
      if (seenFiles > LIMITS.maxFiles) {
        return Response.json(
          {
            error: `That repo has too many files (${LIMITS.maxFiles}+). CodeTown supports up to ${LIMITS.maxFiles}.`,
          },
          { status: 400 }
        );
      }
      const buf = e.getData();
      const { keep, hasContent } = classifyFile(rel, buf.length, buf);
      if (!keep) continue;
      if (hasContent) toStore.push({ path: rel, content: buf });
      incoming.push({ path: rel, size: buf.length, hasContent });
    }

    if (incoming.length === 0) {
      return Response.json(
        { error: "No code files found in that repo (binaries and lock files are skipped)." },
        { status: 400 }
      );
    }

    const tree: TreeNode = buildTree(repo, incoming);
    const stats = computeStats(tree);
    if (stats.folders > LIMITS.maxDirs) {
      return Response.json(
        { error: `That project has ${stats.folders} folders — too many for one town (max ${LIMITS.maxDirs}).` },
        { status: 400 }
      );
    }

    const meta: ProjectMeta = {
      id: randomUUID().slice(0, 8),
      name: repo,
      source: "github",
      githubUrl: `https://github.com/${owner}/${repo}`,
      branch,
      createdAt: Date.now(),
      tree,
      stats,
      tech: [],
    };
    meta.tech = detectTech(tree, (p) => {
      const hit = toStore.find((t) => t.path === p);
      return hit ? hit.content.toString("utf8") : null;
    });
    meta.readmePath = findReadme(tree);

    await saveProject(meta, toStore);
    return Response.json({ id: meta.id, name: meta.name });
  } catch (e) {
    console.error("github import failed", e);
    return Response.json({ error: "Failed to import that GitHub repo." }, { status: 500 });
  }
}

function findReadme(tree: TreeNode): string | undefined {
  for (const c of tree.children ?? []) {
    if (c.type === "file" && /^readme\.(md|txt)$/i.test(c.name)) return c.path;
  }
  return undefined;
}
