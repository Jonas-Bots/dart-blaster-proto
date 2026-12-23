import { defineConfig, type Connect, type Plugin } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));

function dartStatic(): Plugin {
  const mime: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".cjs": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".json": "application/json",
    ".ico": "image/x-icon",
  };
  const named: Record<string, string> = {
    "/dart/index.html": "index.html",
    "/dart/mp.js": "mp.js",
    "/dart/link.js": "link.js",
    "/dart/sim-source.cjs": "sim-source.cjs",
    "/dart/p2p-play.js": "p2p-play.js",
  };
  const handler: Connect.NextHandleFunction = (req, res, next) => {
    const url = String(req.url || "").split("?")[0];
    if (!url.startsWith("/dart/")) return next();
    let file = named[url] ? path.join(root, named[url]) : "";
    if (!file && url.startsWith("/dart/assets/")) {
      const rel = decodeURIComponent(url.slice("/dart/".length));
      const candidate = path.normalize(path.join(root, rel));
      const assets = path.join(root, "assets");
      if (candidate === assets || candidate.startsWith(assets + path.sep)) file = candidate;
    }
    if (!file) return next();
    fs.readFile(file, (err, data) => {
      if (err) return next();
      res.statusCode = 200;
      res.setHeader("Content-Type", mime[path.extname(file).toLowerCase()] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.end(data);
    });
  };
  return {
    name: "dart-static",
    configureServer(server) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler);
    },
  };
}

const isPreview = process.env.npm_lifecycle_event === "preview";

export default defineConfig(({ command }) => ({
  server: { host: "0.0.0.0", port: 8080, strictPort: true },
  preview: { host: "127.0.0.1", port: 8081, strictPort: true },
  resolve: {
    alias: { "@": path.join(root, "src") },
  },
  ssr: {
    external: ["pg", "@electric-sql/pglite"],
  },
  plugins: [
    dartStatic(),
    tanstackStart(),
    viteReact(),
    ...(command === "build" || isPreview
      ? [nitro({ preset: "vercel", serverDir: "./nitro" })]
      : []),
  ],
}));
