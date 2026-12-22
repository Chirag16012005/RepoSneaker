import type { Metadata } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "RepoSneaker — Codebase Intelligence & Change-Impact Analysis",
  description:
    "AI-powered codebase intelligence platform built on a custom C++20 Tree-sitter engine, hybrid retrieval, and commit-scoped change-impact analysis.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-background font-sans text-foreground">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
