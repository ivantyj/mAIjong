import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // NEXT_DIST_DIR lets a production build or test server run next to `next dev` without
  // overwriting its .next folder.
  async rewrites() {
    return [
      { source: "/api/v1/:path*", destination: "http://127.0.0.1:8000/api/v1/:path*" },
      { source: "/ws/game/:path*", destination: "http://127.0.0.1:8000/ws/game/:path*" },
    ];
  },
  images: { unoptimized: true },
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // `next dev` opened by LAN address (another device on the same Wi-Fi) may load dev assets
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
