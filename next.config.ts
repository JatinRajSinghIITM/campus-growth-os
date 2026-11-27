import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ship the historical source JSON with every serverless function (used for first-run import).
  outputFileTracingIncludes: { "/**": ["./data/source/**"] },
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;
