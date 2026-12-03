import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets parallel builds/dev servers use separate output dirs (e.g. NEXT_DIST_DIR=.next-agent)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@electric-sql/pglite"],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          // frame-ancestors ONLY: any other directive would break the app.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        // /r sets its own Referrer-Policy (no-referrer-when-downgrade), so it is excluded here.
        source: "/((?!r/).*)",
        headers: [{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }],
      },
    ];
  },
};

export default nextConfig;
