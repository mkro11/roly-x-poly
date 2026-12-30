import { defineConfig } from "vite";

export default defineConfig({
  server: {
    host: "::",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    target: "es2022",
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
});
