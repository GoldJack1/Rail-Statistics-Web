/** Routes radar legs along the track, off the thread that serves requests. */
import "./load-env.js";
import { parentPort } from "node:worker_threads";
import { rsRailPath } from "./rs-rail-router/path.js";
import { speedShape } from "./radar-legs.js";

parentPort.on("message", async ({ key, leg }) => {
  let shape = [];
  try {
    const path = await rsRailPath([
      [leg[0], leg[1], { flex: true }],
      [leg[2], leg[3], { flex: true }],
    ]);
    if (path && path.length > 2) shape = speedShape(path, path.speeds);
  } catch {
    // No line: the train is drawn straight between the two points.
  }
  parentPort.postMessage({ key, shape });
});
