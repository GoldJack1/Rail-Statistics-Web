/**
 * The radar's own server: the trains' positions, the track between them and the berth learning.
 *
 * It runs apart from the query API, from its own folder and with its own memory limit, so that
 * changing or breaking the radar leaves boards and train details running. The web server sends
 * it the `/api/radar` paths. It only reads the databases the ingest writes.
 */
import "./load-env.js";
import { createServer } from "node:http";
import { startBerthLearner } from "./berth-times.js";
import { MAX_LEGS, radarLegs } from "./radar-legs.js";
import { createRadarService } from "./radar-service.js";

const DATA_DIR = process.env.DATA_DIR ?? "./data";
const PORT = Number(process.env.RADAR_PORT ?? 4013);
const INTERNAL = process.env.INTERNAL_API_KEY ?? "";

startBerthLearner(DATA_DIR);
const radar = createRadarService({ dataDir: DATA_DIR });

function send(res, status, body) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "Content-Type, X-API-Key",
  });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

function readJson(req, limit) {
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
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, "");
    const url = new URL(req.url ?? "/", "http://radar");
    if (url.pathname === "/health") return send(res, 200, { ok: true, role: "radar" });
    const key = req.headers["x-internal-key"] ?? req.headers["x-api-key"];
    if (INTERNAL && key !== INTERNAL) return send(res, 401, { error: "unauthorized" });
    if (url.pathname === "/api/radar" && req.method === "GET") {
      try {
        return send(res, 200, await radar.answer());
      } catch (err) {
        console.error("radar:", err.message);
        return send(res, 503, { error: "the radar is not ready" });
      }
    }
    if (url.pathname === "/api/radar/legs" && req.method === "POST") {
      const legs = (await readJson(req, 256_000))?.legs;
      if (!Array.isArray(legs) || legs.length > MAX_LEGS) {
        return send(res, 400, { error: `legs must be up to ${MAX_LEGS} [lat, lng, lat, lng] rows` });
      }
      return send(res, 200, { legs: radarLegs.lookup(legs) });
    }
    return send(res, 404, { error: "not found" });
  } catch (err) {
    return send(res, 500, { error: String(err) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`rail-core radar on 127.0.0.1:${PORT}`));
