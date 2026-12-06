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

    const cacheKey = `project:${section}`;
    const refresh = !!body.refresh;
    const cached = refresh ? null : await getCached(projectId, cacheKey);
    if (cached) return Response.json({ data: cached, cached: true });

    const outline = outlineForAI(meta.tree, 260);
    const pkgJson = await safeRead(meta, projectId, "package.json", 5000);
    const readme = meta.readmePath ? await safeRead(meta, projectId, meta.readmePath, 6000) : "";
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
        ask: "a Data Flow Diagram (level 0/1 mixed)",
        extra: "Show external entities (users/services) as rectangles, processes as rounded rectangles, data stores as [()]-shaped nodes with names like \"DB: items\", and data flows as labeled arrows. Wrap the internal processes in a subgraph written as subgraph S1[\"System\"] … end — do NOT add a separate node for the system boundary.",
      },
      usecase: {
        ask: "a Use Case diagram",
        extra: "Show actors as plain rectangles labeled e.g. \"Actor: User\" on the left, and use cases as rounded/stadium nodes grouped inside a subgraph labeled with the system name. Connect actors to the use cases they trigger with edges. Keep it to the main functional use cases.",
      },
      component: {
        ask: "a Component / Module diagram",
        extra: "Group the code into its real modules/layers (name them after actual folders like \"src/components\", \"src/app/api\", \"services\", \"models\") as subgraphs, with boxes per major component and arrows showing how one layer depends on or calls another.",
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

Draw ${spec.ask} for this project as Mermaid flowchart code.
Rules:
- Use ONLY: flowchart, subgraph, node definitions, -- arrows, and quoted labels. Node ids must be simple (n1, n2... or short letters).
- ${spec.extra}
- Maximum 16 visible nodes. Merge minor files; do not include every file.
- Every label must be short (max ~5 words) and quoted with double quotes.
- Example node syntax: n1["User"] or n2("Process order") or n3[("DB: orders")].
Return JSON with EXACTLY this shape:
{
  "mermaid": "flowchart LR\\n  n1[\\"User\\"] --> n2(\\"Process order\\")",
  "explanation": "3-6 sentences walking through the diagram: what each part is and how data/control flows"
}`;
    const data = await completeJSON<DiagramData>(system, user);
    // basic sanity check
    if (!data.mermaid || typeof data.mermaid !== "string" || !/flowchart|graph/i.test(data.mermaid)) {
      throw new Error("bad mermaid");
    }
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
