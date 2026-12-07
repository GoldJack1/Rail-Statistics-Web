import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoutePool } from "./route-pool.js";

/** A worker that blocks its own thread, as an undrawable line does. */
const busy = new URL(
  `data:text/javascript,${encodeURIComponent(`
    import { parentPort } from "node:worker_threads";
    parentPort.on("message", ({ id, body }) => {
      const until = Date.now() + (body.ms || 0);
      while (Date.now() < until) {}
      parentPort.postMessage({ id, answer: { path: [], took: body.ms || 0 } });
    });
  `)}`,
);

test("a slow line says pending and leaves the serving thread free", async () => {
  const pool = createRoutePool({ size: 2, script: busy });
  try {
    let ticks = 0;
    const clock = setInterval(() => ticks++, 20);
    const slow = await pool.draw({ stops: [1], ms: 1500 }, { withinMs: 400 });
    clearInterval(clock);
    assert.equal(slow.pending, true);
    assert.ok(ticks >= 10, `serving thread kept running (${ticks} ticks)`);
    const quick = await pool.draw({ stops: [2], ms: 0 });
    assert.equal(quick.took, 0, "another line is drawn by the free worker");
  } finally {
    await pool.close();
  }
});

test("the real worker rejects a request with no stops like serviceRoute does", async () => {
  const pool = createRoutePool({ size: 1 });
  try {
    assert.equal(await pool.draw({ stops: [] }), null);
  } finally {
    await pool.close();
  }
});
