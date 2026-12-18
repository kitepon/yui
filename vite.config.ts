import type { Plugin } from "vite";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";

function hostedWebStubPlugin(): Plugin {
  const virtualId = "\0yui-hosted-web-stub";
  return {
    name: "yui:hosted-web-stub",
    resolveId(id) {
      if (id === "@kitepon/login-billing/web" && process.env.VITE_YUI_HOSTED !== "1") {
        return virtualId;
      }
      return null;
    },
    load(id) {
      if (id === virtualId) return "export {};";
      return null;
    },
  };
}

export default defineConfig(({ command }) => ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    hostedWebStubPlugin(),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build"
      ? [
          nitro({
            // Docker / 自宅サーバーは node-server。Vercel に出す時だけ NITRO_PRESET=vercel。
            preset: process.env.NITRO_PRESET ?? "node-server",
            // 起動時に自動制御タイマーを着火する。Nitro v3 beta は
            // server/plugins/ を自動走査しないので明示登録が要る。
            plugins: ["./server/plugins/control-runner.ts"],
            // Auto-registers server/middleware/* (the PWA install page +
            // manifest + head-tag middleware). Nitro v3 defaults serverDir to
            // false, so removing this silently unwires /?install=1 on deploys.
            serverDir: "./server",
            // Phase-3 F8: cache static images/icons so repeat loads avoid 304 round trips.
            routeRules: {
              "/images/**": { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } },
              "/brand/**": { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } },
              "/yui-icon*.png": { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } },
              "/favicon.svg": { headers: { "cache-control": "public, max-age=86400, stale-while-revalidate=604800" } },
            },
          }),
        ]
      : []),
    viteReact(),
  ],
}));
