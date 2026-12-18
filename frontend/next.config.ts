import type { NextConfig } from "next";
import { readApiOrigin } from "./src/lib/environment";

readApiOrigin(process.env.ASSETOPS_API_ORIGIN);

const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingRoot: __dirname,
  turbopack: { root: __dirname },
};

export default config;
