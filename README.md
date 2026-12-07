# CodeTown

**Your code, rebuilt as an interactive 3D town — every folder a tower, every file a house.**

🌐 **Live Demo:** https://codetown.onrender.com/

---

## Overview

CodeTown turns any public GitHub repository or local project folder into an explorable 3D town powered by Three.js and AI:

- **Center Cream Tower:** Represents the entire project — click it to view the AI-generated **Overview**, **Tech stack**, **Mermaid architecture diagrams** (DFD, Use Case, Component), **Files**, and **Ask AI** project-wide chat.
- **Colored Towers:** Represent folders, arranged in concentric `1/N` rings around the project center.
- **Houses:** Represent files, color-coded by file extension — click any house to fly the camera to it and read syntax-highlighted code alongside **High-level**, **Line-by-line**, and **AI assistant** explanations.

---

## Key Features

- **GitHub & Local Folder Import:** Paste any public GitHub repository URL (`https://github.com/owner/repo`) or upload a local folder (automatically skips `node_modules`, `.git`, binaries, and lock files).
- **Interactive 3D Town:** Concentric radial layout with smooth polar-arc drone camera flights, orbit/pan/zoom controls, hover tooltips, and toggleable folder name tags.
- **Quick Search (`Ctrl+K`):** Browse the full expandable project tree or filter files and folders to fly straight to any building.
- **AI Documentation & Diagrams:**
  - Generates **Overview**, **Tech stack**, **Data Flow (DFD)**, **Use Case**, and **Component** Mermaid diagrams.
  - Export diagrams as **SVG** and project overviews as **Markdown (`.md`)**.
  - Supports **Google Gemini** (`GEMINI_API_KEY`) as primary with automatic **Groq** (`GROQ_API_KEY`) fallback.

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, Turbopack), React 19, TypeScript
- **3D Engine:** Three.js, `@react-three/fiber`, `@react-three/drei`
- **Styling:** Tailwind CSS 4
- **Code & Diagrams:** PrismJS, Mermaid, `react-markdown`, `remark-gfm`
- **Ingestion:** `adm-zip`
- **AI:** Google Gemini API (`gemini-3.5-flash-lite`) & Groq API (`llama-3.3-70b-versatile`)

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
│   │   ├── town/[id]/page.tsx        # 3D town view route
│   │   └── api/
│   │       ├── projects/             # GitHub zip & local upload ingestion, file & deps APIs
│   │       └── ai/                   # Project overview/diagrams, file explain, and chat APIs
│   ├── components/
│   │   ├── home/Home.tsx             # Landing UI
│   │   ├── town/                     # 3D Scene, TownView HUD, concentric townLayout
│   │   ├── ProjectPanel.tsx          # Main tower drawer (Overview, Tech, Diagrams, Files, Ask AI)
│   │   ├── FileModal.tsx             # Split-screen code + AI explanation modal
│   │   └── CodeViewer.tsx            # PrismJS syntax-highlighted viewer
│   └── lib/
│       ├── ai.ts                     # Gemini primary + Groq fallback client
│       ├── parse.ts                  # File filtering, tree builder & tech detection
│       ├── store.ts                  # Local filesystem storage & AI cache
│       └── filemeta.ts               # File extension colors & language mappings
```
