/** One routing thread for route-pool.js. */
import "./load-env.js";
import { parentPort } from "node:worker_threads";
import { serviceRoute } from "./service-route.js";

parentPort.on("message", async ({ id, body }) => {
  try {
    parentPort.postMessage({ id, answer: await serviceRoute(body) });
  } catch (error) {
    parentPort.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
