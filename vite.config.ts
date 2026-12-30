import { defineConfig } from "vite";

const allowedHostsEnv = process.env.VITE_ALLOWED_HOSTS?.trim();
const allowedHosts = allowedHostsEnv
  ? allowedHostsEnv
      .split(",")
      .map((host) => host.trim())
      .filter(Boolean)
  : undefined;

export default defineConfig({
  server: {
    host: process.env.VITE_HOST ?? "127.0.0.1",
    port: Number(process.env.VITE_PORT ?? 5173),
    strictPort: process.env.VITE_STRICT_PORT === "true",
    ...(allowedHosts && allowedHosts.length > 0 ? { allowedHosts } : {}),
  },
  build: {
    target: "es2022",
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
