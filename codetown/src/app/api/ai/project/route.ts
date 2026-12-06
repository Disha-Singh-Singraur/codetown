import { NextRequest } from "next/server";
import { getMeta, readProjectFile, getCached, setCached } from "@/lib/store";
import { countFiles, outlineForAI, walkTree } from "@/lib/parse";
import { completeJSON } from "@/lib/ai";
import type { ProjectMeta, TreeNode } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

interface OverviewData {
  whatItIs: string;
  purpose: string;
  howToRun: string[];
  howToUse: string[];
  structureInsight: string;
  highlights: string[];
}

interface TechData {
  items: { name: string; category: string; role: string; whyHere: string; detail: string }[];
}

interface DiagramData {
  mermaid: string;
  explanation: string;
}

const SECTIONS = ["overview", "tech", "dfd", "usecase", "component"] as const;
type Section = (typeof SECTIONS)[number];

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const projectId: string = body.projectId;
    const section: Section = body.section;
    if (!projectId || !SECTIONS.includes(section)) {
      return Response.json({ error: "Bad request" }, { status: 400 });
    }
    const meta = await getMeta(projectId);
    if (!meta) return Response.json({ error: "Project not found" }, { status: 404 });

    const cacheKey = `project:v2:${section}`;
    const refresh = !!body.refresh;
    const cached = refresh ? null : await getCached(projectId, cacheKey);
    if (cached) return Response.json({ data: cached, cached: true });

    const outline = outlineForAI(meta.tree, 260);
    const pkgJson = await safeRead(meta, projectId, "package.json", 5000);
    const readme = meta.readmePath ? await safeRead(meta, projectId, meta.readmePath, 6000) : "";
    const entrySnippets = await readEntryFiles(meta, projectId, 4500);
    const detectedTech = meta.tech.map((t) => `${t.name} (${t.category}, detected from ${t.source})`).join("; ");

    const system =
      "You are a senior software architect explaining a real codebase. Be accurate, concrete, and reference real file and folder names from the provided structure. Respond with ONLY valid JSON — no markdown fences, no extra text.";

    if (section === "overview") {
      const user = `Project name: ${meta.name}
File outline (${countFiles(meta.tree)} files):
${outline}

package.json (if any):
${pkgJson || "(none found)"}

README excerpt (if any):
${readme ? readme.slice(0, 6000) : "(none found)"}

Give an overview of this project. Return JSON with EXACTLY this shape:
{
  "whatItIs": "2-4 sentences: what this project is and does, based on the real files",
  "purpose": "1-3 sentences: who this project is for and what problem it solves",
  "howToRun": ["step 1 ...", "step 2 ..."],
  "howToUse": ["after it runs, how you use it / what you can do with it"],
  "structureInsight": "2-3 sentences about how the code is organized (main folders and what they contain)",
  "highlights": ["interesting detail about this codebase, e.g. notable files, patterns or tech"]
}
howToRun should be concrete install/run steps inferred from package.json scripts, manifest files or language conventions (e.g. "npm install", "npm run dev", "python app.py"). If nothing can be inferred, give the most likely steps for its language and say they are a best guess. All strings plain text.`;
      const data = await completeJSON<OverviewData>(system, user);
      await setCached(projectId, cacheKey, data);
      return Response.json({ data });
    }

    if (section === "tech") {
      const user = `Project name: ${meta.name}
File outline:
${outline}

package.json (if any):
${pkgJson || "(none found)"}

Heuristically detected technologies:
${detectedTech || "(nothing detected)"}

List the technologies used in this project. Return JSON with EXACTLY this shape:
{
  "items": [
    {
      "name": "e.g. JavaScript, React, Express, MongoDB, Tailwind CSS, Python, Django, Docker",
      "category": "language / framework / library / database / build tool / styling / testing / deployment",
      "role": "one sentence: what this technology is",
      "whyHere": "1-3 sentences: why THIS project uses it — what specific part of the codebase relies on it (name real files/folders)",
      "detail": "one extra insight: version if visible, how heavily it is used, or how it connects to other parts"
    }
  ]
}
Rules: 5-14 items, most important first. MUST include every detected technology above (skip generic noise). You may add 1-3 important ones the detector missed if you can see clear evidence in the file outline or package.json. Plain text strings only.`;
      const data = await completeJSON<TechData>(system, user);
      await setCached(projectId, cacheKey, data);
      return Response.json({ data });
    }

    // diagram sections
    const diagramSpec: Record<string, { ask: string; extra: string }> = {
      dfd: {
        ask: "a clear Data Flow Diagram showing the real data transformation pipeline",
        extra:
          "Use flowchart TD (top-down so it fits a side panel). Show External Input at the top, then the real processing stages inside subgraph S1[\"System Processing\"] ... end (e.g. validation, transformation steps, helper lookups — name the actual operations from the code, not just filenames), any data stores as [(\"Store: name\")], and External Output at the bottom. Avoid backward loops to the top node; flow cleanly top-to-bottom.",
      },
      usecase: {
        ask: "a clear Use Case diagram",
        extra:
          "Use flowchart LR. Put 1-2 actors on the left (e.g. a1[\"Developer\"]) connected to 4-7 distinct, high-level user goals inside subgraph S1[\"System Capabilities\"] ... end. Every node inside S1 must be a user-facing capability (not internal code steps) and connected from an actor.",
      },
      component: {
        ask: "a Component / Module Architecture diagram",
        extra:
          "Use flowchart TD. Group real project files/folders and external dependencies into logical subgraphs (e.g. Core Logic, Configuration / Types, External Dependencies, Tests / CI). Label every arrow with the specific relationship (e.g. imports, type-checks, tests, configures) instead of generic 'uses'.",
      },
    };
    const spec = diagramSpec[section];
    const user = `Project name: ${meta.name}
File outline:
${outline}

package.json (if any):
${pkgJson || "(none found)"}

README excerpt (if any):
${readme ? readme.slice(0, 4000) : "(none found)"}

Key source files excerpt:
${entrySnippets || "(none)"}

Draw ${spec.ask} for this project as Mermaid flowchart code.
Rules:
- Use ONLY: flowchart, subgraph, node definitions, --> arrows, and quoted node labels. Node ids must be simple (n1, n2... or short letters).
- For edge labels, write -->|short label| with NO quotes or spaces inside the pipes.
- ${spec.extra}
- Keep between 6 and 14 nodes so it is informative but uncluttered.
- Every node label must be concise (max ~5 words) and quoted with double quotes.
- Example node syntax: n1["User"] or n2("Process order") or n3[("DB: orders")].
Return JSON with EXACTLY this shape:
{
  "mermaid": "flowchart TD\\n  n1[\\"User\\"] -->|sends input| n2(\\"Process order\\")",
  "explanation": "3-6 sentences walking through the diagram: what each part is and how data/control flows"
}`;
    const data = await completeJSON<DiagramData>(system, user);
    // basic sanity check & sanitize edge labels (Mermaid rejects | "label" |)
    if (!data.mermaid || typeof data.mermaid !== "string" || !/flowchart|graph/i.test(data.mermaid)) {
      throw new Error("bad mermaid");
    }
    data.mermaid = data.mermaid
      .replace(/\|\s*"([^"]*)"\s*\|/g, "|$1|")
      .replace(/\|\s+([^|\n]+?)\s+\|/g, "|$1|");
    await setCached(projectId, cacheKey, data);
    return Response.json({ data });
  } catch (e) {
    console.error("project section failed", e);
    return Response.json({ error: "The AI could not build this section. Try again." }, { status: 500 });
  }
}

async function safeRead(
  meta: ProjectMeta,
  projectId: string,
  path: string,
  cap: number
): Promise<string> {
  let node: TreeNode | null = null;
  walkTree(meta.tree, (n) => {
    if (!node && n.path === path && n.type === "file") node = n;
  });
  if (!node) return "";
  const content = await readProjectFile(projectId, path);
  if (!content) return "";
  return content.slice(0, cap);
}

async function readEntryFiles(
  meta: ProjectMeta,
  projectId: string,
  budget: number
): Promise<string> {
  const candidates: TreeNode[] = [];
  walkTree(meta.tree, (n) => {
    if (
      n.type === "file" &&
      n.hasContent &&
      /\.(ts|tsx|js|jsx|py|go|rs|java)$/i.test(n.name) &&
      !/test|spec|\.d\.ts$/i.test(n.name)
    ) {
      candidates.push(n);
    }
  });
  // Prefer shallow entry-like files first
  candidates.sort((a, b) => {
    const da = a.path.split("/").length;
    const db = b.path.split("/").length;
    if (da !== db) return da - db;
    return b.size - a.size;
  });

  let out = "";
  for (const c of candidates.slice(0, 3)) {
    if (out.length >= budget) break;
    const content = await readProjectFile(projectId, c.path);
    if (!content) continue;
    const slice = content.slice(0, Math.min(2000, budget - out.length));
    out += `\n--- ${c.path} ---\n${slice}\n`;
  }
  return out;
}
