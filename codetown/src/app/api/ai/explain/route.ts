import { NextRequest } from "next/server";
import { getMeta, readProjectFile, getCached, setCached } from "@/lib/store";
import { extractCodeHints, findNode, outlineForAI } from "@/lib/parse";
import { completeJSON } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_CONTENT = 28 * 1024;
const MAX_LINES = 400;

interface HighLevel {
  language: string;
  summary: string;
  role: string;
  location: string;
  imports: { from: string; what: string; why: string }[];
  exports: { name: string; kind: string; description: string }[];
  ifMissing: string;
}

interface LineGroup {
  from: number;
  to: number;
  title: string;
  summary: string;
  lines: { line: number; explain: string }[];
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const projectId: string = body.projectId;
    const path: string = body.path;
    const mode: "high" | "lines" = body.mode;
    if (!projectId || !path || !["high", "lines"].includes(mode)) {
      return Response.json({ error: "Bad request" }, { status: 400 });
    }

    const meta = await getMeta(projectId);
    if (!meta) return Response.json({ error: "Project not found" }, { status: 404 });
    const node = findNode(meta.tree, path);
    if (!node || node.type !== "file") {
      return Response.json({ error: "File not found" }, { status: 404 });
    }

    const cacheKey = `explain:${path}:${mode}`;
    const cached = await getCached(projectId, cacheKey);
    if (cached) return Response.json({ data: cached, cached: true });

    let content = (await readProjectFile(projectId, path)) ?? "";
    if (!content) {
      return Response.json(
        { error: "No stored content for this file (binary or oversized)." },
        { status: 400 }
      );
    }
    let truncatedNote = "";
    const allLines = content.split("\n");
    if (content.length > MAX_CONTENT || allLines.length > MAX_LINES) {
      content = allLines.slice(0, MAX_LINES).join("\n");
      if (content.length > MAX_CONTENT) {
        content = content.slice(0, MAX_CONTENT);
      }
      truncatedNote = ` (Only the first ${content.split("\n").length} of ${allLines.length} lines are shown — the file is long.)`;
    }

    const hints = extractCodeHints(content, path);
    const outline = outlineForAI(meta.tree, 220);
    const siblings = siblingsContext(meta.tree, path);

    const ext = node.ext ?? "plain text";
    const system =
      "You are a senior software engineer who explains code to a junior developer. Be concrete and reference real identifiers from the code. Respond with ONLY valid JSON — no markdown fences, no extra text.";

    if (mode === "high") {
      const user = `Project name: ${meta.name}
File path: ${path}
File type: ${ext}
Project file outline:
${outline}

Nearby context: ${siblings}

Static analysis hints:
- imports: ${hints.imports.map((i) => `${i.from} (${i.names})`).join("; ") || "none"}
- exports: ${hints.exports.join(", ") || "none"}

Full file content:
\`\`\`
${content}
\`\`\`${truncatedNote}

Explain this file at a high level. Return JSON with EXACTLY this shape:
{
  "language": "the language/format of the file",
  "summary": "one sentence describing what this file is",
  "role": "2-4 sentences: what kind of file this is and what it does, mentioning concrete functions/classes/components defined here",
  "location": "1-3 sentences: where this file sits in the project (its folder, what that folder is for, what its sibling files do)",
  "imports": [{"from": "module or relative file", "what": "what is imported", "why": "why it is needed here"}],
  "exports": [{"name": "exported symbol or 'default'", "kind": "function/class/component/constant", "description": "what it is and what it is used for elsewhere"}],
  "ifMissing": "1-3 sentences on what would break or change if this file were deleted from the project"
}
Keep every string plain text (no markdown). imports/exports can be empty arrays if there are none.`;
      const data = await completeJSON<HighLevel>(system, user);
      await setCached(projectId, cacheKey, data);
      return Response.json({ data });
    } else {
      // The response JSON for a whole file can exceed the model's output
      // limit, so we explain in chunks of ~80 lines and merge the groups.
      const lines = content.split("\n");
      const CHUNK = 150;
      const ranges: [number, number][] = [];
      for (let i = 0; i < lines.length; i += CHUNK) {
        ranges.push([i, Math.min(i + CHUNK, lines.length)]);
      }
      const chunkPrompt = (a: number, b: number) => {
        const numbered = lines
          .slice(a, b)
          .map((l, i) => `${a + i + 1}| ${l}`)
          .join("\n");
        return `Project name: ${meta.name}
File path: ${path}
File type: ${ext}

Nearby context: ${siblings}

Part of the file with line numbers ("N| code") — lines ${a + 1} to ${b}:
${numbered}

Explain lines ${a + 1} to ${b} of this file, grouped into logical modules. Return JSON with EXACTLY this shape:
{
  "groups": [
    {
      "from": ${a + 1},
      "to": ${a + 3},
      "title": "short heading, e.g. 'Imports', 'Function parseConfig', 'Class Button'",
      "summary": "1-2 sentences: what this block is for",
      "lines": [
        { "line": ${a + 1}, "explain": "what this exact line does and why" }
      ]
    }
  ]
}

Rules:
- Groups must cover ALL lines ${a + 1}-${b}, in order, with no gaps or overlaps.
- Every line number in the range must have an entry in "lines".
- For blank lines, braces-only or trivial lines, use a very short explanation like "blank separator line".
- Keep each line explanation under 20 words unless the line is tricky.
- Group titles should name real identifiers (function/class names) when present.
- Plain text, beginner-friendly, concrete.`;
      };

      const runChunk = async (a: number, b: number): Promise<LineGroup[]> => {
        const r = await completeJSON<{ groups: LineGroup[] }>(system, chunkPrompt(a, b), { retries: 1 });
        return (r.groups ?? [])
          .map((g) => ({
            ...g,
            from: Math.max(a + 1, Math.min(b, Math.round(g.from))),
            to: Math.max(a + 1, Math.min(b, Math.round(g.to))),
            lines: (g.lines ?? []).filter((l) => l.line >= a + 1 && l.line <= b),
          }))
          .filter((g) => g.lines.length > 0 || g.from <= g.to);
      };

      // run chunks with gentle concurrency (2) to avoid 429 rate-limit bursts
      const results: LineGroup[] = [];
      const queue = [...ranges];
      const workers = Array.from({ length: Math.min(2, queue.length) }, async () => {
        while (queue.length) {
          const [a, b] = queue.shift()!;
          const gs = await runChunk(a, b);
          results.push(...gs);
        }
      });
      await Promise.all(workers);
      results.sort((x, y) => x.from - y.from);
      const data = { groups: results };
      await setCached(projectId, cacheKey, data);
      return Response.json({ data });
    }
  } catch (e) {
    console.error("explain failed", e);
    return Response.json({ error: "The AI could not explain this file. Try again." }, { status: 500 });
  }
}

function siblingsContext(tree: import("@/lib/types").TreeNode, path: string): string {
  const segs = path.split("/");
  const dirPath = segs.slice(0, -1).join("/");
  let dir: import("@/lib/types").TreeNode | null = tree;
  if (dirPath) dir = findNode(tree, dirPath);
  if (!dir || !dir.children) return "root folder";
  const list = dir.children
    .slice(0, 24)
    .map((c) => (c.type === "dir" ? `${c.name}/` : c.name))
    .join(", ");
  const parentSeg = segs.length > 1 ? `This file sits in the folder "${dirPath}". ` : "This file sits in the project root. ";
  return `${parentSeg}Its siblings are: ${list}`;
}
