import type { TechItem, TreeNode } from "./types";

// ---------------------------------------------------------------------------
// Filtering rules shared by the upload + github importers
// ---------------------------------------------------------------------------

export const SKIP_DIRS = new Set([
  "node_modules", ".git", ".svn", ".hg", ".next", ".nuxt", "dist", "build",
  "out", "coverage", ".turbo", ".yarn", ".cache", ".idea", ".vscode",
  "__pycache__", ".venv", "venv", "env", "target", ".gradle", ".expo",
  ".terraform", "Pods", "bower_components", ".pytest_cache", ".mypy_cache",
  ".ruff_cache", "site-packages", ".angular", ".svelte-kit", "vendor",
]);

const BINARY_EXT = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "tiff", "avif", "otf",
  "woff", "woff2", "ttf", "eot", "zip", "tar", "gz", "rar", "7z", "bz2",
  "mp3", "mp4", "wav", "ogg", "mov", "avi", "webm", "pdf", "psd", "ai",
  "sketch", "exe", "dll", "so", "bin", "dat", "jar", "wasm", "class", "db",
  "sqlite", "sqlite3", "pyc", "o", "a", "dylib", "img", "iso", "deb", "rpm",
  "apk", "ipa", "woff3", "cur", "ani", "bak", "tflite", "onnx", "pt", "pkl",
]);

const LOCK_FILES = new Set([
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb",
  "composer.lock", "poetry.lock", "Pipfile.lock", "Cargo.lock", "go.sum",
  "Gemfile.lock", "packages.lock.json",
]);

export const LIMITS = {
  maxFiles: 3000, // total files kept in the tree
  maxDirs: 600,
  maxFileBytes: 256 * 1024, // store content up to this size
  maxTreeFileBytes: 1024 * 1024, // keep in tree (no content) up to this size
  maxUploadBytes: 80 * 1024 * 1024,
  maxZipBytes: 80 * 1024 * 1024,
};

export interface IncomingFile {
  path: string; // sanitized relative path, always with forward slashes
  size: number;
  content?: Buffer; // text content if it should be stored
  hasContent: boolean;
}

export function sanitizeRelPath(raw: string): string | null {
  if (!raw) return null;
  let p = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  const segs: string[] = [];
  for (const seg of p.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") return null; // path traversal attempt
    if (seg.startsWith("__MACOSX")) return null;
    segs.push(seg);
  }
  if (!segs.length) return null;
  return segs.join("/");
}

/** Decide what to do with one incoming file; returns null to drop it. */
export function classifyFile(
  relPath: string,
  size: number,
  buf: Buffer | null
): { keep: boolean; hasContent: boolean } {
  const name = relPath.split("/").pop() ?? relPath;
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (name.startsWith(".DS_Store") || name === "Thumbs.db") return { keep: false, hasContent: false };
  if (ext && BINARY_EXT.has(ext)) return { keep: false, hasContent: false };
  if (LOCK_FILES.has(name)) return { keep: false, hasContent: false };
  if (name.endsWith(".min.js") || name.endsWith(".min.css")) return { keep: false, hasContent: false };
  if (size > LIMITS.maxTreeFileBytes) return { keep: false, hasContent: false };
  if (size === 0) return { keep: true, hasContent: false };
  if (size > LIMITS.maxFileBytes) return { keep: true, hasContent: false };
  if (!buf) return { keep: true, hasContent: false };
  // null-byte sniff: binaries without an extension
  const sniffLen = Math.min(buf.length, 1024);
  for (let i = 0; i < sniffLen; i++) {
    if (buf[i] === 0) return { keep: false, hasContent: false };
  }
  return { keep: true, hasContent: true };
}

export function shouldSkipDirSegments(relPath: string): boolean {
  const segs = relPath.split("/");
  for (const seg of segs) {
    if (SKIP_DIRS.has(seg)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Tree building
// ---------------------------------------------------------------------------

export function buildTree(name: string, files: IncomingFile[]): TreeNode {
  const root: TreeNode = { name, path: "", type: "dir", size: 0, children: [] };
  const dirIndex = new Map<string, TreeNode>([["", root]]);

  const ensureDir = (dirPath: string): TreeNode => {
    const existing = dirIndex.get(dirPath);
    if (existing) return existing;
    const segs = dirPath.split("/");
    const name2 = segs[segs.length - 1];
    const parentPath = segs.slice(0, -1).join("/");
    const parent = ensureDir(parentPath);
    const node: TreeNode = {
      name: name2,
      path: dirPath,
      type: "dir",
      size: 0,
      children: [],
    };
    parent.children!.push(node);
    dirIndex.set(dirPath, node);
    return node;
  };

  for (const f of files) {
    const segs = f.path.split("/");
    const fileName = segs[segs.length - 1];
    const dirPath = segs.slice(0, -1).join("/");
    const parent = ensureDir(dirPath);
    const ext = fileName.includes(".") ? fileName.split(".").pop()!.toLowerCase() : undefined;
    parent.children!.push({
      name: fileName,
      path: f.path,
      type: "file",
      size: f.size,
      ext,
      hasContent: f.hasContent,
    });
  }
  sortTree(root);
  return root;
}

export function sortTree(node: TreeNode) {
  if (!node.children) return;
  node.children.sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true });
  });
  for (const c of node.children) sortTree(c);
}

export function walkTree(node: TreeNode, fn: (n: TreeNode) => void) {
  fn(node);
  if (node.children) for (const c of node.children) walkTree(c, fn);
}

export function computeStats(root: TreeNode): {
  files: number;
  folders: number;
  byExt: Record<string, number>;
  languages: string[];
  storedBytes: number;
} {
  let files = 0;
  let folders = 0;
  let storedBytes = 0;
  const byExt: Record<string, number> = {};
  walkTree(root, (n) => {
    if (n.type === "file") {
      files++;
      storedBytes += n.size;
      const e = n.ext ?? "other";
      byExt[e] = (byExt[e] ?? 0) + 1;
    } else {
      folders++;
    }
  });
  const languages = Object.entries(byExt)
    .filter(([e]) => e !== "other")
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([e]) => e);
  return { files, folders: Math.max(0, folders - 1), byExt, languages, storedBytes };
}

// ---------------------------------------------------------------------------
// Tech stack detection (heuristic, refined later by AI)
// ---------------------------------------------------------------------------

interface KnownTech {
  match: RegExp;
  name: string;
  category: string;
}

const KNOWN_NPM: KnownTech[] = [
  { match: /^react$/, name: "React", category: "UI library" },
  { match: /^react-dom$/, name: "React DOM", category: "UI library" },
  { match: /^next$/, name: "Next.js", category: "Framework" },
  { match: /^vue$/, name: "Vue", category: "UI library" },
  { match: /^nuxt$/, name: "Nuxt", category: "Framework" },
  { match: /^angular/, name: "Angular", category: "Framework" },
  { match: /^svelte$/, name: "Svelte", category: "UI library" },
  { match: /^express$/, name: "Express", category: "Backend framework" },
  { match: /^fastify$/, name: "Fastify", category: "Backend framework" },
  { match: /^koa$/, name: "Koa", category: "Backend framework" },
  { match: /^typescript$/, name: "TypeScript", category: "Language" },
  { match: /^tailwindcss$/, name: "Tailwind CSS", category: "Styling" },
  { match: /^sass$|^node-sass$/, name: "Sass", category: "Styling" },
  { match: /^prisma$/, name: "Prisma ORM", category: "Database" },
  { match: /^mongoose$/, name: "Mongoose", category: "Database" },
  { match: /^mongodb$/, name: "MongoDB driver", category: "Database" },
  { match: /^pg$|^postgres$/, name: "PostgreSQL", category: "Database" },
  { match: /^mysql/, name: "MySQL", category: "Database" },
  { match: /^sqlite/, name: "SQLite", category: "Database" },
  { match: /^redis/, name: "Redis", category: "Database" },
  { match: /^sequelize$/, name: "Sequelize", category: "Database" },
  { match: /^typeorm$/, name: "TypeORM", category: "Database" },
  { match: /^vite$/, name: "Vite", category: "Build tool" },
  { match: /^webpack$/, name: "Webpack", category: "Build tool" },
  { match: /^jest$|^vitest$|^mocha$/, name: "Testing", category: "Testing" },
  { match: /^playwright/, name: "Playwright", category: "Testing" },
  { match: /^cypress$/, name: "Cypress", category: "Testing" },
  { match: /^eslint$/, name: "ESLint", category: "Tooling" },
  { match: /^socket\.io$/, name: "Socket.IO", category: "Realtime" },
  { match: /^axios$/, name: "Axios", category: "HTTP client" },
  { match: /^three$/, name: "three.js", category: "3D graphics" },
  { match: /^d3/, name: "D3", category: "Data visualization" },
  { match: /^zod$/, name: "Zod", category: "Validation" },
  { match: /^redux|zustand|@reduxjs/, name: "State management", category: "State" },
  { match: /^graphql$/, name: "GraphQL", category: "API" },
  { match: /^apollo/, name: "Apollo", category: "API" },
  { match: /^express$/, name: "Express", category: "Backend" },
  { match: /^husky$/, name: "Husky", category: "Tooling" },
  { match: /^turbo$/, name: "Turborepo", category: "Monorepo" },
  { match: /^nestjs|@nestjs/, name: "NestJS", category: "Backend framework" },
  { match: /^electron$/, name: "Electron", category: "Desktop" },
  { match: /^framer-motion$/, name: "Framer Motion", category: "Animation" },
  { match: /^openai$/, name: "OpenAI SDK", category: "AI" },
  { match: /^jsonwebtoken$|^bcrypt/, name: "Auth", category: "Security" },
  { match: /^dotenv$/, name: "dotenv", category: "Tooling" },
  { match: /^commander$|^yargs$|^inquirer$/, name: "CLI toolkit", category: "CLI" },
  { match: /^@aws-sdk/, name: "AWS SDK", category: "Cloud" },
  { match: /^stripe$/, name: "Stripe", category: "Payments" },
];

export function detectTech(
  tree: TreeNode,
  readText: (path: string) => string | null
): TechItem[] {
  const found: TechItem[] = [];
  const seen = new Set<string>();
  const add = (name: string, category: string, source: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    found.push({ name, category, source });
  };

  const files = new Map<string, TreeNode>();
  walkTree(tree, (n) => {
    if (n.type === "file") files.set(n.path, n);
  });

  // package.json
  const pkgNode = files.get("package.json");
  if (pkgNode) {
    const txt = readText("package.json");
    if (txt) {
      try {
        const pkg = JSON.parse(txt);
        const deps: string[] = [
          ...Object.keys(pkg.dependencies ?? {}),
          ...Object.keys(pkg.devDependencies ?? {}),
        ];
        for (const dep of deps) {
          for (const k of KNOWN_NPM) {
            if (k.match.test(dep)) {
              add(k.name, k.category, `package.json (${dep})`);
              break;
            }
          }
        }
        for (const script of Object.keys(pkg.scripts ?? {})) {
          if (script === "build" || script === "dev" || script === "start") continue;
        }
      } catch {
        /* ignore malformed package.json */
      }
    }
  }

  // other manifests
  const checks: Array<[RegExp, string, string, string]> = [
    [/^requirements\.txt$|^pyproject\.toml$|^Pipfile$/, "Detect from contents", "manifest", ""],
  ];
  void checks;

  const readLines = (path: string): string[] => {
    const t = readText(path);
    return t ? t.split("\n") : [];
  };

  const reqNode = files.get("requirements.txt") ?? files.get("pyproject.toml");
  if (reqNode) {
    const lines = readLines(reqNode.path);
    const pyKnown: Array<[RegExp, string, string]> = [
      [/^(django)/, "Django", "Backend framework"],
      [/^(flask)/, "Flask", "Backend framework"],
      [/^(fastapi)/, "FastAPI", "Backend framework"],
      [/^(numpy)/, "NumPy", "Data"],
      [/^(pandas)/, "pandas", "Data"],
      [/^(torch$|^torchvision)/, "PyTorch", "AI"],
      [/^(tensorflow)/, "TensorFlow", "AI"],
      [/^(scikit-learn)/, "scikit-learn", "AI"],
      [/^(requests)/, "requests", "HTTP client"],
      [/^(sqlalchemy)/, "SQLAlchemy", "Database"],
      [/^(uvicorn|gunicorn)/, "ASGI/WSGI server", "Server"],
    ];
    for (const line of lines) {
      const m = line.trim().match(/^([A-Za-z0-9_.\-\[\]]+)/);
      if (!m) continue;
      for (const [re, name, cat] of pyKnown) {
        if (re.test(m[1])) add(name, cat, reqNode.path);
      }
    }
  }

  const byName = (re: RegExp): TreeNode | undefined => {
    for (const [p, n] of files) if (re.test(n.name)) return n;
    return undefined;
  };

  const docker = byName(/^Dockerfile$/);
  if (docker) add("Docker", "Containers", docker.path);
  const compose = byName(/^docker-compose(\..*)?\.ya?ml$/);
  if (compose) add("Docker Compose", "Containers", compose.path);
  const goMod = files.get("go.mod");
  if (goMod) add("Go modules", "Language tooling", "go.mod");
  const cargo = files.get("Cargo.toml");
  if (cargo) add("Rust / Cargo", "Language tooling", "Cargo.toml");
  const pom = byName(/^pom\.xml$/);
  if (pom) add("Java / Maven", "Language tooling", pom.path);
  const gemfile = byName(/^Gemfile$/);
  if (gemfile) add("Ruby / Bundler", "Language tooling", "Gemfile");
  const composer = byName(/^composer\.json$/);
  if (composer) add("PHP / Composer", "Language tooling", composer.path);
  const gradle = byName(/^build\.gradle(\.kts)?$/);
  if (gradle) add("Gradle", "Build tool", gradle.path);
  const pubspec = byName(/^pubspec\.yaml$/);
  if (pubspec) add("Flutter / Dart", "Framework", pubspec.path);
  const csproj = byName(/\.(csproj|sln)$/);
  if (csproj) add("C# / .NET", "Framework", csproj.path);

  // workflows
  let hasWorkflows = false;
  for (const p of files.keys()) if (p.startsWith(".github/workflows/")) hasWorkflows = true;
  if (hasWorkflows) add("GitHub Actions", "CI/CD", ".github/workflows");

  // language stats
  const { byExt } = computeStats(tree);
  if ((byExt.py ?? 0) > 0) add("Python", "Language", "file stats");
  if ((byExt.go ?? 0) > 0) add("Go", "Language", "file stats");
  if ((byExt.rs ?? 0) > 0) add("Rust", "Language", "file stats");
  if ((byExt.java ?? 0) > 0) add("Java", "Language", "file stats");
  if ((byExt.php ?? 0) > 0) add("PHP", "Language", "file stats");
  if ((byExt.rb ?? 0) > 0) add("Ruby", "Language", "file stats");
  if ((byExt.cs ?? 0) > 0) add("C#", "Language", "file stats");
  if ((byExt.dart ?? 0) > 0) add("Dart", "Language", "file stats");
  if ((byExt.vue ?? 0) > 0) add("Vue", "UI library", "file stats");
  if ((byExt.svelte ?? 0) > 0) add("Svelte", "UI library", "file stats");

  return found.slice(0, 18);
}

// ---------------------------------------------------------------------------
// Helpers for AI prompts
// ---------------------------------------------------------------------------

/** Compact file listing used as AI context. */
export function outlineForAI(tree: TreeNode, maxEntries = 240): string {
  const lines: string[] = [];
  let count = 0;
  let truncated = false;

  const walk = (node: TreeNode, depth: number) => {
    if (count >= maxEntries) {
      truncated = true;
      return;
    }
    for (const c of node.children ?? []) {
      if (count >= maxEntries) {
        truncated = true;
        break;
      }
      count++;
      const pad = "  ".repeat(depth);
      if (c.type === "dir") {
        const n = countFiles(c);
        lines.push(`${pad}${c.name}/ (${n} files)`);
        walk(c, depth + 1);
      } else {
        lines.push(`${pad}${c.name}`);
      }
    }
  };
  walk(tree, 0);
  const out = lines.join("\n");
  return truncated ? `${out}\n… (${countFiles(tree) - count} more entries hidden)` : out;
}

export function countFiles(node: TreeNode): number {
  let n = 0;
  walkTree(node, (c) => {
    if (c.type === "file") n++;
  });
  return n;
}

export function findNode(tree: TreeNode, path: string): TreeNode | null {
  if (tree.path === path) return tree;
  let res: TreeNode | null = null;
  walkTree(tree, (n) => {
    if (!res && n.path === path) res = n;
  });
  return res;
}

/** Rough import/export extraction used as hints for the AI. */
export function extractCodeHints(content: string, filePath: string): {
  imports: { from: string; names: string }[];
  exports: string[];
} {
  const imports: { from: string; names: string }[] = [];
  const exports: string[] = [];
  const seenImports = new Set<string>();

  // esm: import X, { a as b } from 'mod'
  const esm = /import\s+([^'";]+?)\s+from\s+['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = esm.exec(content))) {
    if (!seenImports.has(m[2])) {
      seenImports.add(m[2]);
      imports.push({ from: m[2], names: m[1].replace(/\s+/g, " ").trim().slice(0, 120) });
    }
  }
  // side-effect / dynamic imports
  const dyn = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = dyn.exec(content))) {
    if (!seenImports.has(m[1])) {
      seenImports.add(m[1]);
      imports.push({ from: m[1], names: "(dynamic import)" });
    }
  }
  // commonjs
  const cjs = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = cjs.exec(content))) {
    if (!seenImports.has(m[1])) {
      seenImports.add(m[1]);
      imports.push({ from: m[1], names: "(require)" });
    }
  }
  // python
  const pyFrom = /^\s*from\s+([.\w]+)\s+import\s+(.+)$/gm;
  while ((m = pyFrom.exec(content))) {
    if (!seenImports.has(m[1])) {
      seenImports.add(m[1]);
      imports.push({ from: m[1], names: m[2].trim().slice(0, 120) });
    }
  }
  const pyImp = /^\s*import\s+([.\w]+(?:\s*,\s*[.\w]+)*)\s*$/gm;
  while ((m = pyImp.exec(content))) {
    for (const mod of m[1].split(",")) {
      const mod2 = mod.trim();
      if (mod2 && !seenImports.has(mod2)) {
        seenImports.add(mod2);
        imports.push({ from: mod2, names: "(python import)" });
      }
    }
  }

  // exports
  if (/export\s+default\s/.test(content)) exports.push("default export");
  const named = /export\s+(?:async\s+)?(?:function|class|const|let|var|type|interface|enum)\s+(\w+)/g;
  while ((m = named.exec(content))) exports.push(m[1]);
  const braces = /export\s*\{([^}]+)\}/g;
  while ((m = braces.exec(content))) {
    for (const part of m[1].split(",")) {
      const name = part.split(" as ").pop()?.trim();
      if (name) exports.push(name);
    }
  }
  const pyDef = /^(\s*)def\s+(\w+)/gm;
  while ((m = pyDef.exec(content))) {
    if (m[1].length === 0) exports.push(m[2]);
  }
  const pyClass = /^class\s+(\w+)/gm;
  while ((m = pyClass.exec(content))) exports.push(m[1]);

  void filePath;
  return { imports: imports.slice(0, 30), exports: [...new Set(exports)].slice(0, 30) };
}
