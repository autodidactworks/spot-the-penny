import type { Metadata } from "next";

export const metadata: Metadata = { title: "Check a statement", description: "Add a bank statement and the bank account from the ledger, and see why they differ." };

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
