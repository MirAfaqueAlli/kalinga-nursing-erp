import { networkInterfaces } from "node:os";

import type { NextConfig } from "next";

/** This computer's own addresses on the local network, to open `next dev` from a phone. */
const ownAddresses = Object.values(networkInterfaces())
  .flatMap((list) => list ?? [])
  .filter((a) => a.family === "IPv4" && !a.internal)
  .map((a) => a.address);

const nextConfig: NextConfig = {
  // Only read by `next dev`; the built ERP ignores it.
  allowedDevOrigins: ownAddresses,
  turbopack: {
    root: process.cwd(),
  },
  serverExternalPackages: ["mysql2"],
  experimental: {
    serverActions: {
      // Uploads are capped at 5 MB per file in lib/storage; leave room for the
      // multipart overhead of one file plus the form fields.
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;
