import { NextRequest } from "next/server";
import { getMeta, readProjectFile } from "@/lib/store";
import { findNode, outlineForAI } from "@/lib/parse";
import { complete, type ChatMessage } from "@/lib/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MAX_CONTENT = 20 * 1024;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const projectId: string = body.projectId;
    const path: string | undefined = body.path;
    const question: string = body.question;
    const lineRange: [number, number] | undefined = body.lineRange;
    const history: ChatMessage[] = Array.isArray(body.history) ? body.history.slice(-8) : [];
    if (!projectId || !question || question.trim().length === 0) {
      return Response.json({ error: "Bad request" }, { status: 400 });
    }

    const meta = await getMeta(projectId);
    if (!meta) return Response.json({ error: "Project not found" }, { status: 404 });

    let contextBlock = "";
    if (path) {
      const node = findNode(meta.tree, path);
      if (node && node.type === "file" && node.hasContent) {
        let content = (await readProjectFile(projectId, path)) ?? "";
        let note = "";
        const lines = content.split("\n");
        if (content.length > MAX_CONTENT) {
          content = content.slice(0, MAX_CONTENT);
          note = ` (first ${content.split("\n").length} of ${lines.length} lines)`;
        }
        contextBlock = `\n\nThe user is currently looking at this file:
Path: ${path}
Language: ${node.ext ?? "text"}${note}

\`\`\`
${content}
\`\`\``;
        if (lineRange && Array.isArray(lineRange) && lineRange.length === 2) {
          const [a, b] = [Math.max(1, lineRange[0]), Math.max(1, lineRange[1])];
          const selected = lines
            .slice(a - 1, b)
            .map((l, i) => `${a + i}| ${l}`)
            .join("\n");
          contextBlock += `\n\nThe user selected lines ${a}-${b} of that file:
${selected}`;
        }
      }
    } else {
      // Project-wide chat: include package.json and README if available
      const extras: string[] = [];
      for (const p of ["package.json", meta.readmePath].filter(Boolean) as string[]) {
        const node = findNode(meta.tree, p);
        if (node && node.type === "file" && node.hasContent) {
          const txt = await readProjectFile(projectId, p);
          if (txt) extras.push(`--- ${p} ---\n${txt.slice(0, 4000)}`);
        }
      }
      if (extras.length > 0) {
        contextBlock = `\n\nKey project files:\n${extras.join("\n\n")}`;
      }
    }

    const system = `You are CodeTown's AI pair programmer — a senior engineer answering questions about a user's codebase.
Project: ${meta.name}
Project file outline:
${outlineForAI(meta.tree, 180)}${contextBlock}

Rules:
- Reply in EXACTLY the same language as the user's latest question (if the question is English, reply in English; if Hindi, reply in Hindi; and so on).
- Be concrete: quote real identifiers, file paths and line numbers from the context when relevant.
- Be concise but thorough. Use short paragraphs and markdown (## headings, **bold**, \`inline code\`, bullet lists) when it helps.
- If the answer is about a concept (e.g. "what is an async function"), explain it generally first, then show how it applies in THIS file/project.
- If something is not in the provided context, say what you can infer and what is uncertain. Never invent file paths or code that was not provided.`;

    const answer = await complete(system, question, history);
    return Response.json({ answer });
  } catch (e) {
    console.error("chat failed", e);
    return Response.json({ error: "The AI is not responding right now. Try again." }, { status: 500 });
  }
}
