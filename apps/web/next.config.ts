import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The workspace package ships compiled ESM; transpiling keeps HMR working when it changes.
  transpilePackages: ["@leadlens/shared"],
  // The idle dev badge covers the sidebar footer; errors still show when they happen.
  devIndicators: false,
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
