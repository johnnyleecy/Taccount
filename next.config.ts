import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker 部署用（.next/standalone），本機 dev 不受影響
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // 開發模式允許 loopback 別名同區網 IP（手機同 Wi-Fi）載入 Next dev resources（/_next/hmr、chunks）
  allowedDevOrigins: ["localhost", "127.0.0.1", "192.168.50.152"],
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
