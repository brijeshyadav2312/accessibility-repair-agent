/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  typescript: {
    tsconfigPath: "tsconfig.next.json",
  },
  serverExternalPackages: ["playwright", "@axe-core/playwright", "axe-core"],
};

export default nextConfig;
