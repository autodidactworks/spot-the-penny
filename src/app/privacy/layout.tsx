import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy", description: "Statements are read in your browser and are never uploaded." };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
