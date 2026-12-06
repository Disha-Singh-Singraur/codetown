// Shared data types used by both server and client code.

export interface TreeNode {
  name: string;
  path: string; // relative path from project root, e.g. "src/app/page.tsx"
  type: "file" | "dir";
  size: number; // bytes (stored size for text files)
  ext?: string; // lowercase extension for files
  hasContent?: boolean; // whether text content was persisted
  children?: TreeNode[];
}

export interface TechItem {
  name: string;
  category: string;
  source: string; // where it was detected from, e.g. "package.json"
}

export interface ProjectStats {
  files: number;
  folders: number;
  byExt: Record<string, number>;
  languages: string[]; // top extensions by count
  storedBytes: number;
  skippedCount: number; // files hidden from the town (binaries etc.)
}

export interface ProjectMeta {
  id: string;
  name: string;
  source: "upload" | "github";
  githubUrl?: string;
  branch?: string;
  createdAt: number;
  tree: TreeNode;
  stats: ProjectStats;
  tech: TechItem[];
  readmePath?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  source: "upload" | "github";
  files: number;
  folders: number;
  createdAt: number;
}
