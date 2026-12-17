import type { NextConfig } from "next";

const BACKEND = process.env.BACKEND_ORIGIN || "http://localhost:8001";

const nextConfig: NextConfig = {
  // Pin the tracing root to this project so the stray lockfile in the user's
  // home folder doesn't get picked as the workspace root.
  outputFileTracingRoot: __dirname,

  // Proxy API + health to the FastAPI backend so the whole app is reachable
  // from ONE origin. This means a single HTTPS tunnel (or deploy) exposes both
  // the UI and the API with no CORS or mixed-content issues.
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND}/api/:path*` },
      { source: "/health", destination: `${BACKEND}/health` },
    ];
  },
};

export default nextConfig;
