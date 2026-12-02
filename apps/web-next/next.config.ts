import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Turbopack infers the monorepo root by walking up for a lockfile, and an
  // unrelated sibling directory (outside this repo) has one of its own — that
  // sends resolution down the wrong path and tailwindcss fails to resolve.
  // Pin it explicitly rather than rely on inference.
  turbopack: {
    root: path.join(__dirname, "..", ".."),
  },
};

export default nextConfig;
