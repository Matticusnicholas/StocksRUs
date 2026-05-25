import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // instrumentation.ts is enabled by default in Next 15
  },
  serverExternalPackages: ["mysql2", "node-cron"],
};

export default nextConfig;
