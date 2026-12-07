import type { NextConfig } from "next";

const projectRoot = process.cwd();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Keep tracing and Turbopack scoped to this app when it lives beneath a
  // parent workspace that also contains a package-lock.json.
  outputFileTracingRoot: projectRoot,
  turbopack: {
    root: projectRoot,
  },
};

export default nextConfig;
