import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@jobapp/core", "@jobapp/ats"],
  cacheComponents: true,
  partialPrefetching: true,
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
