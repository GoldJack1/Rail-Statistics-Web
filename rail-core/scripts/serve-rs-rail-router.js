#!/usr/bin/env node
/**
 * RSRailRouter on its own, for trying it locally without the rest of the query server.
 *
 *   node scripts/serve-rs-rail-router.js            (port RS_RAIL_ROUTER_PORT, default 4101, on 127.0.0.1)
 *
 *   POST /api/rs-rail-route         see src/rs-rail-router/rs-rail-route.js
 *   GET  /api/rs-rail-route/status  whether the graph is built
 *
 * The same handler is mounted in the query server for the VPS. This one has no API key and listens on
 * localhost only, so it is for local use.
 */
import { createServer } from "node:http";
import { rsRailRoute, rsRailRouterStatus } from "../src/rs-rail-router/rs-rail-route.js";

const PORT = Number(process.env.RS_RAIL_ROUTER_PORT ?? 4101);

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(text);
}

function readBody(req, limit = 64_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new Error("body is not JSON"));
      }
    });
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url ?? "/", "http://localhost");
  try {
    if (pathname === "/api/rs-rail-route/status" && req.method === "GET") return send(res, 200, rsRailRouterStatus());
    if (pathname === "/api/rs-rail-route" && req.method === "POST") {
      const out = rsRailRoute(await readBody(req));
      return send(res, out.status, out.body);
    }
    send(res, 404, { error: "not found" });
  } catch (error) {
    send(res, 400, { error: error.message });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  const status = rsRailRouterStatus();
  console.log(`RSRailRouter on 127.0.0.1:${PORT} (${status.ready ? `${status.edges} edges` : status.reason})`);
});
