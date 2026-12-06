import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeTown — Your code, rebuilt as a 3D town",
  description:
    "Paste a GitHub repo or pick a project folder and explore its structure as a 3D town. Click any file house to read and understand the code with AI.",
  openGraph: {
    title: "CodeTown — Your code, rebuilt as a 3D town",
    description:
      "Explore any GitHub repository as an interactive 3D town with AI explanations, architecture diagrams, and codebase chat.",
    type: "website",
    siteName: "CodeTown",
  },
  twitter: {
    card: "summary_large_image",
    title: "CodeTown — Your code, rebuilt as a 3D town",
    description:
      "Explore any GitHub repository as an interactive 3D town with AI explanations and architecture diagrams.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
