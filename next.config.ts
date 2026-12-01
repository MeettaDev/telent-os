import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 17.5: the upload parser's child process requires exceljs from node_modules, so keep it unbundled.
  serverExternalPackages: ["exceljs"],
  // 17.5 university upload: files up to 2 MB (checked in code) plus multipart overhead; default is 1 MB.
  experimental: { serverActions: { bodySizeLimit: "3mb" } },
};

export default nextConfig;
