import { NextRequest } from "next/server";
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
import type { ProjectMeta } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const files = form.getAll("files") as File[];
    const pathsRaw = String(form.get("paths") ?? "[]");
    const folderName = String(form.get("name") || "my-project").trim().slice(0, 60) || "my-project";
    let paths: string[] = [];
    try {
      paths = JSON.parse(pathsRaw);
    } catch {
      return Response.json({ error: "Invalid paths manifest" }, { status: 400 });
    }
    if (!files.length || files.length !== paths.length) {
      return Response.json({ error: "No files received" }, { status: 400 });
    }
    if (files.length > LIMITS.maxFiles) {
      return Response.json(
        {
          error: `That folder has ${files.length} files. CodeTown supports up to ${LIMITS.maxFiles} — try excluding build folders.`,
        },
        { status: 400 }
      );
    }

    const incoming: IncomingFile[] = [];
    const toStore: { path: string; content: Buffer }[] = [];
    const stored = new Set<string>();

    for (let i = 0; i < files.length; i++) {
      const rel = sanitizeRelPath(paths[i]);
      if (!rel || shouldSkipDirSegments(rel)) continue;
      const buf = Buffer.from(await files[i].arrayBuffer());
      const { keep, hasContent } = classifyFile(rel, buf.length, buf);
      if (!keep) continue;
      if (hasContent && !stored.has(rel)) {
        stored.add(rel);
        toStore.push({ path: rel, content: buf });
      }
      incoming.push({ path: rel, size: buf.length, hasContent });
    }

    if (incoming.length === 0) {
      return Response.json(
        { error: "No code files found in that folder (binaries, build output and lock files are skipped)." },
        { status: 400 }
      );
    }

    const tree = buildTree(folderName, incoming);
    const stats = computeStats(tree);
    if (stats.folders > LIMITS.maxDirs) {
      return Response.json(
        { error: `That project has ${stats.folders} folders — too many for one town (max ${LIMITS.maxDirs}).` },
        { status: 400 }
      );
    }

    const meta: ProjectMeta = {
      id: randomUUID().slice(0, 8),
      name: folderName,
      source: "upload",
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
    console.error("upload failed", e);
    return Response.json({ error: "Failed to process that folder. Is it a code project?" }, { status: 500 });
  }
}

function findReadme(tree: ProjectMeta["tree"]): string | undefined {
  for (const c of tree.children ?? []) {
    if (c.type === "file" && /^readme\.(md|txt)$/i.test(c.name)) return c.path;
  }
  return undefined;
}
