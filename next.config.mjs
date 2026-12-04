
/** @type {import("next").NextConfig} */
const config = {
  poweredByHeader: false,
  // Product photos can be pasted as https links from any host.
  images: { remotePatterns: [{ protocol: "https", hostname: "**" }] },
  // Set NEXT_PUBLIC_BASE_PATH=/demia-os to serve under a sub-path (e.g. braind.am/demia-os via a rewrite).
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  experimental: { serverActions: { bodySizeLimit: "21mb", allowedOrigins: (process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean) } },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ] }];
  },
};
export default config;
