# CodeTown

**An AI-powered codebase explainer and architecture visualizer — navigated through an interactive 3D town.**

🌐 **Live Demo:** https://codetown.onrender.com/

---

## Overview

CodeTown helps developers, students, and reviewers understand unfamiliar codebases quickly. Its core engine analyzes any public GitHub repository or local project folder and generates structured **AI explanations, architecture diagrams, and interactive Q&A**—using a 3D town as an intuitive spatial map to browse files and folders.

### Core AI Explanation Engine
- **Project-Level Understanding:** Generates a plain-English **Overview** (what the project is, who it's for, how to run and use it, code organization, and highlights) and an enriched **Tech Stack** breakdown explaining *why* each technology is used in the codebase.
- **Automated Architecture Diagrams:** Generates **Data Flow (DFD)**, **Use Case**, and **Component Architecture** Mermaid diagrams directly from your repository structure and source files, complete with written explanations.
- **File-Level Code Explainer:** Open any file to read syntax-highlighted source code side-by-side with:
  - **High-level breakdown:** File role, location in the project, imports (what comes in & why), exports (what goes out), and *"If this file were missing..."* impact analysis.
  - **Line-by-line walkthrough:** Logical code sections with per-line explanations.
- **Interactive AI Chat:** Ask questions about a specific file (including selected line ranges) or chat across the **entire project** (`Ask AI`).
- **One-Click Exports:** Download generated diagrams as **SVG** and project overviews as **Markdown (`.md`)**.

### Interactive 3D Navigation Map
- **Center Tower:** Opens the project-wide AI analyzer (Overview, Tech Stack, Diagrams, Files, Ask AI).
- **Colored Towers:** Represent folders in concentric `1/N` rings — click to inspect contents or fly into submodules.
- **Houses:** Represent files (color-coded by extension) — click to fly to the file and open the AI code explainer.
- **Quick Search (`Ctrl+K`):** Browse the expandable project tree or search by file/folder name.

---

## Tech Stack

- **AI:** Google Gemini API (`gemini-3.5-flash-lite`) primary + Groq API (`llama-3.3-70b-versatile`) automatic fallback
- **Code & Diagrams:** PrismJS, Mermaid, `react-markdown`, `remark-gfm`
- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **3D Visualization:** Three.js, `@react-three/fiber`, `@react-three/drei`
- **Styling & Ingestion:** Tailwind CSS 4, `adm-zip`

---

## Running Locally

```bash
cd codetown
npm install
```

Create `codetown/.env.local` with at least one AI API key:

```env
GEMINI_API_KEY=your_gemini_api_key
# Optional automatic fallback:
GROQ_API_KEY=your_groq_api_key
```

Start the development server (or production build):

```bash
npm run dev
# or for production:
npm run build
npm run start
```

Open http://localhost:3000 in your browser.

---

## Project Structure

```text
codetown/
├── src/
│   ├── app/
│   │   ├── page.tsx                  # Home page (GitHub / folder import)
│   │   ├── town/[id]/page.tsx        # Town explorer route
│   │   └── api/
│   │       ├── ai/                   # Project overview/diagrams, file explain, and chat APIs
│   │       └── projects/             # GitHub zip & local upload ingestion, file & deps APIs
│   ├── components/
│   │   ├── ProjectPanel.tsx          # AI Overview, Tech Stack, Diagrams, Files & Ask AI chat
│   │   ├── FileModal.tsx             # Split-screen code + High-level / Line-by-line / AI assistant
│   │   ├── CodeViewer.tsx            # PrismJS syntax-highlighted viewer with line selection
│   │   ├── town/                     # 3D Scene, TownView HUD, concentric townLayout
│   │   └── home/Home.tsx             # Landing UI
│   └── lib/
│       ├── ai.ts                     # Gemini primary + Groq fallback client
│       ├── parse.ts                  # File filtering, tree builder & tech detection
│       ├── store.ts                  # Local filesystem storage & AI cache
│       └── filemeta.ts               # File extension colors & language mappings
```
