import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // The landing page moved to "/", the workspace to "/workspace", and demos now open the real app.
  async redirects() {
    return [
      { source: "/welcome", destination: "/", permanent: true },
      { source: "/demo/:id", destination: "/try/:id", permanent: false },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
