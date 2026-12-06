// File-extension metadata shared by client and server: colors, prism languages,
// friendly category labels. No server-only imports allowed here.

export const EXT_COLORS: Record<string, string> = {
  ts: "#3b82f6",
  tsx: "#38bdf8",
  js: "#facc15",
  jsx: "#fbbf24",
  mjs: "#facc15",
  cjs: "#facc15",
  py: "#22c55e",
  css: "#a855f7",
  scss: "#c026d3",
  less: "#bf4080",
  html: "#ea580c",
  htm: "#ea580c",
  json: "#f59e0b",
  md: "#2dd4bf",
  mdx: "#2dd4bf",
  txt: "#94a3b8",
  yml: "#94a3b8",
  yaml: "#94a3b8",
  toml: "#94a3b8",
  ini: "#94a3b8",
  env: "#94a3b8",
  sql: "#9333ea",
  sh: "#84cc16",
  bash: "#84cc16",
  go: "#0891b2",
  rs: "#fb7185",
  java: "#dc2626",
  c: "#64748b",
  h: "#64748b",
  cpp: "#7dd3fc",
  hpp: "#7dd3fc",
  cs: "#818cf8",
  php: "#7c3aed",
  rb: "#e11d48",
  vue: "#059669",
  svelte: "#ef4444",
  swift: "#fb923c",
  kt: "#b45309",
  dart: "#0284c7",
  lock: "#a1a1aa",
};

export const OTHER_COLOR = "#a1a1aa";

export function colorForExt(ext?: string): string {
  if (!ext) return OTHER_COLOR;
  return EXT_COLORS[ext] ?? OTHER_COLOR;
}

// prismjs language ids
const EXT_LANG: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  css: "css",
  scss: "scss",
  less: "less",
  json: "json",
  md: "markdown",
  mdx: "markdown",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  sh: "bash",
  bash: "bash",
  html: "markup",
  htm: "markup",
  xml: "markup",
  svg: "markup",
  vue: "markup",
  java: "java",
  go: "go",
  rs: "rust",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  swift: "cike",
  kt: "clike",
  dart: "clike",
  toml: "ini",
  ini: "ini",
  graphql: "graphql",
  gql: "graphql",
};

export function langForExt(ext?: string): string | null {
  if (!ext) return null;
  return EXT_LANG[ext] ?? null;
}

export function categoryForExt(ext?: string): string {
  switch (ext) {
    case "ts":
    case "tsx":
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "JavaScript/TypeScript";
    case "py":
      return "Python";
    case "css":
    case "scss":
    case "less":
      return "Styles";
    case "html":
    case "htm":
      return "Markup";
    case "json":
      return "Config/JSON";
    case "md":
    case "mdx":
      return "Docs";
    case "sql":
      return "Database";
    case "go":
      return "Go";
    case "rs":
      return "Rust";
    case "java":
      return "Java";
    case "c":
    case "h":
    case "cpp":
    case "hpp":
      return "C/C++";
    case "cs":
      return "C#";
    case "php":
      return "PHP";
    case "rb":
      return "Ruby";
    case "vue":
    case "svelte":
      return "Frontend framework";
    default:
      return "Other";
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
