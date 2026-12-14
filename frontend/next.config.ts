import type { NextConfig } from "next";
const config: NextConfig = {};
if (process.env.VERCEL === "1") {
  const value = process.env.NEXT_PUBLIC_API_URL;
  if (!value) throw new Error("Set NEXT_PUBLIC_API_URL before the Vercel build");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/" || url.hostname === "localhost") {
    throw new Error("NEXT_PUBLIC_API_URL must be the HTTPS backend origin");
  }
  // Safari blocks third-party cookies, so the browser reaches the backend through this site's own address.
  config.env = { API_PROXY: "/api" };
  config.rewrites = async () => [{ source: "/api/:path*", destination: `${url.origin}/:path*` }];
}
export default config;
