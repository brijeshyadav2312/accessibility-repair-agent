/** @type {import('next').NextConfig} */
const isDevelopment = process.env.NODE_ENV === "development";

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  typescript: {
    tsconfigPath: "tsconfig.next.json",
  },
  serverExternalPackages: ["playwright", "@axe-core/playwright", "axe-core"],

  async headers() {
    return [
      {
        // Apply to all routes
        source: "/(.*)",
        headers: [
          // Prevent clickjacking
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          // Prevent MIME-type sniffing
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          // Referrer policy — no referrer on cross-origin requests
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          // Permissions policy — disable unnecessary browser features
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          // HSTS — only applies if served over HTTPS
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          // Cross-Origin Embedder/Opener/Resource policies
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin",
          },
          {
            key: "Cross-Origin-Resource-Policy",
            value: "same-origin",
          },
          // Content Security Policy
          // - default-src: only same origin
          // - script-src: same origin + unsafe-inline required by Next.js inline scripts
          // - style-src: same origin + unsafe-inline for Next.js inline styles
          // - connect-src: same origin (SSE to /api/scans/*)
          // - img-src: same origin + data URIs (scan screenshots)
          // - worker-src: none
          // - object-src: none
          // - frame-src: none
          // - base-uri: self only
          // - form-action: self only
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // Next.js dev mode compiles modules with eval(); production does not.
              `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""}`,
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data:",
              "font-src 'self'",
              // The dev server's hot-reload channel uses a WebSocket.
              `connect-src 'self'${isDevelopment ? " ws: wss:" : ""}`,
              "worker-src 'none'",
              "object-src 'none'",
              "frame-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
              // Upgrading localhost HTTP subresources breaks the dev server.
              ...(isDevelopment ? [] : ["upgrade-insecure-requests"]),
            ].join("; "),
          },
        ],
      },
      {
        // SSE endpoints need cache-control and no CSP frame ancestor conflict
        source: "/api/scans/:id/events",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-transform" },
          { key: "X-Accel-Buffering", value: "no" },
        ],
      },
    ];
  },
};

export default nextConfig;
