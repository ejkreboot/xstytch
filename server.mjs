// Local dev server: serves ./public and runs the same /api handlers Vercel runs.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as statusRoute from "./api/status.js";
import * as identifyRoute from "./api/identify.js";
import { claudeAvailable, clientError } from "./lib/claude.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(here, "public");
const PORT = Number(process.env.PORT) || 5173;
const ROUTES = { "/api/status": statusRoute, "/api/identify": identifyRoute };
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

async function runRoute(route, req, res) {
  const handler = route[req.method];
  if (!handler) return res.writeHead(405).end();
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
    method: req.method,
    headers: req.headers,
    body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  const response = await handler(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return res.writeHead(403).end();
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream", "cache-control": "no-cache" });
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
}

http
  .createServer(async (req, res) => {
    try {
      const route = ROUTES[new URL(req.url, "http://localhost").pathname];
      if (route) return await runRoute(route, req, res);
      if (req.method === "GET" || req.method === "HEAD") return await serveStatic(req, res);
      res.writeHead(405).end();
    } catch (err) {
      console.error(err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`xstytch is ready at http://localhost:${PORT}  (Claude ${claudeAvailable() ? "on" : "off" + (clientError ? `: ${clientError}` : "")})`);
  });
