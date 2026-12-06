import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CodeTown — your code, rebuilt as a town",
  description:
    "Paste a GitHub repo or pick a project folder and explore its structure as a 3D town. Click any file house to read and understand the code with AI.",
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
