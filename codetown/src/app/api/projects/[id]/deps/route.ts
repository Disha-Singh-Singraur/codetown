import { NextRequest } from "next/server";
import { getCached, getMeta, readProjectFile, setCached } from "@/lib/store";
import { walkTree } from "@/lib/parse";
import type { TreeNode } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface DepEdge {
  from: string;
  to: string;
}

const CODE_EXT = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "vue", "svelte",
]);

const TRY_EXTS = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"];

function resolveImport(
  fromPath: string,
  spec: string,
  allFiles: Set<string>,
  hasSrcRoot: boolean
): string | null {
  let baseDir = "";
  const slash = fromPath.lastIndexOf("/");
  if (slash !== -1) baseDir = fromPath.slice(0, slash);

  let target: string | null = null;
  if (spec.startsWith("./") || spec.startsWith("../")) {
    const parts = baseDir ? baseDir.split("/") : [];
    for (const seg of spec.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") parts.pop();
      else parts.push(seg);
    }
    target = parts.join("/");
  } else if (spec.startsWith("@/") && hasSrcRoot) {
    target = "src/" + spec.slice(2);
  } else if (spec.startsWith("@/")) {
    target = spec.slice(2);
  }

  if (!target) return null;

  // Strip .js/.jsx/.mjs if TS source imports ESM-style .js
  const stripped = target.replace(/\.(js|jsx|mjs|cjs)$/i, "");

  for (const candidateBase of stripped !== target ? [target, stripped] : [target]) {
    for (const ext of TRY_EXTS) {
      const p = candidateBase + ext;
      if (allFiles.has(p)) return p;
    }
    for (const idx of ["/index.ts", "/index.tsx", "/index.js", "/index.jsx", "/__init__.py"]) {
      const p = candidateBase + idx;
      if (allFiles.has(p)) return p;
    }
  }
  return null;
}

function extractSpecs(code: string): string[] {
  const specs: string[] = [];
  const patterns = [
    /(?:import|export)\s+(?:[^"'`]*?\s+from\s+)?["']([^"']+)["']/g,
    /require\(\s*["']([^"']+)["']\s*\)/g,
    /import\(\s*["']([^"']+)["']\s*\)/g,
    /^\s*from\s+(\.[.\w]*)\s+import\b/gm,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(code)) !== null) {
      let s = m[1];
      if (s.startsWith(".") && !s.startsWith("./") && !s.startsWith("../")) {
        // Python relative import like ".utils" or "..core"
        const dots = s.match(/^\.+/)?.[0].length ?? 1;
        const rest = s.slice(dots).replace(/\./g, "/");
        s = (dots === 1 ? "./" : "../".repeat(dots - 1)) + rest;
      }
      specs.push(s);
    }
  }
  return specs;
}

export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const { id } = await ctx.params;
  const meta = await getMeta(id);
  if (!meta) return Response.json({ error: "Project not found" }, { status: 404 });

  const cached = (await getCached(id, "deps:v1")) as { edges: DepEdge[] } | null;
  if (cached) return Response.json(cached);

  const codeFiles: TreeNode[] = [];
  const allFiles = new Set<string>();
  let hasSrcRoot = false;

  walkTree(meta.tree, (n) => {
    if (n.type === "dir" && n.path === "src") hasSrcRoot = true;
    if (n.type === "file") {
      allFiles.add(n.path);
      if (n.hasContent && n.ext && CODE_EXT.has(n.ext)) {
        codeFiles.push(n);
      }
    }
  });

  const edgeSet = new Set<string>();
  const edges: DepEdge[] = [];

  for (const f of codeFiles.slice(0, 600)) {
    const content = await readProjectFile(id, f.path);
    if (!content) continue;
    for (const spec of extractSpecs(content)) {
      const resolved = resolveImport(f.path, spec, allFiles, hasSrcRoot);
      if (resolved && resolved !== f.path) {
        const key = `${f.path}->${resolved}`;
        if (!edgeSet.has(key)) {
          edgeSet.add(key);
          edges.push({ from: f.path, to: resolved });
        }
      }
    }
  }

  const result = { edges };
  await setCached(id, "deps:v1", result);
  return Response.json(result);
}
