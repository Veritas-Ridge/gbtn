/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The production deployment also answers on its *.vercel.app alias. Keep that
  // duplicate out of search without redirecting it, since a webhook or cron may
  // still be calling the alias.
  async headers() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "(?:.*)\\.vercel\\.app" }],
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
    ];
  },
  experimental: {
    // RFMS Orders exports run 1.5–11 MB; the server-action default is 1 MB,
    // which silently rejected every real upload on the Ops Reports importer.
    serverActions: { bodySizeLimit: "25mb" },
  },
};

export default nextConfig;
