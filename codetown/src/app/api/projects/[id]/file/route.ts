import { NextRequest } from "next/server";
import { getMeta, readProjectFile } from "@/lib/store";
import { findNode } from "@/lib/parse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SERVE = 300 * 1024;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const filePath = req.nextUrl.searchParams.get("path") ?? "";
  if (!filePath || filePath.includes("..")) {
    return Response.json({ error: "Missing path" }, { status: 400 });
  }
  const meta = await getMeta(id);
  if (!meta) return Response.json({ error: "Project not found" }, { status: 404 });

  const node = findNode(meta.tree, filePath);
  if (!node || node.type !== "file") {
    return Response.json({ error: "File not found" }, { status: 404 });
  }
  if (!node.hasContent) {
    return Response.json({ content: null, size: node.size, name: node.name, ext: node.ext });
  }
  let content = await readProjectFile(id, filePath);
  if (content === null) {
    return Response.json({ content: null, size: node.size, name: node.name, ext: node.ext });
  }
  let truncated = false;
  if (content.length > MAX_SERVE) {
    content = content.slice(0, MAX_SERVE);
    truncated = true;
  }
  return Response.json({
    content,
    size: node.size,
    name: node.name,
    ext: node.ext,
    truncated,
  });
}
