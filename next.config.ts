import type { NextConfig } from "next";

// The website is a folder of plain files. On GitHub Pages it lives under the name of the repository.
const config: NextConfig = { output: "export", basePath: process.env.NEXT_PUBLIC_BASE ?? "", agentRules: false };

export default config;
