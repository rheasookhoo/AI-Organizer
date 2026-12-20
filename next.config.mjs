import { fileURLToPath } from "node:url";

const config = {
  poweredByHeader: false,
  devIndicators: false,
  distDir: process.env.ORGANISER_TEST_BUILD === "1" ? ".next-browser" : ".next",
  turbopack: { root: fileURLToPath(new URL(".", import.meta.url)) },
  serverExternalPackages: ["@electric-sql/pglite", "pg", "pdf-parse", "@napi-rs/canvas", "mammoth", "read-excel-file", "yauzl"],
  outputFileTracingIncludes: {
    "/api/**/*": ["./supabase/**/*", "./node_modules/@napi-rs/canvas*/**/*", "./node_modules/pdfjs-dist/legacy/build/**/*"],
  },
  outputFileTracingExcludes: { "/*": ["./.organiser/**/*", "./.env.local"] },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "Permissions-Policy", value: "microphone=(self), camera=(), geolocation=()" }
      ]
    }];
  }
};

export default config;
