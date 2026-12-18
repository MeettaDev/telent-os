import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 17.5: the upload parser's child process requires exceljs from node_modules, so keep it unbundled.
  serverExternalPackages: ["exceljs"],
  // 17.5 university upload (2 MB) and 39.1 template sample images (5 MB, checked in code) plus multipart overhead; default is 1 MB.
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
      // Dev only: through a dev tunnel the browser's Origin is localhost:3000 but the forwarded host is the
      // tunnel's, and Next aborts every Server Action ("Invalid Server Actions request", e.g. saving a name).
      ...(process.env.NODE_ENV === "production" ? {} : { allowedOrigins: ["localhost:3000"] }),
    },
  },
};

export default nextConfig;
