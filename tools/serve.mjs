#!/usr/bin/env node
// serve.mjs — minimal static file server for agentic sites.
//
// Publishes the site bundle with the CORS header the Open Agentic Web MVP
// Spec (section 3.4) requires on public artifacts, so other origins can
// fetch agent-manifest.json, network definitions and links.json.
//
// Usage: node tools/serve.mjs <rootDir> <port>
// Example (two origins for the peer demo):
//   node tools/serve.mjs . 8080   # StoryForge at /site-a/
//   node tools/serve.mjs . 8081   # FactDesk  at /site-b/  (different origin)

import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = process.argv[2] || ".";
const port = Number(process.argv[3] || 8080);

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  try {
    let path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
    if (path.endsWith("/")) path += "index.html";
    const filePath = join(root, normalize(path).replace(/^(\.\.[/\\])+/, ""));
    const data = await readFile(filePath);
    res.writeHead(200, { "Content-Type": TYPES[extname(filePath)] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("not found");
  }
});

server.listen(port, () => {
  console.log(`serving ${root} on http://127.0.0.1:${port} (CORS: *)`);
});
