import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pin the tracing root to this project so the stray lockfile in the user's
  // home folder doesn't get picked as the workspace root.
  outputFileTracingRoot: __dirname,

  // The backend lives in this app (src/app/api/* route handlers backed by
  // src/server/*), so there is no proxy and no separate API origin.
};

export default nextConfig;
