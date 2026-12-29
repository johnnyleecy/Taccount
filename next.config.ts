import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

// OWASP A05：基本安全 headers + CSP（Next.js 需要 inline script/style，故保留 'unsafe-inline'；
// dev 另加 'unsafe-eval'/ws 供 Turbopack HMR；正式環境唔會開 unsafe-eval）
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' https://api.stripe.com${isProd ? "" : " ws: wss:"}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "manifest-src 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  // Docker 部署用（.next/standalone），本機 dev 不受影響
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  // OWASP A05：唔對外披露 X-Powered-By: Next.js
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
    ];
  },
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
